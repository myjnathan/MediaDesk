/** Platform handover is intentionally separate from account credentials and from publishing. */
function creator(name: string, home: string, path: string | null, ...other: string[]) {
  return { name, home, editor: path ? new URL(path, home).href : home, routes: path ? [path, ...other] : other }
}
export const sites = {
  bilibili: creator('哔哩哔哩', 'https://member.bilibili.com/platform/home', '/platform/upload/video/frame', '/platform/upload/video/submission'),
  kuaishou: creator('快手', 'https://cp.kuaishou.com/', '/article/publish/video'),
  channels: creator('视频号', 'https://channels.weixin.qq.com/platform/', '/platform/post/create'),
  tiktok: creator('TikTok', 'https://www.tiktok.com/tiktokstudio', '/tiktokstudio/upload', '/creator-center/upload'),
  // These editors depend on the author's signed-in channel. Never invent a channel id or token.
  wechat: creator('公众号', 'https://mp.weixin.qq.com/', null, '/cgi-bin/appmsg'),
  instagram: creator('Instagram', 'https://www.instagram.com/', null, '/create/select', '/create/style', '/create/details'),
  youtube: creator('YouTube', 'https://studio.youtube.com/', null, '/channel/:id/videos/upload'),
  red: creator('小红书', 'https://creator.xiaohongshu.com/', '/publish/publish'),
  douyin: creator('抖音', 'https://creator.douyin.com/', '/creator-micro/content/upload',
    '/creator-micro/content/post/video', '/creator-micro/content/post/image', '/creator-micro/content/post'),
  x: creator('X', 'https://x.com/home', '/intent/tweet', '/intent/post', '/compose/post', '/compose/tweet'),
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
export type HandoffLease = { id: string; deadline: number }
export type Attachment = { mime: 'image/png' | 'video/mp4'; bytes: string }
export type Progress = 'hidden' | 'login' | 'wait' | 'occupied' | 'ready' | 'selected' | 'written' | 'matched' | 'preview' | 'unavailable'

function insist(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}

/** @param payload - Only explicit author-selected fields. @returns Validated request with no arbitrary destinations. */
export function parseHandoff(payload: unknown): Handoff {
  insist(payload && typeof payload === 'object' && !Array.isArray(payload), '请选择目标平台。')
  const { platform, op, workId, version, title, body, files } = payload as Record<string, unknown>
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
  insist(op === 'compose' && typeof workId === 'string' && /^[\w-]{1,80}$/.test(workId)
    && typeof version === 'number' && Number.isSafeInteger(version) && version > 0, '请先保存当前作品版本。')
  insist(typeof title === 'string' && title.trim() && title.length <= 120 && typeof body === 'string' && body.trim() && body.length <= 50250, '请检查标题和正文。')
  insist(platform !== 'x' || Array.from(body).length <= 280, 'X 预填内容超过 280 字符，请精简正文和话题。')
  insist(Array.isArray(files) && files.length <= 12 && new Set(files).size === files.length
    && files.every((name: unknown) => typeof name === 'string' && /^MediaDesk-[a-f0-9-]{36}\.(png|mp4)$/.test(name)), '请仅选择已导出的图片或视频。')
  const movies = files.filter((f: string) => f.endsWith('.mp4')).length
  insist(!movies || files.length === 1, '视频请单独交接，每次一条。')
  insist(platform !== 'x' || files.length <= 4, '本次 X 交接支持最多四张图片。')
  if (platform === 'wechat') insist(!movies, '公众号只交接正文与图片，请手动插入视频。')
  else if (platform === 'red' || platform === 'douyin' || platform === 'instagram') {
    insist(files.length > 0, '请先添加图片或一条视频。')
  } else if (platform !== 'x') insist(movies === 1, sites[platform].name + '交接需要一份 MP4 副本。')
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
  if (req.platform === 'douyin' && req.files[0]?.endsWith('.png')) url.searchParams.set('default-tab', '3')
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
  return allowedPage(platform, value) && editorRoute(platform, sites[platform].routes, new URL(value))
}

// Shared by the host and isolated renderer so a navigation between checks cannot relax the route.
function editorRoute(platform: Platform, routes: string[], page: Pick<Location, 'pathname' | 'search'>) {
  const path = page.pathname.replace(/\/$/, '')
  if (platform === 'youtube') return /^\/channel\/UC[\w-]+\/videos\/upload$/.test(path)
  if (!routes.includes(path)) return false
  const query = new URLSearchParams(page.search)
  return platform !== 'wechat' || (query.get('action') === 'edit' && !query.has('appmsgid'))
}

// This function runs in an isolated JS world. No closures, DOM snippets from the author,
// parent IPC, cookie access, synthetic button clicks, keyboard shortcuts or form submission.
async function editorStep(onRoute: typeof editorRoute, origin: string, routes: string[], platform: Platform, title: string, body: string,
  kinds: string[], step: Step, attachments: Attachment[], expected: string[], lease?: HandoffLease): Promise<Progress> {
  // A digest can finish after the native pane is hidden and shown again.
  const current = () => !lease || (Date.now() < lease.deadline && document.visibilityState === 'visible'
    && (globalThis as { revokedHandoff?: string }).revokedHandoff !== lease.id)
  if (lease && step === 'check' && document.visibilityState === 'hidden') return 'hidden'
  if (!current()) return 'unavailable'
  if (location.origin !== origin || window.top !== window) return 'unavailable'
  if (!onRoute(platform, routes, location)) return /^\/login\/?$/.test(location.pathname) ? 'login' : 'unavailable'
  const visible = (node: HTMLElement) => node.getClientRects().length && getComputedStyle(node).visibility === 'visible'
    && !node.closest('[hidden],[inert],[aria-hidden=true]')
  const login = 'input[type=password],.login-mask,.login-modal,[role=dialog][aria-label*="登录"]'
  const selectorForLogin = platform === 'douyin' ? login + ',[class*="douyin-login-container-"]' : login
  if (Array.from(document.querySelectorAll<HTMLElement>(selectorForLogin)).some(visible)) return 'login'
  const scope = platform === 'youtube' ? document.querySelector('ytcp-uploads-dialog')
    : platform === 'instagram' ? document.querySelector('[role=dialog]') : document
  if (!scope || (scope instanceof HTMLElement && !visible(scope))) return 'wait'
  const fieldsFor = (selector: string) => Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(visible)
  const titles = platform === 'youtube' ? '#title-textarea #textbox[contenteditable=true],#title-textarea input'
    : platform === 'wechat' ? '#title,#js_title,input[placeholder*="标题"]'
      : 'input[placeholder*="标题"],textarea[placeholder*="标题"],input[aria-label*="标题"]'
  const descriptions: Record<Platform, string> = {
    red: '.tiptap[contenteditable=true],.ql-editor[contenteditable=true],textarea[placeholder*="正文"],[contenteditable=true][data-placeholder*="正文"],.ProseMirror[contenteditable=true]',
    douyin: '.zone-container[contenteditable=true],.editor-kit-container [contenteditable=true],[contenteditable=true][data-placeholder*="描述"],textarea[placeholder*="描述"],[contenteditable=true]:has(>[data-line-wrapper=true])',
    x: '[data-testid="tweetTextarea_0"][contenteditable=true]',
    bilibili: '.ql-editor[contenteditable=true],.ProseMirror[contenteditable=true],textarea[placeholder*="简介"]',
    kuaishou: '[contenteditable=true][data-placeholder*="描述"],textarea[placeholder*="描述"],.editor [contenteditable=true]',
    channels: '.input-editor[contenteditable=true],[contenteditable=true][data-placeholder*="描述"],textarea[placeholder*="描述"]',
    wechat: '.ProseMirror[contenteditable=true],#js_editor [contenteditable=true]',
    instagram: '[contenteditable=true][aria-label*="caption" i],[contenteditable=true][aria-label*="说明"],textarea[aria-label*="caption" i]',
    tiktok: '.public-DraftEditor-content[contenteditable=true],[data-e2e="caption-container"] [contenteditable=true]',
    youtube: '#description-textarea #textbox[contenteditable=true]',
  }
  const headings = platform === 'x' ? [] : fieldsFor(titles)
  const editors = fieldsFor(descriptions[platform])
  if (headings.length > 1 || editors.length > 1) return 'unavailable'
  const headline = headings[0]
  const editor = editors[0]
  if (headline?.matches('[disabled],[readonly],[aria-disabled=true]') || editor?.matches('[disabled],[readonly],[aria-disabled=true]')) return 'unavailable'
  const caption = !headline && ['kuaishou','channels','instagram','tiktok'].includes(platform)
  const placeholder = (node: HTMLElement) => platform === 'douyin' && node.matches('.zone-container.editor-kit-container')
    && node.textContent === '\u200b' && node.querySelectorAll('*').length === 4
    && !node.querySelector('[contenteditable=false],[data-mention]')
    && node.querySelector(':scope > div.ace-line[data-node=true] > div[data-line-wrapper=true]'
      + ' > span[data-leaf=true] > span[data-string=true][data-enter=true]')?.textContent === '\u200b'
  const plain = (node: HTMLElement) => (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
    ? node.value : node.innerText).replace(/\r\n/g, '\n').trim()
  const empty = (node: HTMLElement) => placeholder(node) || (!plain(node)
    && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
    || (!node.textContent.trim() && !node.querySelector(':not(p,br,div,span),[contenteditable=false],[data-mention]'))))
  const same = (node: HTMLElement, text: string) => {
    const actual = plain(node)
    if (actual === text.trim()) return true
    if (node !== editor || !node.isContentEditable) return false
    if (platform === 'douyin' && node.matches('.zone-container.editor-kit-container')) {
      // Editor Kit appends one zero-width sentinel to every line, including blank ones.
      const lines = Array.from(node.querySelectorAll<HTMLElement>(':scope > .ace-line > [data-line-wrapper=true]'))
      if (!lines.length || lines.length !== node.children.length || lines.some(line =>
        line.querySelector('[data-leaf=true]:last-child > [data-enter=true]:last-child')?.textContent !== '\u200b')) return false
      return lines.map(line => line.innerText).join('\n') === actual
        && lines.map(line => line.innerText.replace(/\u200b$/, '')).join('\n') === text.trim()
    }
    if (platform !== 'red' || !node.matches('.tiptap,.ProseMirror')) return false
    // Tiptap represents blank lines as <p><br></p>. Chromium adds paragraph margins to innerText.
    const paragraphs = Array.from(node.querySelectorAll<HTMLElement>(':scope > p'))
    if (paragraphs.length && paragraphs.length === node.childNodes.length) {
      const lines = text.trim().split('\n')
      return paragraphs.length === lines.length && paragraphs.every((p, i) => {
        if (!visible(p)) return false
        if (lines[i] !== '') return p.innerText === lines[i]
        return p.childNodes.length === 1 && p.firstChild?.nodeName === 'BR'
      })
    }
    return actual === text.trim().replace(/\n/g, ' ') || actual === text.trim().replace(/\n/g, '\n\n')
  }
  const fields: [HTMLElement, string][] = []
  if (headline) fields.push([headline, title])
  if (editor) fields.push([editor, caption ? title + '\n\n' + body : body])
  if (fields.some(([node, value]) => (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)
    && node.maxLength >= 0 && value.length > node.maxLength)) return 'unavailable'
  if (fields.some(([node, text]) => !empty(node) && !same(node, text))) return 'occupied'
  const complete = editor && (platform === 'x' || headline || caption)
  const matched = complete && fields.every(([node, text]) => same(node, text))
  if (step === 'verify' && !matched) return 'wait'
  if (step === 'verify' && !kinds.length) return 'matched'
  const inputs = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type=file]')).filter(i => i.files?.length)
  const selector = platform === 'red' ? '.img-container .format-img img.preview' : platform === 'douyin' ? '[class^="img-"] > img' : ''
  const pictures = () => selector ? Array.from(scope.querySelectorAll<HTMLImageElement>(selector)) : []
  const thumbs = pictures()
  if ((step === 'check' || step === 'select') && thumbs.length) return 'occupied'
  if (!inputs.length && kinds.length && selector && kinds.every(kind => kind === 'png') && (step === 'write' || step === 'verify')) {
    if (thumbs.length > kinds.length) return 'unavailable'
    if (thumbs.length !== kinds.length || thumbs.some(img => !img.complete || !img.naturalWidth)) return 'wait'
    // These sites clear the file input after import. Report a visual match separately from a file hash.
    if (step === 'verify') {
      if (attachments.length !== thumbs.length) return 'unavailable'
      const sources = thumbs.map(img => img.currentSrc)
      const canvas = document.createElement('canvas')
      // Preserve fine strokes when comparing a full-resolution card to a resized preview.
      canvas.width = 108
      canvas.height = 144
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return 'unavailable'
      ctx.imageSmoothingQuality = 'high'
      const sample = (image: ImageBitmap | HTMLImageElement) => {
        ctx.clearRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(image,0,0,canvas.width,canvas.height)
        return ctx.getImageData(0,0,canvas.width,canvas.height).data
      }
      try {
        const originals: Uint8ClampedArray[] = []
        for (const item of attachments) {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(item.bytes), c => c.charCodeAt(0))], { type: item.mime }))
          try { originals.push(sample(bitmap)) } finally { bitmap.close() }
        }
        const current = pictures()
        if (current.length !== thumbs.length || !onRoute(platform, routes, location) || document.visibilityState !== 'visible'
          || fields.some(([node, text]) => !node.isConnected || !visible(node) || !same(node, text))) return 'unavailable'
        for (const [index, img] of current.entries()) {
          if (img !== thumbs[index] || img.currentSrc !== sources[index] || !img.complete) return 'unavailable'
          const actual = sample(img)
          const distances = originals.map(ref => ref.reduce((sum, v, i) => sum + Math.abs(v - (actual[i] ?? 0)), 0) / ref.length)
          const own = distances[index]
          if (own === undefined || own > 7 || distances.some((score, i) => i !== index && score <= own)) return 'unavailable'
        }
        return 'preview'
      } catch { return 'unavailable' }
    }
  }
  if (step === 'verify' || (step === 'write' && inputs.length && complete)) {
    const input = inputs[0]
    if (inputs.length !== 1 || !input?.files || input.files.length !== kinds.length || expected.length !== kinds.length) return 'unavailable'
    const selected = input.files
    for (let i = 0; i < kinds.length; i++) {
      const file = selected.item(i)
      if (!file || file.name !== 'MediaDesk-' + String(i + 1) + '.' + (kinds[i] ?? '') || file.size > 32 * 1024 * 1024) return 'unavailable'
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('') !== expected[i]) return 'unavailable'
    }
    if (!current() || !input.isConnected || input.files !== selected || !onRoute(platform, routes, location)
      || document.visibilityState !== 'visible') return 'unavailable'
    if (step === 'verify') return fields.every(([node, text]) => node.isConnected && same(node, text)) ? 'matched' : 'unavailable'
  }
  if (step === 'check' || step === 'select') {
    if (!kinds.length) return matched ? 'matched' : complete ? 'ready' : 'wait'
    if (inputs.length) return 'occupied'
    const choices = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type=file]'))
    // Never treat e.g. an article cover or watermark control as a body-media slot.
    const matches = choices.filter((input) => {
      if (platform === 'wechat' && !input.closest('#js_editor,.ProseMirror')) return false
      const accept = input.accept.toLowerCase()
      if (input.closest('[inert],[aria-disabled=true],.cover-upload,.avatar-upload')) return false
      return !input.disabled && (kinds.length === 1 || input.multiple)
        && kinds.every(ext => ext === 'png' ? /image\/(\*|png)|\.png/.test(accept) : /video\/(\*|mp4)|\.mp4/.test(accept))
    })
    const input = matches[0]
    if (matches.length !== 1 || !input) return 'wait'
    if (scope.querySelector('[data-testid="attachments"] img,.upload-list .upload-item,.upload-success,.video-preview video')) return 'occupied'
    if (step === 'check') return 'ready'
    if (attachments.length !== kinds.length) return 'unavailable'
    const transfer = new DataTransfer()
    for (const [i, item] of attachments.entries()) {
      const raw = atob(item.bytes)
      const buffer = new Uint8Array(raw.length)
      for (let j = 0; j < raw.length; j++) buffer[j] = raw.charCodeAt(j)
      transfer.items.add(new File([buffer], `MediaDesk-${i + 1}.${kinds[i] ?? 'bin'}`, { type: item.mime }))
    }
    if (!current()) return 'unavailable'
    input.files = transfer.files
    if (input.files.length !== kinds.length) return 'unavailable'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'selected'
  }
  if (!complete) return 'wait'
  if (matched) return 'matched'
  for (const [node, text] of fields) {
    if (!current()) return 'unavailable'
    if (same(node, text)) continue
    if (!node.isConnected || !empty(node)) return 'occupied'
    node.focus()
    const ready = () => current() && node.isConnected && document.activeElement === node && empty(node)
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
      if (placeholder(node) || (platform === 'red' && node.matches('.tiptap.ProseMirror'))) {
        const anchor = node.querySelector('[data-enter=true]')?.firstChild
        if (anchor) selection.collapse(anchor, 0)
        else selection.collapse(node.querySelector('p') ?? node, 0)
        const transfer = new DataTransfer()
        transfer.setData('text/plain', text)
        if (!node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true, composed: true }))) {
          // A trailing hashtag opens a suggestion list over the photo strip. Let the native
          // editor finish pasting, then leave the topic without choosing a suggestion.
          if ((platform === 'douyin' || platform === 'red') && /#[^#\s]+$/u.test(text.trimEnd())) {
            let touched = false
            const takeover = () => { touched = true }
            document.addEventListener('pointerdown', takeover, true)
            document.addEventListener('keydown', takeover, true)
            try {
              // Tiptap may restore the trailing caret when the topic search finishes.
              // Do not race it or move an author's own selection.
              await new Promise(resolve => setTimeout(resolve, platform === 'red' ? 900 : 100))
              const anchor = selection.anchorNode
              if (!touched && current() && node.isConnected && document.activeElement === node
                && selection.isCollapsed && anchor && node.contains(anchor) && same(node, text)) {
                const tail = document.createRange()
                tail.selectNodeContents(node)
                tail.setStart(anchor, selection.anchorOffset)
                const first = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()
                if (first && !tail.toString().replace(/\u200b/g, '').trim()) selection.collapse(first, 0)
              }
            } finally {
              document.removeEventListener('pointerdown', takeover, true)
              document.removeEventListener('keydown', takeover, true)
            }
          }
          continue
        }
        if (!ready()) return 'unavailable'
      }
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

