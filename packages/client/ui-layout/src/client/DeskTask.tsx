/** Prepare work in the actual conversation without submitting it or granting permissions. */
import { roughInstructions } from './rough-cut.ts'
import { useMediaNames, copyLabel } from './media-names.ts'
import { playback, playbackPrompt, type EditorReceipt } from './studio-playback.ts'
import { useAgenda, today, useNow } from './creator-plans.ts'
import { media, type MediaFile } from './studio-media.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { CreatorContext } from './StudioCompanion.tsx'
import css from './DeskTask.module.css'

const editors = ['QuickTime Player', '剪映专业版', 'Final Cut Pro', 'DaVinci Resolve', 'Adobe Premiere Pro', 'CapCut']
type EditorHost = { mediaDeskEditor?: (payload: object) => Promise<EditorReceipt> }
const suggestions = {
  预览片段: '从头预览这份副本。观察开头和结尾是否有多余停顿或黑帧，给出时间点，先不要修改。',
  粗剪副本: '在副本中标记可删的停顿。先给出保留区间和理由，由我确认后才能调整时间线。',
  检查字幕: '对照字幕和画面，列出遮挡、断句或明显不同步的时间点。无法判断时保留原状。',
  检查导出参数: '只查看影片或项目属性，记录分辨率、帧率、时长与音轨。找不到时如实说明，不开始导出。',
}
const goals = Object.keys({ ...suggestions, ...playback }) as (keyof typeof suggestions | keyof typeof playback)[]
const isTransport = (goal: typeof goals[number]): goal is keyof typeof playback => Object.hasOwn(playback, goal)

/**
 * @param props - The shell owns the current work. The provider owns grants and Session input.
 * @returns A contextual task form beside the current work.
 */
