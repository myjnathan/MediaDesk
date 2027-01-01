import { nextCaption } from './finish-photo.ts'
/** The conversation owns tool execution. The Studio owns its editable command draft and local exports. */
import { useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { editorPrompt, type EditorAction } from './EditorHandoff.ts'
import ui from './EditorHandoff.module.css'

const t = {
  panel:'剪映专员',
  instructions:'优先使用官方剪映 MCP 和剪辑技能，仅由 Alca 补齐缺少的操作。只处理授权副本',
  receipt:'实际连接方式、时间线和断点见本次对话回执。只有重开后核实两段和可编辑字幕，才能确认工程交还。',
  checkpoint:'手改后先重新读取工程。只改 B 字幕会保留 A 的剪点，同处冲突时保留手改和候选',
  retry:'导出超时或重开后，选「找回上次导出」回查原请求。结果待核对时保留上一版，避免重复导出',
  open:'在剪映打开空白副本，导入两段视频和字幕文件。按顺序填写文件名，无需路径',
  srt:'两条字幕的文件名（.srt）',
  subtitle:'填写字幕文件后按文件落轨。没有文件时可沿用上方 B 段字幕',
  copy:'工程名（含“副本”）', a:'A 段文件名（.mp4）', b:'B 段文件名（.mp4）', caption:'B 段字幕',
  create:'委派两段剪辑', status:'查版本与断点', takeover:'接管剪辑', inspect:'重新读取工程',
  captionAction:'只改 B 字幕', undo:'撤销小雀字幕', export:'导出到右侧', show:'找回上次导出',
  pending:'已加入对话草稿，发送后执行', failed:'无法写入对话，请核对当前会话',
  waiting:'对话运行中。要手动剪辑，请先选「停止本轮并接管」，核对停止结果后再操作', draft:'操作先加入本次对话草稿',
  prompt:'新工程', review:'接续当前工程', recovery:'接管与恢复',
} as const

type Props = {
  layout:AppFrameProps
  conversation:string
  running:boolean
}

/** @param props - Foreground session and existing conversation slots.
 * @returns Keyboard-accessible author commands. Adding a draft never reports tool success.
 */
export function EditorHandoffPanel({ layout,conversation,running }:Props) {
  const [fields,set] = useState({ copy:'',a:'',b:'',caption:'',srt:'' })
  const [expanded,expand] = useState(false)
  const [notice,report] = useState('')
  const field = (key:keyof typeof fields) => <label>{t[key]}
    <input type="text" spellCheck={false} value={fields[key]} autoComplete="off" onChange={(event)=>{
      set({ ...fields,[key]:event.currentTarget.value })
      report('')
    }}/>
  </label>
  const command = (action:EditorAction) => layout.renderSlot('shell.prompt',{
    label:action==='caption' ? t.captionAction : t[action],
    prompt:running ? '' : action==='caption'?nextCaption(fields.caption):editorPrompt(action,fields),
    completed:(ok)=>{ report(ok ? t.pending : t.failed) },
  })
  return <details className={ui.panel} onToggle={(event)=>{ expand(event.currentTarget.open) }}
    onKeyDown={(event)=>{
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.open) return
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus({ preventScroll:true })
    }}>
    <summary>{t.panel}</summary>
    {expanded && <div className={ui.content}>
      <div>{t.instructions}</div>
      <div role="status" aria-live="polite">{running ? t.waiting : notice || t.draft}</div>
      {running && layout.renderSlot('shell.activity',{ conversation,expanded:true,stop:null })}
      <div className={ui.actions} role="group" aria-label={t.recovery}>
        {!running && command('takeover')}{command('status')}{command('inspect')}{command('show')}
      </div>
      <div>{t.retry}</div>
      <div>{t.checkpoint}</div>
      {field('caption')}
      <div className={ui.actions} role="group" aria-label={t.review}>
        {command('caption')}{command('undo')}{command('export')}
      </div>
      <fieldset>
        <legend>{t.prompt}</legend>
        <div>{t.open}</div>
        {field('copy')}{field('a')}{field('b')}{field('srt')}
        <small>{t.subtitle}</small>
        {command('create')}
      </fieldset>
      <div>{t.receipt}</div>
    </div>}
  </details>
}
