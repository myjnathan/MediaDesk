/** Author commands for the registered alca_jianying tool and the isolated Douyin preparation view. */
import { handoffText } from './platform-topics.ts'
import type { Revision } from './studio-store.ts'

export const editorLabels = {
  conflict:'交付与当前稿件不符。请返回原会话读取最新版本，保留手改和成片。',
  storage:'抖音稿暂存失败。请保留原稿和剪映导出，恢复存储后再核对。',
  saved:'剪映成片已单独暂存。可从原稿选择「查看剪映成片」',
  offered:'已收到剪映导出，保留原稿。播放和平台处理结果需另行核对。',
  preview:'正在查看剪映导出。用 alca_jianying 查询工程和预览版本，文件本身不能证明字幕可编辑。',
  stale:'这份成片不在原会话或已有更新。请返回委托稿，核对最新导出后再准备抖音稿。',
  decodeFailed:'未能载入画面，播放结果待核对。请重新加载原成片',
  readPending:'正在回查原成片…', readFailed:'成片待核对。请返回原稿找回上次导出，保留原文件',
  undo:'撤销小雀字幕', undoDraft:'撤销指令已加入对话草稿。发送后只回退小雀修改的 B 字幕',
  failed:'无法加入对话草稿，请核对当前会话',
  undoDelivery:'撤销本次交付', undone:'成片已移入暂存作品的「已移除」，可恢复。原稿和剪映工程已保留',
  version:'原稿版本', back:'返回文案', delivery:'剪映导出 · 抖音视频稿 · 交付', original:'原稿保留 · 工程可编辑性请核对重开回执',
  previous:'查看上一份交付', view:'查看剪映成片 · 交付', source:'返回剪映委托稿',
  movie:'剪映成片', edit:'编辑抖音稿', recovery:'请返回原稿或查看之前的交付',
  loaded:'视频画面已载入 · 抖音处理情况需在准备页核对', loading:'正在核对视频…',
} as const

/** Operations the author may request from the current conversation. */
export type EditorAction = 'create' | 'status' | 'takeover' | 'inspect' | 'caption' | 'undo' | 'export' | 'show'
type Fields = { copy:string; a:string; b:string; caption?:string; srt?:string }
const asset = /^[\p{L}\p{N} _·-]{1,96}\.mp4$/iu
const subtitleFile = /^[\p{L}\p{N} _·-]{1,96}\.srt$/iu
const caption = /^[\p{L}\p{N} ，。！？、·：,.!?-]{1,64}$/u
const report = '请报告实际连接方式、工程版本、已核实的进度、手改差异与下一步。'
const pending = '若有 pendingExport，仅用一次 inspect 有界回查原请求。仍待核对时保留已有版本，说明原因并结束本轮。'
const read = '先用 alca_jianying inspect 回读剪映当前工程，核对 A、B 时长、剪点与字幕。'
const commands = {
  status:'仅用 alca_jianying status 查询本稿剪映记录、候选与上次导出版本。',
  takeover:'我来接管剪映，调用 alca_jianying takeover 停止旧操作。',
  inspect:read+'本轮只读，按原请求核查一次，保留手改与候选。',
  undo:read+'仅用最新版本调用 undo 撤销小雀上次的 B 字幕修改，保留人工剪点与 A 字幕。',
  export:read+'无待核对请求且版本一致时，用最新版本调用 export 导出成片，交给创作台播放，保留原稿。'+pending,
  show:'请用 alca_jianying status 只读查询本稿剪映导出。'+pending+'本轮已自动交付则结束。否则仅对已核实的上次版本用 show 打开预览，勿重复导出。',
}

/** @param action - Explicit choice in the current editor.
 * @param fields - Author-supplied local names and subtitle, never arbitrary paths.
 * @returns Editable conversation draft. An empty command disables delegation.
 */
export function editorPrompt(action:EditorAction,fields:Fields) {
  if (action !== 'create' && action !== 'caption') return commands[action]+report
  const { copy,a,b,caption:text = '',srt = '' } = fields
  if (action === 'caption') {
    if (text.trim() !== text || !caption.test(text)) return ''
    return read+'若有字幕冲突，保留手改与候选。仅用最新版本调用 caption 修改 B 字幕为「'+text+'」，保留 A 的剪点与字幕。'+report
  }
  if (!copy.includes('副本') || !/^[\p{L}\p{N} _·-]{1,60}$/u.test(copy) || copy.trim() !== copy ||
      !asset.test(a) || !asset.test(b) || a.trim() !== a || b.trim() !== b || a === b) return ''
  const pair = '优先按 alca-jianying-pilot 技能使用官方 MCP，仅由 Alca 补齐缺少的操作。请用 alca_jianying create 在已授权的剪映空工程「'+
    copy+'」按顺序剪辑 A「'+a+'」、B「'+b+'」，'
  if (srt) {
    if (!subtitleFile.test(srt) || srt.trim() !== srt) return ''
    return pair+'使用字幕文件「'+srt+'」（传 srt，省略 caption）。重开核对两段均可独立选择、两条字幕均可编辑。定位不唯一或焦点变化立即中止。'+report
  }
  if (text.trim() !== text || !caption.test(text)) return ''
  return pair+'添加 B 字幕「'+text+'」。重开核对两段均可独立选择、字幕可编辑，保留原件。'+report
}

/** @param workId - Saved video edition identity.
 * @param revision - Immutable text, topics and ordered media.
 * @returns The same fields for both account binding and compose.
 */
export function videoTarget(workId:string,revision:Revision) {
  return { platform:'douyin',workId,version:revision.version,title:revision.title,
    body:handoffText('douyin',revision.body,revision.tags),files:revision.media ?? [] }
}

/** @param reply - Response to a bound video compose, never a login or selection event.
 * @returns Only handover follows the host's processing and page verification checks.
 */
export function videoFeedback(reply:{ kind:string;waitingForLogin?:boolean;canRecheck?:boolean;message?:string }) {
  if (reply.kind === 'stale') return { stage:'error',message:reply.message || '账号、素材或版本已改变。请返回重新核对' }
  if (reply.waitingForLogin) return { stage:'login',message:'请在抖音完成登录，再核对本版。小红书不受影响' }
  if (reply.kind === 'handover') return { stage:'ready',message:reply.message || '抖音已核对账号、文案、话题、视频画面和转码，已停在发布前' }
  const stage = reply.kind === 'manual' && reply.canRecheck === true ? 'recheck' : 'error'
  return { stage,message:reply.message || '视频处理结果待核对。请查看官网，避免重复上传' }
}