export function DeskTask({ layout, hidden }: { layout: AppFrameProps; hidden: boolean }) {
  const { state: { plans } } = useAgenda()
  const { names } = useMediaNames()
  const count = today(plans, useNow()).length
  const [verified, verify] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const launch = () => { setOpen(true) }
    window.addEventListener('mediadesk:computer', launch)
    return () => { window.removeEventListener('mediadesk:computer', launch) }
  }, [])
  const [target, setTarget] = useState(editors[0] ?? 'QuickTime Player')
  const [goal, setGoal] = useState<typeof goals[number]>(goals[0] ?? '预览片段')
  const [requests, store] = useState<Partial<Record<typeof goal, string>>>({})
  const request = requests[goal] ?? ''
  const [seconds, setSeconds] = useState('')
  const hasInput = !!seconds || Object.values(requests).some(value => value.trim())
  const change = (value: string) => { store(old => ({ ...old, [goal]: value })) }
  const [result, report] = useState('')
  const ctx = useContext(CreatorContext)
  const handoff = ctx?.handoff
  const loaded = useRef<typeof handoff>(undefined)
  const [candidate, offer] = useState('')
  const [reload, refresh] = useState(0)
  const conversation = layout.useSessions((state) => {
    const owners = Object.values(state.byId).filter(row => (row.retainedBy.mainView ?? 0) > 0)
    return owners.length === 1 ? owners[0]?.id : undefined
  })
  const [installed, found] = useState<boolean>()
  const [videos, list] = useState<MediaFile[]>([])
  const [file, choose] = useState('')
  const [receipt, confirm] = useState<EditorReceipt>()
  const [opening, wait] = useState(false)
  const [unavailable, warn] = useState(false)
  const prepare = (next: string) => {
    offer(''); store({}); setSeconds(''); report(''); choose(next); verify(false); confirm(undefined)
    refresh(n => n + 1)
  }
  useEffect(() => {
    if (!handoff || handoff === loaded.current || hidden || opening) return
    loaded.current = handoff
    setOpen(true)
    if (hasInput || receipt || (file && file !== handoff.file)) offer(handoff.file)
    else prepare(handoff.file)
  }, [handoff, hidden, opening, hasInput, receipt, file])
  const bridge = (window as Window & EditorHost).mediaDeskEditor
  const current = ctx?.work.revisions[0]?.media ?? []
  useEffect(() => {
    if (!open || hidden) return
    let active = true
    found(undefined)
    if (bridge) {
      void bridge({ op: 'check', editor: target }).then((result) => {
        if (active) found(result.ok && !!result.installed)
      }, () => { if (active) found(false) })
    } else found(false)
    return () => { active = false }
  }, [bridge, open, hidden, target])
  useEffect(() => {
    if (!open || hidden) return
    let active = true
    void media({ op: 'list' }).then((result) => {
      if (!active) return
      list((result.files ?? []).filter(item => item.file.endsWith('.mp4')))
      warn(false)
    }, () => { if (active) { list([]); warn(true) } })
    return () => { active = false }
  }, [open, hidden, reload])
  const activity = (expanded: boolean) => conversation && layout.renderSlot('shell.activity', {
    conversation, expanded, stop: layout.renderSlot('shell.stop', { conversation }),
  })
  const selected = videos.find(item => item.file === file)
  const handover = async () => {
    if (!bridge || !selected || !installed || opening || receipt?.name) return
    wait(true)
    try { confirm(await bridge({ op: 'open', file, editor: target })) }
    catch { confirm({ ok: false, error: '打开结果不明。请先核对目标窗口。' }) }
    finally { wait(false) }
  }
  const transport = isTransport(goal)
  const seek = goal === '定位到时间'
  const prompt = transport ? playbackPrompt(goal, receipt, !candidate && !!selected && verified && !!installed, seconds)
    : !candidate && verified && installed && (!file || selected && receipt?.ok && !!receipt.name) && request.trim() ? [
      '使用 Computer Use，仅在「' + target + '」完成「' + goal + '」。',
      receipt?.ok && receipt.name ? '只处理剪辑副本「' + receipt.name + '」。' : '作者确认已打开工作副本。只观察唯一能核实的副本窗口，不能确定时请作者选择素材。',
      '先观察当前窗口并核实应用与素材。应用不可用、未授权、目标改变或上一步结果不明确时，停止并交还控制。',
      '任务要求：' + request.trim(),
      ...(goal === '粗剪副本' && file ? [roughInstructions(file)] : []),
      '仅在工作副本上做可撤销操作。核对结果后简要回答，省略进程清单和逐步日志。无法访问时给出一个本地替代步骤。不得覆盖原件、删除、登录、付费、外发或发布。保存、导出和不可撤销操作前停止。',
    ].join('\n') : ''
  if (hidden) return null
  return <div className={css.dock} onKeyDown={(e) => {
    if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) }
  }}>
    {!!count && ctx && <button type="button" onClick={() => { setOpen(false); ctx.agenda() }}>今日待办 · {count}</button>}
    {!open && activity(false)}
    {result && <span role="status">{result}</span>}
    {open && <section className={css.card} aria-label="电脑操作">
      <div className={css.line}><strong>让 Muse 协助剪辑</strong>
        <button type="button" onClick={() => { setOpen(false) }} aria-label="收起电脑操作">×</button>
      </div>
      {activity(true)}
      <div className={css.access}>{layout.renderSlot('shell.computer', { editor: target })}</div>
      {candidate && <div className={css.media}>
        <b>已有一份剪辑任务</b>
        <p>换用刚导出的视频会清空旧要求。之前创建的副本会保留。</p>
        <div className={css.options}>
          <button type="button" onClick={() => { offer('') }}>保留当前任务</button>
          <button type="button" onClick={() => { prepare(candidate) }}>换用新副本</button>
        </div>
      </div>}
      <div className={css.pair}>
        <label>目标应用<select value={target} disabled={opening} onChange={(e) => {
          setTarget(e.target.value); confirm(undefined); verify(false); store({}); setSeconds(''); found(undefined)
        }}>
          {editors.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>操作<select value={goal} onChange={(e) => {
          const next = goals.find(item => item === e.target.value)
          if (!next) return
          setGoal(next)
        }}>
          {goals.map(name => <option key={name}>{name}</option>)}
        </select></label>
      </div>
      <div className={css.media}>
        <p>{installed === undefined ? '正在检查本机应用…' : installed ? '已在本机找到 ' + target : '未在常用目录确认此应用，仍可准备操作步骤。'}</p>
        <label>工作素材<select value={file} disabled={opening}
          onChange={(e) => { choose(e.target.value); confirm(undefined); verify(false); store({}) }}>
          <option value="">选择副本或核对已打开的视频</option>
          {videos.map(item => <option key={item.file} value={item.file}>
            {current.includes(item.file) ? '本篇 · ' : ''}{copyLabel(names, item.file)} · {new Date(item.modified).toLocaleString('zh-CN')} · {Math.ceil(item.size / 1024)} KB
          </option>)}
        </select></label>
        <div className={css.options}>
          <button type="button" disabled={!selected || !installed || opening || !!receipt || !!candidate}
            onClick={() => { void handover() }}>{opening ? '正在准备…' : '打开剪辑副本'}</button>
          <button type="button" disabled={opening} onClick={() => { setOpen(false); ctx?.materials() }}>内置剪辑</button>
        </div>
        {unavailable && <p role="alert">无法读取素材库。</p>}
        {file && selected && <code title={file}>当前选中 · {copyLabel(names, file)}</code>}
        {file && !receipt && <p>仅打开 MP4 副本。请核对出现的窗口和文件名。</p>}
        {receipt && <p role={receipt.ok ? 'status' : 'alert'}>{receipt.ok ? '已发出打开请求，请核对文件名。' : receipt.error}
          {receipt.name && <code>{receipt.name}</code>}</p>}
      </div>
      {!file && !transport && <label className={css.verified}>
        <input type="checkbox" checked={verified} disabled={!installed} onChange={(e) => { verify(e.target.checked) }} />已在目标应用打开并核对工作副本</label>}
      {goal === '检查字幕' && <p>只想看第一条字幕？在输入框点「＋」→「提取首条字幕」，无需电脑操作权限。</p>}
      {receipt?.ok && !!receipt.name && <label className={css.verified}>
        <input type="checkbox" checked={verified} onChange={(e) => { verify(e.target.checked) }} />我已核对窗口和副本</label>}
      {transport ? <div className={css.media}>
        <b>{goal} · {goal === '核对播放状态' ? '只读取状态' : seek ? '最多设置一次播放头' : '最多按一次按钮'}</b>
        {seek && <label>定位到第几秒<input type="text" value={seconds} inputMode="decimal" maxLength={7}
          placeholder="例如 4.125" onChange={(e) => { setSeconds(e.target.value) }} /></label>}
        {seek && <p>请输入 0 到 599.999 秒，最多三位小数。</p>}
        {(seek || goal === '前一帧' || goal === '后一帧') && <p>先暂停副本。软件需提供可读取的毫秒时间码，无法核对时会停下。</p>}
        <p>{!selected ? '先选择已导出的 MP4，再打开独立的剪辑副本。'
          : !receipt?.ok || !verified ? '请先打开并核对这份副本。只有文件名完全匹配的可见窗口才可操作。'
            : '只操作已授权的副本窗口。窗口或控件不唯一时自动停下。'}</p>
      </div> : <>
        {goal === '粗剪副本' && file && <p>请 Muse 只读核对并给出剪辑单。回到资料，从副本库重新编辑这条 MP4，再导入剪辑单。</p>}
        <label>剪辑要求<textarea value={request} rows={2} maxLength={1200} placeholder="例如，预览第 3 到 8 秒，检查字幕和画面是否同步。" onChange={(e) => { change(e.target.value) }} /></label>
        <div className={css.options}>
          <button type="button" disabled={!!request.trim() || !!candidate}
            onClick={() => { change(suggestions[goal]) }}>带入建议步骤</button>
          {request && <button type="button" onClick={() => { change('') }}>清空要求</button>}
        </div>
      </>}
      <p>加入对话只写入草稿。发送后需要模型、系统权限和应用授权，可在对话中停止。</p>
      <div className={css.submit}>
        {layout.renderSlot('shell.prompt', { label: '加入对话', prompt, completed: (applied) => {
          report(applied ? '已加入草稿，尚未发送' : '会话不可写，请稍后重试')
          if (applied) { setOpen(false); store({}); setSeconds(''); confirm(undefined); choose(''); verify(false) }
        } })}
      </div>
    </section>}
  </div>
}

