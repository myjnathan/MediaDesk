/** Keep the active source and its edit history separate from the shelf and platform snapshots. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useMemo, useRef, useState } from 'react'
import { bounds, cleanMovie, cleanPhoto, clock, mediaInstruction, moviePrompt, photoPrompt, photoTarget, type Adjustment, type Range } from './media-adjustment.ts'
import { decodeMedia, readCopy, type Asset } from './studio-media.ts'
import { readAdjustment, renderAdjustment, restoreSource } from './media-render.ts'
import { CardFailure, cardRequest, rewriteCard } from './card-edit.ts'
import { useStudioEvent } from './useStudioEvent.ts'

type Preview = { card?:NonNullable<ReturnType<typeof cardRequest>> & { revision:string }; edit:Adjustment; steps:string[]; remove?:true }
type Requested = { revision:string; index:number; preview:Preview; range?:Range }

function appendStep(previous:Preview | undefined, edit:Adjustment, instruction:string, range?:Range):Preview {
  const steps = [...previous?.steps ?? []]
  const scope = range ? clock(range.start) + '–' + clock(range.end) + ' ' : ''
  const slider = /^(?:亮度|冷暖|饱和度|放大) -?\d+$/.test(instruction)
  const last = steps.at(-1)
  if (slider && last?.startsWith(scope + (instruction.split(' ')[0] ?? '') + ' ')) steps.pop()
  steps.push(scope + instruction)
  return { edit, steps:steps.slice(-24) }
}
type Adopted = { file:string; source?:string; cardEdit?:{ revision:string; original:string; from:string; to:string }; edit?:Adjustment; range?:Range }
type History = {
  saved?:ReturnType<typeof readAdjustment>
  failure?:string
  source:string
  current:Adopted
  previous:Adopted[]
  future:Adopted[]
  preview?:Preview | undefined
  range?:Range | undefined
}
type Input = {
  sessionId:string | undefined
  scope:string
  revision:string
  files:string[]
  index:number
  enabled:boolean
  pick:(index:number) => void
  openPicker:() => void
  replace:(index:number,file:string | undefined, output?:ReturnType<typeof readAdjustment>) => void
}

function initial(file:string): History {
  const clean = { source:file, current:{ file }, previous:[], future:[] }
  try {
    const saved = readAdjustment(file)
    if (!saved) return clean
    const { source,edit,range } = saved
    return { ...clean,saved,source,current:{ file,source,edit,...(range && { range }) },range }
  } catch (reason) { return { ...clean,failure:explain(reason) } }
}

function explain(reason:unknown) {
  return reason instanceof Error ? reason.message : '未能处理这份素材，请重新打开'
}

/** @param input - Project, session, work version, visible media and guarded draft writer.
 * @returns Commands scoped to the selected asset. Late rendering cannot write into another draft. */
