/** Platform handover is intentionally separate from account credentials and from publishing. */
const manual = (name: string, home: string) => ({ name, home, editor: home, routes: [] as string[] })
export const sites = {
  bilibili: manual('哔哩哔哩', 'https://member.bilibili.com/platform/home'),
  kuaishou: manual('快手', 'https://cp.kuaishou.com/'),
  channels: manual('视频号', 'https://channels.weixin.qq.com/platform/'),
  wechat: manual('公众号', 'https://mp.weixin.qq.com/'),
  tiktok: manual('TikTok', 'https://www.tiktok.com/tiktokstudio'),
  instagram: manual('Instagram', 'https://www.instagram.com/'),
  youtube: manual('YouTube', 'https://studio.youtube.com/'),
  red: { name: '小红书', home: 'https://creator.xiaohongshu.com/', editor: 'https://creator.xiaohongshu.com/publish/publish', routes: ['/publish/publish'] },
  douyin: { name: '抖音', home: 'https://creator.douyin.com/', editor: 'https://creator.douyin.com/creator-micro/content/upload', routes: ['/creator-micro/content/upload', '/creator-micro/content/post/video', '/creator-micro/content/post'] },
  x: { name: 'X', home: 'https://x.com/home', editor: 'https://x.com/intent/tweet', routes: ['/intent/tweet', '/intent/post', '/compose/post', '/compose/tweet'] },
}
export type Platform = keyof typeof sites
export type Draft = {
  op: 'compose'
  platform: Platform
  workId: string
  version: number
  title: string
  body: string
  files: string[]
}
export type Handoff = Draft | { op: 'dashboard' | 'clear' | 'focus'; platform: Platform }
  | { op: 'browser'; platform: 'tiktok' | 'instagram' | 'youtube' }
  | { op: 'station-check' | 'station-list' | 'station-guide'; platform: 'douyin' }
export type Step = 'check' | 'select' | 'write' | 'verify'
export type Attachment = { mime: 'image/png' | 'video/mp4'; bytes: string }
export type Progress = 'wait' | 'occupied' | 'ready' | 'selected' | 'written' | 'matched' | 'unavailable'

function insist(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}

/** @param payload - Only explicit author-selected fields. @returns Validated request with no arbitrary destinations. */
export function parseHandoff(payload: unknown): Handoff {
  insist(payload && typeof payload === 'object' && !Array.isArray(payload), '请选择目标平台。')
  const { platform, op, workId, version, title, body, files, reviewed } = payload as Record<string, unknown>
  insist(platform === 'red' || platform === 'x' || platform === 'douyin' || platform === 'bilibili'
    || platform === 'kuaishou' || platform === 'channels' || platform === 'wechat'
    || platform === 'tiktok' || platform === 'instagram' || platform === 'youtube', '平台不可用。')
  if (op === 'browser' || op === 'station-check' || op === 'station-list' || op === 'station-guide') {
    insist(Object.keys(payload).length === 2 && Object.hasOwn(payload, 'op') && Object.hasOwn(payload, 'platform'), '请仅选择平台操作。')
    if (op === 'browser') {
      insist(platform === 'tiktok' || platform === 'instagram' || platform === 'youtube', '请从桌面后台进入该平台。')
      return { op, platform }
    }
    insist(platform === 'douyin', '请选择抖音小站。')
    return { op, platform }
  }
  if (op === 'dashboard' || op === 'clear' || op === 'focus') return { op, platform }
  insist(sites[platform].routes.length, '此平台仅支持在官网手动发布。')
  insist(op === 'compose' && typeof workId === 'string' && /^[\w-]{1,80}$/.test(workId)
    && typeof version === 'number' && Number.isSafeInteger(version) && version > 0 && reviewed === true, '请确认当前版本已审阅。')
  insist(typeof title === 'string' && title.trim() && title.length <= 120 && typeof body === 'string' && body.trim() && body.length <= 50250, '请检查标题和正文。')
  insist(platform !== 'x' || Array.from(body).length <= 280, 'X 预填内容超过 280 字符，请精简正文和话题。')
  insist(Array.isArray(files) && files.length <= 12 && new Set(files).size === files.length
    && files.every((name: unknown) => typeof name === 'string' && /^MediaDesk-[a-f0-9-]{36}\.(png|mp4)$/.test(name)), '请仅选择已导出的图片或视频。')
  const movies = files.filter((f: string) => f.endsWith('.mp4')).length
  insist(!movies || files.length === 1, '视频请单独交接，每次一条。')
  insist(platform !== 'x' || files.length <= 4, '本次 X 交接支持最多四张图片。')
  insist(platform !== 'red' || files.length > 0, '请先添加小红书所需的图片或视频副本。')
  insist(platform !== 'douyin' || movies === 1, '抖音视频交接需要一份 MP4 副本。')
  return { op, platform, workId, version, title, body, files: files as string[] }
}

