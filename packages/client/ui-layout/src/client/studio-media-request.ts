/** Resolve requests against the visible editor. Manual previews and asynchronous tool operations have distinct lifecycles. */
import type { StudioResult } from './studio-contract.ts'
import type { MediaAdjustmentState } from './useMediaAdjustment.ts'

type Target = {
  id:string
  revision:string
  media:string[]
  title:string
  channel:string
  draft:boolean
}

const reject = (message:string,code = 'invalid'):StudioResult => ({ ok:false,code,message })

/** @param args - Untrusted tool arguments. @param target - Snapshot of the foreground draft or work.
 * @param editor - Current preview controls. @returns The ordered selection or an acknowledgement of the accepted operation. */
export function requestMedia(args:object,target:Target,editor:MediaAdjustmentState):StudioResult {
  const { action,id,revision,mediaId,instruction } = args as Record<string,unknown>
  const { media,channel,title } = target
  if (action === 'get' && Object.keys(args).length === 2) {
    const sample = media.some(file => file.startsWith('Sample-'))
    const saved = sample ? 'sample' : 'work'
    let status = 'ready'
    let message = '当前稿件的素材按右侧顺序排列，序号从 1 开始。'
    if (editor.error) {
      status = 'error'
      message = editor.cardFailure ?? '素材读取或处理失败，未采用本次修改。请在右侧核对素材后再试。'
    } else if (editor.requested || editor.busy) {
      status = 'applying'
      message = '仍在处理素材，暂存结果待核对。请勿重复提交。'
    } else if (editor.preview) status = 'preview'
    return { ok:true,message,data:{
      id:target.id,revision:target.revision,title,channel,media,mediaCount:media.length,
      source:target.draft ? 'draft' : saved, sample, selected:media.length ? editor.index+1 : 0,
      status, message,
      ...(status === 'ready' && editor.cardEdit && { cardEdit:{...editor.cardEdit,file:media[editor.index],page:editor.index+1} }),
      handoff:media.filter(file => /\.(png|mp4)$/.test(file)),
    } }
  }
  if (action !== 'update' || Object.keys(args).length !== 6 || typeof mediaId !== 'string' ||
      typeof instruction !== 'string' || !instruction.trim() || instruction.length > 400 || /[\u0000-\u001f]/.test(instruction)) {
    return reject('一次只能为一份素材请求一项修改。')
  }
  const index = media.indexOf(mediaId)
  if (target.id !== id || target.revision !== revision || index < 0 || media.lastIndexOf(mediaId) !== index) {
    return reject('稿件、版本或素材已变化，请重新读取当前稿件。','conflict')
  }
  try {
    editor.request(index,instruction)
    return { ok:true,message:'已开始处理，稍后请重新读取当前稿核对结果。',
      data:{ status:'applying',mediaId,selected:index+1 } }
  } catch (reason) {
    return reject(reason instanceof Error ? reason.message : '无法处理本次修改，请核对素材和指令。')
  }
}