export function useMediaAdjustment(input:Input) {
  const { sessionId, scope, files, revision, enabled, pick, replace } = input
  const [requested,setRequested] = useState<Requested>()
  const claimed = useRef<string | undefined>(undefined)
  const pending = requested?.revision === revision ? requested : undefined
  const index = pending?.index ?? input.index
  const file = files[index] ?? ''
  const [records,setRecords] = useState(() => new Map<string,History>())
  const key = (i:number) => JSON.stringify([scope,i,files[i]])
  const at = (i:number) => records.get(key(i)) ?? initial(files[i] ?? '')
  const [asset,setAsset] = useState<{ id:string; media:Asset }>()
  const [fault,report] = useState<{ id:string; message:string; card?:true }>()
  const [retry,reload] = useState(0)
  const restored = useMemo(() => initial(file),[file,retry])
  const history = records.get(key(index)) ?? restored
  const { source, current, saved, failure } = history
  const preview = pending?.preview ?? history.preview
  const [working,run] = useState<string>()
  const busy = working === revision
  const [compare,toggle] = useState(false)
  const [open,expand] = useState(false)
  const supported = /\.(jpg|png|mp4)$/i.test(file)
  const sourceId = useMemo(() => randomUUID(),[scope,source,retry,failure,saved?.checksum])
  const loaded = asset?.id === sourceId ? asset.media : undefined
  // A failed request for another photo restores the original cursor. Keep that failure
  // with the draft revision so a subsequent read cannot mistake it for a successful edit.
  const requestFault = fault?.id === revision ? fault : undefined
  const error = failure ?? requestFault?.message ?? (fault?.id === sourceId ? fault.message : '')
  const fail = (message:string) => { report({ id:sourceId, message }) }
  const rejectRequest = (reason?:unknown) => {
    const card = pending?.preview.card
    const message = card ? (reason instanceof CardFailure ? reason : new CardFailure()).message :
      '这次素材修改未能完成，原稿未变。请核对素材后重试。'
    report({ id:revision,message,...(card && { card:true as const }) })
    setRequested(undefined)
  }
  useEffect(() => {
    toggle(false)
    if (!supported || failure) { setAsset(undefined); return }
    let active = true
    let url = ''
    const input = saved ? restoreSource(saved) : readCopy(source)
    void input.then(decodeMedia).then((media) => {
      if (!active) { URL.revokeObjectURL(media.url); return }
      url = media.url
      if (saved && (media.kind !== saved.edit.kind || saved.edit.kind === 'movie' &&
          media.kind === 'movie' && Math.abs(saved.edit.duration-media.duration) > .001)) {
        report({ id:sourceId,message:'原件与编辑记录不符，已暂停编辑' })
        return
      }
      setAsset({ id:sourceId, media })
    }, (reason:unknown) => { if (active) report({ id:sourceId, message:explain(reason) }) })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  },[sourceId,source,supported,failure,saved])

  function put(i:number, value:History) {
    const id = JSON.stringify([scope,i,value.current.file])
    const old = key(i)
    setRecords((prev) => {
      const next = new Map(prev)
      next.delete(old)
      next.set(id,value)
      const first = next.keys().next().value
      if (first && next.size > 48) next.delete(first)
      return next
    })
    report(undefined)
    toggle(false)
  }
  let base = current.edit
  if (!base && loaded?.kind === 'movie') base = cleanMovie(loaded.duration)
  if (!base && supported && !source.endsWith('.mp4')) base = cleanPhoto
  const edit = preview?.edit ?? base
  const visible = compare ? base : edit
  const range = pending?.range ?? history.range ?? (edit?.kind === 'movie' ? bounds(edit) : undefined)
  const id = useMemo(() => randomUUID(), [scope,enabled,file,index,sourceId,range?.start,range?.end])
  const mounted = useRef(false)
  const live = useStudioEvent(() => ({ mounted:mounted.current, enabled, loaded, id, revision }))
  // Text is independent. A different time range, manual edit or page invalidates the previous read.
  const toolRevision = useMemo(() => randomUUID(),[revision,history.range,history.preview,retry,requestFault])
  const usable = !!(enabled && !busy && !pending && loaded && edit)
  const label = range ? clock(range.start) + ' – ' + clock(range.end) : '第 ' + String(index+1) + ' 张 · 共 ' + String(files.length) + ' 张'
  // Stable prompt drafts follow the immutable asset. Event capabilities still rotate on every focus change.
  const assetId = JSON.stringify([scope,file])
  const target = useMemo(() => usable ? { id, label, kind:edit.kind, sessionId, assetId } : null,
    [id,label,edit?.kind,usable,sessionId,assetId])

  const propose = (next:Adjustment,summary:string,selected = range,affected = selected) => {
    if (!usable) return
    put(index, { ...history, preview:appendStep(preview,next,summary,affected), range:selected })
  }
  const select = (selected:Range) => {
    if (!usable || edit.kind !== 'movie') return
    const outer = bounds(edit)
    if (!(selected.start >= outer.start && selected.end <= outer.end && selected.end-selected.start >= .1-1e-8)) {
      fail('请在保留范围内选择至少 0.1 秒')
      return
    }
    put(index, { ...history, range:selected })
  }
  const prompt = (text:string):boolean => {
    if (!usable || !text || text.length > 200) return false
    try {
      if (edit.kind === 'movie' && range) {
        const next = moviePrompt(edit,range,text)
        propose(next.edit,text,next.range,next.affected)
      } else {
        const request = photoTarget(text,index)
        const i = request.index
        if (!/\.(jpg|png)$/i.test(files[i] ?? '')) throw Error('没有找到这张配图，请核对序号')
        if (preview && i !== index) throw Error('请先采用或放弃当前修改')
        const record = i === index ? history : at(i)
        if (record.failure) throw Error(record.failure)
        const photo = record.preview?.edit ?? record.current.edit ?? cleanPhoto
        if (photo.kind !== 'picture') return false
        const next = photoPrompt(photo,request.text)
        if (i !== index) pick(i)
        put(i,{ ...record, preview:appendStep(record.preview,next,text) })
      }
      return true
    } catch (reason) { fail(explain(reason)); return false }
  }

  // Requesting another asset never persists a new cursor until the operation succeeds.
  const request = (i:number,instruction:string) => {
    if (!enabled || busy || preview || claimed.current === toolRevision) throw Error('请先处理当前预览，再重新读取。')
    const record = i === index ? history : at(i)
    if (record.failure || record.preview) throw Error('目标素材暂不可编辑，请先核对原稿。')
    if (files[i]?.endsWith('.mp4')) {
      if (index !== i || !loaded || edit?.kind !== 'movie' || !range) throw Error('请先选中并载入该视频。')
      const next = moviePrompt(edit,range,instruction)
      setRequested({ revision,index:i,range:next.range,preview:appendStep(undefined,next.edit,instruction,next.affected) })
    } else {
      if (!/\.(jpg|png)$/.test(files[i] ?? '')) throw Error('请选择图片或视频。')
      const photo = record.current.edit ?? cleanPhoto
      if (photo.kind !== 'picture') throw Error('请核对配图的编辑记录。')
      const card = cardRequest(instruction,i)
      const op = mediaInstruction(instruction,i)
      if (card) {
        if (record.current.edit || record.source !== files[i] || !record.source.endsWith('.png')) {
          throw new CardFailure('请先选择未经调色或裁切的知识卡原图。')
        }
        setRequested({ revision,index:i,preview:{ card:{ ...card,revision:toolRevision },edit:photo,steps:['重新排版第 '+String(i+1)+' 页'] } })
      } else if (op.remove) {
        const summary = '移除第 ' + String(i+1) + ' 张，保留其余 ' + String(files.length-1) + ' 张。原件保留。'
        setRequested({ revision,index:i,preview:{ remove:true,edit:photo,steps:[summary] } })
      } else {
        const next = photoPrompt(photo,op.text)
        setRequested({ revision,index:i,preview:appendStep(undefined,next,instruction) })
      }
    }
    claimed.current = toolRevision
    report(undefined)
    toggle(false)
    expand(false)
  }

  const receive = useStudioEvent((event:Event) => {
    if (!(event instanceof CustomEvent) || !event.cancelable || event.defaultPrevented || !usable) return
    const detail:unknown = event.detail
    if (!detail || typeof detail !== 'object' || !('id' in detail) || detail.id !== id ||
        !('prompt' in detail) || typeof detail.prompt !== 'string') return
    if (prompt(detail.prompt.trim())) event.preventDefault()
  })
  const importFile = useStudioEvent((event:Event) => {
    if (!(event instanceof CustomEvent) || !usable) return
    const detail:unknown = event.detail
    if (!detail || typeof detail !== 'object' || !('id' in detail) || detail.id !== id) return
    if (preview) { fail('请先采用或放弃预览，再导入素材'); return }
    input.openPicker()
  })
  const resetRange = useStudioEvent((event:Event) => {
    if (!(event instanceof CustomEvent) || edit?.kind !== 'movie') return
    const detail:unknown = event.detail
    if (detail && typeof detail === 'object' && 'id' in detail && detail.id === id) select(bounds(edit))
  })
  useEffect(() => {
    const announce = () => { window.dispatchEvent(new CustomEvent('alca:media-target', { detail:target })) }
    window.addEventListener('alca:media-query',announce)
    window.addEventListener('alca:media-import',importFile)
    window.addEventListener('alca:media-prompt',receive)
    window.addEventListener('alca:media-reset-range',resetRange)
    announce()
    return () => {
      window.removeEventListener('alca:media-query',announce)
      window.removeEventListener('alca:media-import',importFile)
      window.removeEventListener('alca:media-prompt',receive)
      window.removeEventListener('alca:media-reset-range',resetRange)
    }
  },[receive,resetRange,importFile,target])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      window.dispatchEvent(new CustomEvent('alca:media-target',{ detail:null }))
    }
  },[])

  const commit = async (op:'adopt'|'undo'|'redo') => {
    if (busy || !enabled || !loaded) return
    run(revision)
    report(undefined)
    const validate = async () => {
      const bridge = (window as Window & { mediaDeskProjects?: (request:object) => Promise<{ ok:boolean }> }).mediaDeskProjects
      if (bridge && !(await bridge({ op:'active' })).ok) throw Error('项目已切换，请回到原项目核对。')
    }
    const assertCurrent = () => {
      const owner = live()
      if (!owner.mounted || !owner.enabled || !owner.loaded || owner.id !== id || owner.revision !== revision) {
        throw Error('已切换素材或会话，没有改动暂存稿')
      }
    }
    try {
      let updated:History
      let output:ReturnType<typeof readAdjustment>
      if (op === 'adopt') {
        if (!preview) return
        if (preview.remove) {
          await validate()
          assertCurrent()
          replace(index,undefined)
          setRequested(undefined)
          return
        }
        let next:Adopted
        if (preview.card) {
          const { from,to } = preview.card
          const result = await rewriteCard(loaded.file,preview.card,index,files.length)
          next = { file:result,cardEdit:{ revision:preview.card.revision,original:file,from,to } }
        } else {
          output = await renderAdjustment(loaded,preview.edit,range)
          next = { file:output.file,source,edit:preview.edit,...(range && { range }) }
        }
        if (files.includes(next.file)) throw Error('副本标识重复，请重新渲染')
        updated = {
          source:next.source ?? next.file, previous:[current,...history.previous].slice(0,20), future:[],
          current:next, range,
        }
      } else {
        if (preview) return
        const undo = op === 'undo'
        const prior = undo ? history.previous[0] : history.future[0]
        if (!prior) return
        if (!(await readCopy(prior.file)).size) throw Error('未找到之前的副本')
        updated = {
          source:prior.source ?? prior.file, current:prior, range:prior.range,
          previous:undo ? history.previous.slice(1) : [current,...history.previous],
          future:undo ? [current,...history.future] : history.future.slice(1),
        }
      }
      await validate()
      assertCurrent()
      replace(index,updated.current.file,output)
      setRequested(undefined)
      put(index,updated)
    } catch (reason) {
      if (live().mounted && live().revision === revision) {
        if (pending) rejectRequest(reason)
        else fail(explain(reason))
      }
    } finally { run(active => active === revision ? undefined : active) }
  }

  // An accepted tool operation waits for the identified asset to decode. Manual adjustments
  // remain previews until explicitly adopted. A failed render never schedules its own retry.
  const start = useStudioEvent(commit)
  const started = useRef<Requested | undefined>(undefined)
  useEffect(() => {
    if (!pending || started.current === pending || busy) return
    if (error) {
      rejectRequest()
      return
    }
    if (!loaded) return
    started.current = pending
    void start('adopt')
  },[pending,busy,loaded,error,start])

  const discard = () => {
    if (busy) return
    if (pending) { claimed.current = undefined; setRequested(undefined); toggle(false); return }
    put(index,{ ...history, preview:undefined, range:current.range })
  }
  return {
    index, request, toolRevision, requested:!!pending, sourceId, loaded, error, fail,
    cardFailure:requestFault?.card ? requestFault.message : undefined, cardEdit:current.cardEdit,
    retry:() => { report(undefined); reload(n => n+1) }, supported, enabled,
    locked:!!preview || busy, busy, compare, toggle, preview, open, expand, label,
    canUndo:!!loaded && !!history.previous.length, canRedo:!!loaded && !!history.future.length,
    range, select, edit, visible, prompt, propose, discard, commit,
  }
}
export type MediaAdjustmentState = ReturnType<typeof useMediaAdjustment>