/** @param req - Validated handoff. @returns Canonical creator URL. */
export function destination(req: Handoff) {
  if (req.op === 'station-guide') return 'https://creator.douyin.com/doubridge/portal/guide'
  insist(req.op !== 'station-check' && req.op !== 'station-list', '小站检测不需要打开网页。')
  const site = sites[req.platform]
  if (req.op !== 'compose') return site.home
  const url = new URL(site.editor)
  if (req.platform === 'x') url.searchParams.set('text', req.body)
  if (req.platform === 'red' && req.files[0]?.endsWith('.png')) url.searchParams.set('target', 'image')
  return url.href
}

/** @param platform - Target site. @param value - Navigation candidate. @returns Whether the site owns this top-level destination. */
export function allowedPage(platform: Platform, value: string) {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return !url.username && !url.password && url.origin === new URL(sites[platform].home).origin && url.protocol === 'https:'
}

/** @param platform - Target site. @param value - Current URL. @returns Whether the form can be inspected for this site. */
export function eligibleEditor(platform: Platform, value: string) {
  return allowedPage(platform, value) && sites[platform].routes.includes(new URL(value).pathname.replace(/\/$/, ''))
}

// This function runs in an isolated JS world. No closures, DOM snippets from the author,
// parent IPC, cookie access, synthetic button clicks, keyboard shortcuts or form submission.
async function editorStep(origin: string, routes: string[], platform: Platform, title: string, body: string,
  kinds: string[], step: Step, attachments: Attachment[], expected: string[]): Promise<Progress> {
  if (location.origin !== origin || !routes.includes(location.pathname.replace(/\/$/, '')) || window.top !== window) return 'unavailable'
  const unique = (selector: string) => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter(node => node.getClientRects().length && getComputedStyle(node).visibility === 'visible'
        && !node.matches('[disabled],[readonly],[aria-disabled=true]'))
    return nodes.length === 1 ? nodes[0] : undefined
  }
  const headline = platform === 'x' ? undefined : unique('input[placeholder*="标题"],textarea[placeholder*="标题"]')
  const editor = unique(platform === 'x' ? '[data-testid="tweetTextarea_0"][contenteditable=true]'
    : platform === 'red'
      ? '.tiptap[contenteditable=true],.ql-editor[contenteditable=true],textarea[placeholder*="正文"],[contenteditable=true][data-placeholder*="正文"]'
      : '.zone-container[contenteditable=true],.editor-kit-container [contenteditable=true],[contenteditable=true][data-placeholder*="描述"],textarea[placeholder*="描述"]')
  const plain = (node: HTMLElement) => (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
    ? node.value : node.innerText).replace(/\r\n/g, '\n').trim()
  const empty = (node: HTMLElement) => !plain(node) && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
    || (!node.textContent.trim() && !node.querySelector(':not(p,br,div,span),[contenteditable=false],[data-mention]')))
  const fields: [HTMLElement, string][] = []
  if (headline) fields.push([headline, title])
  if (editor) fields.push([editor, body])
  if (fields.some(([node, text]) => !empty(node) && plain(node) !== text.trim())) return 'occupied'
  const complete = editor && (platform === 'x' || headline)
  const matched = complete && fields.every(([node, text]) => plain(node) === text.trim())
  if (step === 'verify') {
    if (!matched) return 'wait'
    if (!kinds.length) return 'matched'
    // Some sites empty their input after accepting files. We cannot infer upload success from that.
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=file]')).filter(i => i.files?.length)
    const input = inputs[0]
    if (inputs.length !== 1 || !input?.files || input.files.length !== kinds.length || expected.length !== kinds.length) return 'unavailable'
    const selected = input.files
    for (let i = 0; i < kinds.length; i++) {
      const file = selected.item(i)
      if (!file || file.name !== 'MediaDesk-' + String(i + 1) + '.' + (kinds[i] ?? '') || file.size > 32 * 1024 * 1024) return 'unavailable'
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('') !== expected[i]) return 'unavailable'
    }
    return input.isConnected && input.files === selected
      && fields.every(([node, text]) => node.isConnected && plain(node) === text.trim()) ? 'matched' : 'unavailable'
  }
  if (step === 'check' || step === 'select') {
    if (!kinds.length) return matched ? 'matched' : complete ? 'ready' : 'wait'
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=file]')).filter((input) => {
      const accept = input.accept.toLowerCase()
      return !input.disabled && (kinds.length === 1 || input.multiple)
        && kinds.every(ext => ext === 'png' ? /image\/(\*|png)|\.png/.test(accept) : /video\/(\*|mp4)|\.mp4/.test(accept))
    })
    const input = inputs[0]
    if (inputs.length !== 1 || !input) return 'wait'
    if (input.files?.length || document.querySelector('[data-testid="attachments"] img,.upload-list .upload-item,.upload-success,.video-preview video')) return 'occupied'
    if (step === 'check') return 'ready'
    if (attachments.length !== kinds.length) return 'unavailable'
    const transfer = new DataTransfer()
    for (const [i, item] of attachments.entries()) {
      const raw = atob(item.bytes)
      const buffer = new Uint8Array(raw.length)
      for (let j = 0; j < raw.length; j++) buffer[j] = raw.charCodeAt(j)
      transfer.items.add(new File([buffer], `MediaDesk-${i + 1}.${kinds[i] ?? 'bin'}`, { type: item.mime }))
    }
    input.files = transfer.files
    if (input.files.length !== kinds.length) return 'unavailable'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'selected'
  }
  if (!complete) return 'wait'
  if (matched) return 'matched'
  for (const [node, text] of fields) {
    if (plain(node) === text.trim()) continue
    if (!node.isConnected || plain(node)) return 'occupied'
    node.focus()
    const ready = () => node.isConnected && document.activeElement === node && empty(node)
      && !node.matches('[disabled],[readonly],[aria-disabled=true]')
    if (!ready()) return 'occupied'
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      const prototype = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(node, text)
      node.dispatchEvent(new Event('input', { bubbles: true }))
      node.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      if (document.activeElement !== node || !node.isContentEditable) return 'unavailable'
      const selection = window.getSelection()
      if (!selection) return 'unavailable'
      selection.selectAllChildren(node)
      selection.collapseToEnd()
      const options = { data: text, inputType: 'insertText', bubbles: true, composed: true }
      if (!node.dispatchEvent(new InputEvent('beforeinput', { ...options, cancelable: true }))) return 'unavailable'
      if (!ready()) return 'unavailable'
      node.innerText = text
      selection.selectAllChildren(node)
      selection.collapseToEnd()
      node.dispatchEvent(new InputEvent('input', options))
    }
  }
  return 'written'
}

/** @param draft - Frozen reviewed content. @param step - One bounded operation. @param attachments - Only selected copies.
 * @param expected - Byte digests in approved file order for final verification.
 * @returns A closure-free isolated script with JSON arguments.
 */
export function fillScript(draft: Draft, step: Step, attachments: Attachment[] = [], expected: string[] = []) {
  const site = sites[draft.platform]
  insist(site.routes.length, '此平台不支持页面填稿。')
  const args = [new URL(site.home).origin, site.routes, draft.platform, draft.platform === 'x' ? '' : draft.title,
    draft.body, draft.files.map(f => f.endsWith('.mp4') ? 'mp4' : 'png'), step, attachments, expected]
  return '(' + editorStep.toString() + ')(...' + JSON.stringify(args) + ')'
}
