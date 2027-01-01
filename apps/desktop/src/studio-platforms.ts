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
// Only the desktop may supply the SHA-256 of a previously verified site ID for the selected profile.
export type HandoffLease = {
  id: string
  deadline: number
  expectedAccountHash?: string
  /** Same-session creator dashboard evidence for forms without a visible account ID. */
  dashboardHash?: string
  /** Stop before touching the form while the desktop waits for editable fields. */
  inspectWrite?: boolean
  /** A later check of the same selected page can read evidence only. */
  readbackOnly?: true
}
export type Attachment = { mime: 'image/png' | 'video/mp4'; bytes: string }
export type Progress = 'account-changed' | 'account-pending' | 'topics-pending' | 'video-pending' | 'transcode-pending' | 'order-pending'
  | 'hidden' | 'login' | 'wait' | 'occupied' | 'ready' | 'selected' | 'written' | 'matched' | 'preview' | 'unavailable'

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

/** Login controls that block creator identification, continuation and editor operations. */
export const creatorLogin = 'input[type=password],.login-mask,.login-modal,[role=dialog][aria-label*="登录"],'
  + '[class*="douyin-login-container-"],.login-container,.login-box,iframe[src*="login" i],'
  + 'iframe[src*="passport" i],iframe[title*="登录"],iframe[class*="login" i]'