/** @param draft - Saved content selected by the author. @param step - One bounded operation. @param attachments - Only selected copies.
 * @param expected - Byte digests in approved file order for final verification.
 * @param lease - Optional revocable deadline in the embedded isolated world.
 * @returns A closure-free isolated script with JSON arguments.
 */
export function fillScript(draft: Draft, step: Step, attachments: Attachment[] = [], expected: string[] = [], lease?: HandoffLease) {
  const site = sites[draft.platform]
  insist(site.routes.length, '此平台不支持页面填稿。')
  const args = [new URL(site.home).origin, site.routes, draft.platform, draft.platform === 'x' ? '' : draft.title,
    draft.body, draft.files.map(f => f.endsWith('.mp4') ? 'mp4' : 'png'), step, attachments, expected, lease]
  return '(' + editorStep.toString() + ')((' + editorRoute.toString() + '),...' + JSON.stringify(args) + ')'
}

/** Retry navigation is separate from permission to fill an editor. */
export function resumeFromHome(platform: Platform, url: string, state: { selected: boolean; filled: boolean }): boolean {
  if (state.selected || state.filled || !allowedPage(platform, url)) return false
  const page = new URL(url)
  if (page.search || page.hash) return false
  if (platform === 'douyin') return page.pathname === '/creator-micro/home'
  return platform === 'red' && ['/', '/new/home', '/home'].includes(page.pathname)
}