// Only tokenize the standalone hashtag line we just pasted. The site owns all topic IDs.
async function chooseRedTopics(node: HTMLElement, text: string, selection: Selection,
  valid: () => boolean, visible: (el: HTMLElement) => boolean, redTopicId: (el: HTMLElement) => string | undefined) {
  const line = text.trimEnd().split('\n').at(-1)
  if (!line || !/^#[\p{L}\p{N}_]+(?: #[\p{L}\p{N}_]+)*$/u.test(line)) return
  const tags = line.split(' ')
  if (new Set(tags).size !== tags.length || node.querySelector('.tiptap-topic')) return
  const atEnd = () => {
    if (!selection.isCollapsed || !selection.anchorNode || !node.contains(selection.anchorNode)) return false
    const tail = document.createRange()
    tail.selectNodeContents(node)
    tail.setStart(selection.anchorNode, selection.anchorOffset)
    return !tail.toString().trim()
  }
  if (!valid() || !atEnd()) return
  const stop = Date.now() + 5700
  // Work backwards so each remaining prefix is plain text even after the editor regenerates its DOM.
  for (let i = tags.length - 1; i >= 0; i--) {
    const tag = tags[i]
    const last = node.lastElementChild
    const prefix = last?.firstChild
    if (Date.now() >= stop || !tag || !valid() || last?.tagName !== 'P' || !(prefix instanceof Text)) return
    const remaining = tags.slice(0, i + 1).join(' ')
    if (prefix.data.trimEnd() !== remaining) return
    const range = new Range()
    range.setStart(prefix, remaining.length - tag.length)
    range.setEnd(prefix, remaining.length)
    selection.removeAllRanges()
    selection.addRange(range)
    if (!valid() || selection.toString() !== tag || !document.execCommand('insertText', false, tag)) return
    const end = Math.min(stop, Date.now() + 1500)
    let picked = false
    while (Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, 80))
      if (!valid() || !selection.isCollapsed) return
      const anchor = selection.anchorNode
      if (!anchor || !node.contains(anchor) || !node.lastElementChild?.contains(anchor)) return
      const suggestion = anchor.parentElement?.closest('span.suggestion')
      if (!suggestion || suggestion.textContent !== tag) continue
      const start = new Range()
      start.selectNodeContents(node.lastElementChild)
      start.setEnd(anchor, selection.anchorOffset)
      if (start.toString() !== remaining) return
      const names = Array.from(document.querySelectorAll<HTMLElement>('.items .item .name'))
        .filter(name => visible(name) && name.innerText.trim().replace(/^#/u, '') === tag.slice(1))
      if (!names.length) continue
      const choice = names[0]?.closest<HTMLElement>('.item')
      if (names.length !== 1 || !choice || !choice.matches('div.item,li.item')
        || !visible(choice) || choice.closest('form,button,a,[role=button],[contenteditable]')
        || choice.querySelectorAll('.name').length !== 1 || choice.closest('.items')?.parentElement?.closest('.item')
        || choice.querySelector('button,a,input,[role=button]') || !valid()) return
      choice.click()
      picked = true
      break
    }
    if (!picked) return
    await new Promise(resolve => setTimeout(resolve, 80))
    const chips = Array.from(node.querySelectorAll<HTMLElement>('a.tiptap-topic[data-topic]'))
    if (!valid() || chips.length !== tags.length - i || chips.some((chip, j) =>
      !redTopicId(chip) || chip.innerText.trim() !== tags[i + j])) return
  }
}

// This function runs in an isolated JS world. No closures, DOM snippets from the author,
// parent IPC, cookie access, synthetic button clicks, keyboard shortcuts or form submission.
async function editorStep(onRoute: typeof editorRoute, tokenize: typeof chooseRedTopics | null,
  origin: string, routes: string[], platform: Platform, title: string, body: string,
  kinds: string[], step: Step, attachments: Attachment[], expected: string[],
  lease: HandoffLease | undefined, versionKey: string, creatorLoginSelector: string): Promise<Progress> {
  // A digest can finish after the native pane is hidden and shown again.
  if (lease?.readbackOnly && step !== 'verify') return 'unavailable'
  const live = () => !lease || (Date.now() < lease.deadline && document.visibilityState === 'visible'
    && (globalThis as { revokedHandoff?: string }).revokedHandoff !== lease.id)
  if (lease && step === 'check' && document.visibilityState === 'hidden') return 'hidden'
  if (!live()) return 'unavailable'
  if (location.origin !== origin || window.top !== window) return 'unavailable'
  if (!onRoute(platform, routes, location)) return /^\/login\/?$/.test(location.pathname) ? 'login' : 'unavailable'
  const visible = (node: HTMLElement) => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible'
    && !node.closest('[hidden],[inert],[aria-hidden=true]')
  const login = 'input[type=password],.login-mask,.login-modal,[role=dialog][aria-label*="登录"]'
  const selectorForLogin = platform === 'douyin' || platform === 'red' ? creatorLoginSelector : login
  if (Array.from(document.querySelectorAll<HTMLElement>(selectorForLogin)).some(visible)) return 'login'
  const scope = platform === 'youtube' ? document.querySelector('ytcp-uploads-dialog')
    : platform === 'instagram' ? document.querySelector('[role=dialog]') : document
  if (!scope || (scope instanceof HTMLElement && !visible(scope))) return 'wait'
  const fieldsFor = (selector: string) => Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(visible)
  const paired = platform === 'red' || platform === 'douyin'
  const key = JSON.stringify([platform, versionKey, title, body])
  const existingDraft = () => Array.from(new URLSearchParams(location.search).keys())
    .some(name => /^(?:draft|edit|note|item|aweme|post)(?:[_-]?id)?$/iu.test(name))
  // Keep website identifiers inside this document. A local account alias cannot identify a signed-in creator.
  const world = globalThis as {
    preparation?: { key: string; leaseId: string; account: string; accountHash: string; selected: boolean }
    selectedMovie?: { key: string; digest: string; seconds: number; aspect: number; frames: Uint8ClampedArray[]; src?: string }
  }
  const account = () => {
    const ids = new Set<string>()
    for (const node of fieldsFor('header [data-account-id],header [data-creator-id],[role=banner] [data-account-id],'
      + '[role=banner] [data-creator-id],[data-current-account-id]')) {
      if (node.isContentEditable || node.closest('[contenteditable=true]')) continue
      for (const name of ['data-current-account-id', 'data-account-id', 'data-creator-id']) {
        const id = node.getAttribute(name)
        if (id === null) continue
        if (!/^[\w.-]{1,128}$/u.test(id)) return null
        ids.add(id)
      }
    }
    if (ids.size > 1) return null
    const visibleId = Array.from(ids)[0]
    if (visibleId) return visibleId
    // Keep a distinct marker so a newly appearing or disappearing form ID stops the lease.
    if (paired && lease?.dashboardHash && lease.dashboardHash === lease.expectedAccountHash) {
      return 'dashboard:' + lease.dashboardHash
    }
    return ''
  }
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
  const redTopicId = (chip: HTMLElement) => {
    if (!chip.matches('a.tiptap-topic[data-topic][contenteditable=false]') || !visible(chip)) return
    try {
      const raw = chip.getAttribute('data-topic')
      if (!raw || raw.length > 2048) return
      const { id, name } = JSON.parse(raw) as { id?: unknown; name?: unknown }
      if (typeof id !== 'string' || !/^[\w-]{1,128}$/u.test(id) || typeof name !== 'string'
        || !name || chip.innerText.trim() !== '#' + name) return
      if (chip.children.length > 1) return
      const suffix = chip.firstElementChild
      if (suffix && (!suffix.matches('span.content-hide') || suffix.textContent !== '[话题]#')) return
      return id
    } catch { return }
  }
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
        if (i === lines.length - 1 && p.querySelector('a.tiptap-topic[data-topic]')) {
          return p.innerText.replace(/\u00a0/g, ' ').trimEnd() === lines[i]
        }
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
  if (paired && step !== 'verify' && fields.some(([node]) => !empty(node))) return 'occupied'
  if (fields.some(([node, text]) => !empty(node) && !same(node, text))) return 'occupied'
  const onPage = () => live() && location.origin === origin && onRoute(platform, routes, location)
    && !existingDraft() && !fieldsFor(selectorForLogin).length
  // Inspect the empty upload slot before asking the author to link a dashboard account.
  const preflight = paired && step === 'check' && !lease?.expectedAccountHash
  if (paired && existingDraft()) return 'occupied'
  if (paired && !preflight) {
    const identity = account()
    const previous = world.preparation
    if (identity === null || (previous && previous.account !== identity)) return 'account-changed'
    if (!identity || !lease?.expectedAccountHash) return 'account-pending'
    if (previous && previous.key !== key) return 'unavailable'
    if (previous && previous.accountHash !== lease.expectedAccountHash) return 'account-changed'
    if (!previous && !identity.startsWith('dashboard:')) {
      // Site IDs are restricted to ASCII. Compare inside the isolated world without returning them.
      const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(identity, c => c.charCodeAt(0)))
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
      if (!onPage() || world.preparation) return 'unavailable'
      if (hash !== lease.expectedAccountHash || account() !== identity) return 'account-changed'
    }
    if (step === 'check' && !previous?.selected) {
      world.preparation = { key, leaseId: lease.id, account: identity, accountHash: lease.expectedAccountHash, selected: false }
    }
    const preparation = world.preparation
    if (!preparation || preparation.leaseId !== lease.id) return 'unavailable'
    if (preparation.selected !== (step === 'write' || step === 'verify')) return 'unavailable'
  }
  const current = () => {
    if (!paired) return live()
    const preparation = world.preparation
    return !!lease && onPage() && preparation?.key === key && preparation.leaseId === lease.id
      && preparation.accountHash === lease.expectedAccountHash && preparation.account === account()
  }
  const interrupted = (): Progress => {
    if (live() && paired && world.preparation?.account !== account()) return 'account-changed'
    return 'unavailable'
  }
  const complete = editor && (platform === 'x' || headline || caption)
  const matched = complete && fields.every(([node, text]) => same(node, text))
  const verified = (result: 'preview' | 'matched'): Progress => {
    if (!current()) return interrupted()
    if (fields.some(([node, text]) => !node.isConnected || !visible(node) || !same(node, text))) return 'unavailable'
    if (!paired) return result
    if (!editor) return 'unavailable'
    // The visible chip can stop at punctuation while the verified body still
    // includes the entire sentence. Keep URL fragments and ambiguous tokens exact.
    const topics = body.split(/\s+/u).flatMap((part) => {
      const url = /:\/\/|^www\./iu.test(part)
      return Array.from(part.matchAll(/#[^#]+/gu), (match) => {
        const raw = match[0]
        const word = !url && /^(#[\p{L}\p{N}_]+)(?=[，。！？；：、,!?;:）)】》」』”’])/u.exec(raw)
        const marker = !url && part[match.index + raw.length] === '#' && /^(#[\p{L}\p{N}_]+)\[话题\]$/u.exec(raw)
        return { raw, label: word && word[1] || marker && marker[1] || raw }
      })
    })
    const selector = '[data-topic-id],[data-hashtag-id],[data-challenge-id]'
    const chips = Array.from(editor.querySelectorAll<HTMLElement>(platform === 'red' ? selector + ',.tiptap-topic,[data-topic]' : selector))
    const labelById = new Map<string, string>()
    const idByLabel = new Map<string, string>()
    if (chips.length !== topics.length || chips.some((chip, index) => {
      const ids = [...new Set(
        ['data-topic-id', 'data-hashtag-id', 'data-challenge-id']
          .map(attr => chip.getAttribute(attr)?.trim())
          .filter(value => value !== undefined),
      )]
      if (platform === 'red' && chip.matches('.tiptap-topic,[data-topic]')) {
        const nativeId = redTopicId(chip)
        if (!nativeId || (ids.length && ids[0] !== nativeId)) return true
        if (!ids.length) ids.push(nativeId)
      }
      const id = ids.length === 1 ? ids[0] : undefined
      const text = chip.innerText.trim()
      const topic = topics[index]
      if (!visible(chip) || !id || !topic || (text !== topic.raw && text !== topic.label)) return true
      const mappedLabel = labelById.get(id)
      const mappedId = idByLabel.get(text)
      if ((mappedLabel !== undefined && mappedLabel !== text) || (mappedId !== undefined && mappedId !== id)) return true
      labelById.set(id, text)
      idByLabel.set(text, id)
      return false
    })) return 'topics-pending'
    return result
  }
  if (step === 'verify' && !matched) return 'wait'
  if (step === 'verify' && !kinds.length) return 'matched'
  const inputs = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type=file]')).filter(i => i.files?.length)
  const selector = platform === 'red' ? '.img-container .format-img img.preview' : platform === 'douyin' ? '[class^="img-"] > img' : ''
  const pictures = () => selector ? Array.from(scope.querySelectorAll<HTMLImageElement>(selector)) : []
  const thumbs = pictures()
  if ((step === 'check' || step === 'select') && thumbs.length) return 'occupied'
  if (paired && (step === 'check' || step === 'select') && fieldsFor('video').length) return 'occupied'
  const movie = platform === 'douyin' && kinds.length === 1 && kinds[0] === 'mp4'
  // Decode only local blobs in detached probes. Never seek the author's player or request a remote URL.
  const sampleMovie = async (url: string) => {
    const probe = document.createElement('video')
    const load = (time?: number) => new Promise<boolean>((resolve) => {
      const finish = (ok: boolean) => { clearTimeout(timer); resolve(ok) }
      const timer = setTimeout(() => finish(false), 4000)
      probe.onerror = () => finish(false)
      if (time === undefined) {
        probe.onloadedmetadata = () => finish(true)
        probe.preload = 'auto'
        probe.src = url
      } else {
        probe.onseeked = () => finish(true)
        probe.currentTime = time
      }
    })
    try {
      if (!await load()) return
      const seconds = probe.duration
      const aspect = probe.videoWidth / probe.videoHeight
      if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(aspect) || aspect <= 0) return
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 64
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.imageSmoothingQuality = 'high'
      const frames: Uint8ClampedArray[] = []
      for (const fraction of [0.15, 0.5, 0.85]) {
        if (!current() || !await load(seconds * fraction) || probe.readyState < 2 || !current()) return
        ctx.drawImage(probe, 0, 0, canvas.width, canvas.height)
        frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data)
      }
      return { seconds, aspect, frames }
    } catch (_unreadableFrame) {
      // A revoked blob or unreadable canvas leaves identity unresolved.
      return
    } finally {
      probe.removeAttribute('src')
      probe.load()
    }
  }
  if (inputs.length && (step === 'verify' || (step === 'write' && complete))) {
    const input = inputs[0]
    if (inputs.length !== 1 || !input?.files || input.files.length !== kinds.length || expected.length !== kinds.length) return 'unavailable'
    const selected = input.files
    for (let i = 0; i < kinds.length; i++) {
      const file = selected.item(i)
      if (!file || file.name !== 'MediaDesk-' + String(i + 1) + '.' + (kinds[i] ?? '') || file.size > 32 * 1024 * 1024) return 'unavailable'
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('') !== expected[i]) return 'unavailable'
    }
    if (!current()) return interrupted()
    if (!input.isConnected || input.files !== selected || !onRoute(platform, routes, location)
      || document.visibilityState !== 'visible') return 'unavailable'
  }
  const labels = (selector: string) => fieldsFor(selector)
    .filter(node => !node.isContentEditable && !node.closest('[contenteditable=true]') && !node.contains(editor ?? null))
  const status = () => labels('[role=status],[role=alert],[aria-live],[class*="upload-status"],[class*="video-status"],[class*="check-result"]')
    .map(node => node.innerText.trim()).join('\n')
  const transcodes = () => labels('[role=status],[class*="transcode-status"],[class*="video-status"],[class*="upload-status"]')
    .filter(node => !node.closest('[class*="detectItemTitle-"],[class*="check-result"]')
      && /^(?:视频)?转码(?:已完成|完成|成功)$/u.test(node.innerText.trim()))
  if (movie) {
    const previews = Array.from(scope.querySelectorAll<HTMLVideoElement>('video')).filter(visible)
    if (step === 'check' || step === 'select') {
      if (transcodes().length || world.selectedMovie
        || location.pathname.replace(/\/$/, '') !== '/creator-micro/content/upload') return 'occupied'
    } else {
      const selected = world.selectedMovie
      if (!selected || selected.key !== key || expected.length !== 1 || selected.digest !== expected[0]
        || thumbs.length || previews.length > 1 || !current()) return 'unavailable'
      const page = status()
      if (/上传失败|处理失败|转码失败|重新上传失败/.test(page)) return 'unavailable'
      const video = previews[0]
      if (video?.error || (selected.src && video?.currentSrc !== selected.src)) return 'unavailable'
      if (location.pathname.replace(/\/$/, '') !== '/creator-micro/content/post/video'
        || /上传中|处理中|转码中|正在上传|正在处理|正在转码|检测中|未处理完成|未转码完成/.test(page)
        || !video?.currentSrc || video.readyState < 2 || !Number.isFinite(video.duration) || !(video.duration > 0)
        || !(video.videoWidth > 0 && video.videoHeight > 0)) return 'wait'
      if (Math.abs(video.duration - selected.seconds) > 0.25
        || Math.abs(video.videoWidth / video.videoHeight / selected.aspect - 1) > 0.02) return 'unavailable'
      const src = video.currentSrc
      if (!src.startsWith('blob:' + origin + '/')) return 'video-pending'
      const preview = await sampleMovie(src)
      if (!current()) return interrupted()
      if (!preview || Math.abs(preview.seconds - selected.seconds) > 0.25
        || Math.abs(preview.aspect / selected.aspect - 1) > 0.02
        || preview.frames.some((pixels, index) => {
          const original = selected.frames[index]
          if (!original || original.length !== pixels.length) return true
          const difference = pixels.reduce((sum, v, i) => sum + Math.abs(v - (original[i] ?? 0)), 0)
          return difference / pixels.length > 5
        })) return 'video-pending'
      if (!video.isConnected || !visible(video) || video.currentSrc !== src || video.error
        || fieldsFor('video').length !== 1 || pictures().length || video.readyState < 2
        || location.pathname.replace(/\/$/, '') !== '/creator-micro/content/post/video') return 'unavailable'
      if (status() !== page) return 'wait'
      selected.src = src
      if (step === 'verify') {
        const publish = fieldsFor('button,[role=button]').filter(node => node.innerText.trim() === '发布')
        const button = publish[0]
        const results = labels('[class*="detectItemTitle-"]')
        if (/未检测通过|未通过|不通过|未完成|检测失败|不合格|异常原因|存在问题/.test(page)) return 'unavailable'
        if (labels('[class*="progressingContent-"]').length
          || (results.length > 0 && (results.length !== 1 || results[0]?.innerText.trim() !== '作品未见异常'))
          || publish.length !== 1 || !button || button.matches(':disabled,[aria-disabled=true],[disabled]')
          || ('disabled' in button && button.disabled)) return 'wait'
        if (transcodes().length !== 1) return 'transcode-pending'
        if (!inputs.length) return verified('preview')
      }
    }
  }
  if ((!inputs.length || thumbs.length) && kinds.length && selector && kinds.every(kind => kind === 'png') && (step === 'write' || step === 'verify')) {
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
        const images = pictures()
        if (!current()) return interrupted()
        if (images.length !== thumbs.length || document.visibilityState !== 'visible') return 'unavailable'
        for (const [index, img] of images.entries()) {
          if (img !== thumbs[index] || img.currentSrc !== sources[index] || !img.complete) return 'unavailable'
          if (!visible(img) || !img.currentSrc) return 'order-pending'
          const actual = sample(img)
          const distances = originals.map(ref => ref.reduce((sum, v, i) => sum + Math.abs(v - (actual[i] ?? 0)), 0) / ref.length)
          const own = distances[index]
          if (own === undefined || own > 7 || distances.some((score, i) => i !== index && score <= own)) return 'unavailable'
        }
        return verified('preview')
      } catch { return 'unavailable' }
    }
  }
  if (step === 'verify') {
    if (!inputs.length) return 'unavailable'
    if (platform === 'red' && kinds.every(kind => kind === 'png')) return 'order-pending'
    return verified('matched')
  }
  if (step === 'check' || step === 'select') {
    if (!kinds.length && preflight) return 'account-pending'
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
    if (preflight) return 'account-pending'
    if (step === 'check') return 'ready'
    if (attachments.length !== kinds.length) return 'unavailable'
    const transfer = new DataTransfer()
    for (const [i, item] of attachments.entries()) {
      const raw = atob(item.bytes)
      const buffer = new Uint8Array(raw.length)
      for (let j = 0; j < raw.length; j++) buffer[j] = raw.charCodeAt(j)
      transfer.items.add(new File([buffer], `MediaDesk-${i + 1}.${kinds[i] ?? 'bin'}`, { type: item.mime }))
    }
    if (movie) {
      const file = transfer.files[0]
      if (!file || file.type !== 'video/mp4' || !file.size || file.size > 32 * 1024 * 1024) return 'unavailable'
      const url = URL.createObjectURL(file)
      const sample = await sampleMovie(url).finally(() => URL.revokeObjectURL(url))
      if (!current()) return interrupted()
      if (!sample) return 'video-pending'
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      if (!current()) return interrupted()
      if (!input.isConnected || input.files?.length || world.selectedMovie
        || location.pathname.replace(/\/$/, '') !== '/creator-micro/content/upload') return 'unavailable'
      if (pictures().length || fieldsFor('video').length || transcodes().length
        || fieldsFor(titles).some(node => !empty(node))
        || fieldsFor(descriptions[platform]).some(node => !empty(node))) return 'occupied'
      world.selectedMovie = { key, ...sample,
        digest: Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('') }
    }
    if (!current()) return interrupted()
    if (paired && world.preparation) world.preparation.selected = true
    input.files = transfer.files
    if (input.files.length !== kinds.length) return 'unavailable'
    if (!current()) return interrupted()
    input.dispatchEvent(new Event('input', { bubbles: true }))
    if (!current()) return interrupted()
    input.dispatchEvent(new Event('change', { bubbles: true }))
    if (!current()) return interrupted()
    return 'selected'
  }
  if (!complete) return 'wait'
  if (paired && fields.some(([node]) => !node.isConnected || !empty(node))) return 'occupied'
  if (lease?.inspectWrite) return 'ready'
  if (matched) return 'matched'
  for (const [node, text] of fields) {
    if (!current()) return interrupted()
    if (same(node, text)) continue
    if (!node.isConnected || !empty(node)) return 'occupied'
    node.focus()
    const ready = () => current() && node.isConnected && document.activeElement === node && empty(node)
      && !node.matches('[disabled],[readonly],[aria-disabled=true]')
    if (!current()) return interrupted()
    if (!ready()) return 'occupied'
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      const prototype = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(node, text)
      if (!current()) return interrupted()
      node.dispatchEvent(new Event('input', { bubbles: true }))
      if (!current()) return interrupted()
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
        if (!current()) return interrupted()
        const transfer = new DataTransfer()
        transfer.setData('text/plain', text)
        if (!node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true, composed: true }))) {
          // A trailing hashtag opens a suggestion list over the photo strip. Let the native
          // editor finish pasting before handling exact native matches.
          if ((platform === 'douyin' || platform === 'red') && /#[^#\s]+$/u.test(text.trimEnd())) {
            let touched = false
            const takeover = () => { touched = true }
            document.addEventListener('pointerdown', takeover, true)
            document.addEventListener('keydown', takeover, true)
            try {
              // Tiptap may restore the trailing caret when the topic search finishes.
              // Do not race it or move an author's own selection.
              await new Promise(resolve => setTimeout(resolve, platform === 'red' ? 900 : 100))
              if (platform === 'red' && tokenize && node.matches('.tiptap.ProseMirror')) {
                const valid = () => !touched && current() && document.activeElement === node
                  && fields.every(([field, value]) => field.isConnected && visible(field) && same(field, value))
                await tokenize(node, text, selection, valid, visible, redTopicId)
              }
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
      if (!current()) return interrupted()
      if (!node.dispatchEvent(new InputEvent('beforeinput', { ...options, cancelable: true }))) return 'unavailable'
      if (!ready()) return 'unavailable'
      node.innerText = text
      selection.selectAllChildren(node)
      selection.collapseToEnd()
      if (!current()) return interrupted()
      node.dispatchEvent(new InputEvent('input', options))
    }
  }
  if (!current()) return interrupted()
  return 'written'
}

/** @param draft - Saved content selected by the author. @param step - One bounded operation. @param attachments - Only selected copies.
 * @param expected - Byte digests in approved file order for final verification.
 * @param lease - Revocable deadline. Paired sites require a trusted account digest before any input.
 * @returns A closure-free isolated script with JSON arguments.
 */
export function fillScript(draft: Draft, step: Step, attachments: Attachment[] = [], expected: string[] = [], lease?: HandoffLease) {
  const site = sites[draft.platform]
  insist(site.routes.length, '此平台不支持页面填稿。')
  const args = [new URL(site.home).origin, site.routes, draft.platform, draft.platform === 'x' ? '' : draft.title,
    draft.body, draft.files.map(f => f.endsWith('.mp4') ? 'mp4' : 'png'), step, attachments, expected, lease,
    JSON.stringify([draft.workId, draft.version, draft.files]), creatorLogin]
  // Only an account-bound first write to Xiaohongshu needs the native suggestion handler.
  const tokenize = draft.platform === 'red' && step === 'write' && lease?.expectedAccountHash && !lease.inspectWrite && !lease.readbackOnly
    ? chooseRedTopics.toString() : 'null'
  return '(' + editorStep.toString() + ')((' + editorRoute.toString() + '),(' + tokenize + '),...' + JSON.stringify(args) + ')'
}

/** Retry navigation is separate from permission to fill an editor. */
export function resumeFromHome(platform: Platform, url: string, state: { selected: boolean; filled: boolean }): boolean {
  if (state.selected || state.filled || !allowedPage(platform, url)) return false
  const page = new URL(url)
  if (page.search || page.hash) return false
  if (platform === 'douyin') return page.pathname === '/creator-micro/home'
  return platform === 'red' && ['/', '/new/home', '/home'].includes(page.pathname)
}
