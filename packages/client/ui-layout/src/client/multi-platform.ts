/** Pure multi-platform fact master, native edition derivation, account isolation, local preparation and variant rows. */

/** Supported delivery platforms, in display order. */
export const MULTI_PLATFORMS = ['小红书', '抖音', '公众号', '视频号', '哔哩哔哩', 'X 英文', '广播'] as const

/** One supported delivery platform. */
export type MultiPlatform = typeof MULTI_PLATFORMS[number]

/** Supported output aspect ratios. */
export type MultiAspect = '16:9' | '9:16'

/** One declarative support-matrix row with honest per-capability tiers. */
export type PlatformSupportRow = {
  readonly platform: MultiPlatform
  readonly localGenerated: boolean
  readonly fillableDraft: boolean
  readonly platformReceived: false
  readonly unverifiedGaps: readonly string[]
}

/** Read-only seven-platform support matrix; `platformReceived` is always false. */
export const PLATFORM_SUPPORT_MATRIX: readonly PlatformSupportRow[] = Object.freeze([
  Object.freeze({
    platform: '小红书', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['真实账号登录与上传未验证', '平台回执未验证']),
  }),
  Object.freeze({
    platform: '抖音', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['真实账号登录与上传未验证', '粗剪视频填稿真实回执未验证']),
  }),
  Object.freeze({
    platform: '公众号', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['富文本排版样式未验证', '真实账号未验证']),
  }),
  Object.freeze({
    platform: '视频号', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['视频规格与真实上传未验证', '真实账号未验证']),
  }),
  Object.freeze({
    platform: '哔哩哔哩', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['章节与封面真实上传未验证', '真实账号未验证']),
  }),
  Object.freeze({
    platform: 'X 英文', localGenerated: true, fillableDraft: true, platformReceived: false,
    unverifiedGaps: Object.freeze(['仅本地 280 码点校验', '真实账号未验证']),
  }),
  Object.freeze({
    platform: '广播', localGenerated: true, fillableDraft: false, platformReceived: false,
    unverifiedGaps: Object.freeze(['台方播出标准未认证', '仅本机成品与串词']),
  }),
])

/** One verbatim fact with source timecode, speaker and license. */
export type MasterFact = {
  cueId: string
  source: string
  start: number
  end: number
  speaker: string
  text: string
  license: string
}

/** One author viewpoint held in the fact master. */
export type MasterViewpoint = { id: string; text: string }

/** One media item listed in the master manifest. */
export type MasterMediaItem = { name: string; kind: 'video' | 'audio' | 'photo'; license: string }

/** Immutable versioned fact master shared by every derived platform edition. */
export type FactMaster = {
  version: number
  hash: string
  title: string
  facts: MasterFact[]
  viewpoints: MasterViewpoint[]
  mediaManifest: MasterMediaItem[]
}

/** Cue input used to freeze the fact master from the activity selection. */
export type FactMasterCueInput = {
  id: string
  source?: string | undefined
  start: number
  end: number
  speaker?: string | undefined
  text: string
  license?: string | undefined
}

/** Source input used to freeze the fact master. */
export type FactMasterSourceInput = {
  name: string
  license?: string | undefined
  kind?: 'video' | 'audio' | 'photo' | undefined
  cues: FactMasterCueInput[]
}

/** Input accepted by `buildFactMaster`. */
export type BuildFactMasterInput = {
  title: string
  sources: FactMasterSourceInput[]
  cuts: string[]
  viewpoints?: readonly (string | MasterViewpoint)[] | undefined
}

/** Account status; expired accounts pause only their own platform editions. */
export type AccountStatus = 'active' | 'expired'

/** One local platform account profile, never a login credential. */
export type MultiAccount = {
  platform: MultiPlatform
  accountId: string
  accountName: string
  status: AccountStatus
}

/** Edition preparation lifecycle status; every local preparation stops before upload. */
export type EditionStatus = 'draft' | 'stale' | 'failed' | 'prepared_local' | 'paused_expired'

/** Why a prepared edition became stale. */
export type StaleReason = 'master_updated' | 'edition_modified'

/** Snapshot recorded by the last local preparation. */
export type EditionPreparation = {
  masterHash: string
  masterVersion: number
  editionVersion: number
  accountId: string
}

/** One independently editable platform edition bound to its master version and local account. */
export type PlatformEdition = {
  id: string
  masterVersion: number
  masterHash: string
  platform: MultiPlatform
  accountId: string
  accountName: string
  aspect: MultiAspect
  title: string
  body: string
  tags: string
  mediaOrder: string[]
  editionVersion: number
  status: EditionStatus
  platformReceived: false
  staleReason?: StaleReason
  preparation?: EditionPreparation
}

/** Complete multi-platform workspace state. */
export type MultiPlatformState = {
  master: FactMaster | null
  accounts: MultiAccount[]
  editions: PlatformEdition[]
}

/** Input accepted by `derivePlatformEdition` for the local account binding. */
export type EditionAccountInput = { accountId: string; accountName: string }

/** Patch accepted by `editEdition`. */
export type EditionPatch = {
  title?: string
  body?: string
  tags?: string
  mediaOrder?: string[]
}

/** Patch accepted by `updateMasterFacts`. */
export type MasterPatch = {
  title?: string
  viewpoints?: readonly (string | MasterViewpoint)[]
  facts?: MasterFact[]
}

/** Verified account identity passed to `retryAffectedEditions`. */
export type VerifiedAccount = { platform: MultiPlatform; accountId: string }

/** One parameterized variant row parsed from `rows.json`. */
export type VariantRow = {
  rowId: string
  platform: MultiPlatform
  accountId: string
  aspect: MultiAspect
  variables: { title: string; badge: string; hook: string; cta: string }
  burnOverlay?: boolean
}

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

function utf8Bytes(text: string): number[] {
  const out: number[] = []
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
        i++
      }
    }
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return out
}

/** Browser-safe deterministic SHA-256 hex digest without Node crypto. */
function sha256Hex(text: string): string {
  const bytes = utf8Bytes(text)
  const bitLength = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  const high = Math.floor(bitLength / 0x100000000)
  const low = bitLength >>> 0
  bytes.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff)
  bytes.push((low >>> 24) & 0xff, (low >>> 16) & 0xff, (low >>> 8) & 0xff, low & 0xff)
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const words: number[] = new Array<number>(64).fill(0)
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4
      words[i] = ((bytes[j] ?? 0) << 24) | ((bytes[j + 1] ?? 0) << 16) | ((bytes[j + 2] ?? 0) << 8) | (bytes[j + 3] ?? 0)
    }
    for (let i = 16; i < 64; i++) {
      const w15 = words[i - 15] ?? 0
      const w2 = words[i - 2] ?? 0
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)
      words[i] = (((words[i - 16] ?? 0) + s0 + (words[i - 7] ?? 0) + s1) | 0)
    }
    let a = state[0] ?? 0
    let b = state[1] ?? 0
    let c = state[2] ?? 0
    let d = state[3] ?? 0
    let e = state[4] ?? 0
    let f = state[5] ?? 0
    let g = state[6] ?? 0
    let h = state[7] ?? 0
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (((h + s1 + ch + (SHA_K[i] ?? 0) + (words[i] ?? 0)) | 0))
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (s0 + maj) | 0
      h = g
      g = f
      f = e
      e = (d + temp1) | 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) | 0
    }
    state[0] = ((state[0] ?? 0) + a) >>> 0
    state[1] = ((state[1] ?? 0) + b) >>> 0
    state[2] = ((state[2] ?? 0) + c) >>> 0
    state[3] = ((state[3] ?? 0) + d) >>> 0
    state[4] = ((state[4] ?? 0) + e) >>> 0
    state[5] = ((state[5] ?? 0) + f) >>> 0
    state[6] = ((state[6] ?? 0) + g) >>> 0
    state[7] = ((state[7] ?? 0) + h) >>> 0
  }
  return state.map(value => value.toString(16).padStart(8, '0')).join('')
}

function masterPayload(master: Omit<FactMaster, 'hash'>): string {
  return JSON.stringify({
    version: master.version,
    title: master.title,
    facts: master.facts,
    viewpoints: master.viewpoints,
    mediaManifest: master.mediaManifest,
  })
}

function hashMaster(master: Omit<FactMaster, 'hash'>): string {
  return sha256Hex(masterPayload(master))
}

export function codePointLength(value: string): number {
  return Array.from(value).length
}

function truncateCodePoints(value: string, max: number): string {
  const points = Array.from(value)
  if (points.length <= max) return value
  if (max <= 0) return ''
  return points.slice(0, max).join('')
}

function formatStamp(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const pad = (value: number) => String(value).padStart(2, '0')
  return (total >= 3600 ? pad(Math.floor(total / 3600)) + ':' : '') + pad(Math.floor(total / 60) % 60) + ':' + pad(total % 60)
}

function quoteOf(fact: MasterFact): string {
  return fact.speaker.trim() ? fact.speaker.trim() + '：' + fact.text : fact.text
}

function normalizeViewpoints(input: readonly (string | MasterViewpoint)[] | undefined): MasterViewpoint[] {
  const list = input ?? []
  const result: MasterViewpoint[] = []
  for (const item of list) {
    const text = (typeof item === 'string' ? item : item.text).trim()
    if (!text) continue
    result.push({ id: 'vp-' + String(result.length + 1), text })
  }
  return result
}

/**
 * Freezes an immutable versioned fact master from the ordered activity cuts.
 * @param input - Title, sources with cues, ordered cut ids and optional viewpoints.
 * @returns Version 1 master with deterministic SHA-256 hex hash and media manifest.
 */
export function buildFactMaster(input: BuildFactMasterInput): FactMaster {
  const title = input.title.trim() || '活动现场'
  const index = new Map<string, { fact: MasterFact }>()
  const sources = new Map<string, FactMasterSourceInput>()
  for (const source of input.sources) {
    sources.set(source.name, source)
    const license = source.license?.trim() || '未标注'
    for (const cue of source.cues) {
      const id = cue.id
      if (index.has(id)) continue
      index.set(id, {
        fact: {
          cueId: id,
          source: cue.source ?? source.name,
          start: cue.start,
          end: cue.end,
          speaker: (cue.speaker ?? '').trim(),
          text: cue.text,
          license: cue.license?.trim() || license,
        },
      })
    }
  }
  const orderedIds = input.cuts.length ? input.cuts : input.sources.flatMap(source => source.cues.map(cue => cue.id))
  const seen = new Set<string>()
  const facts: MasterFact[] = []
  for (const id of orderedIds) {
    if (seen.has(id)) continue
    const entry = index.get(id)
    if (!entry) continue
    seen.add(id)
    facts.push({ ...entry.fact })
  }
  const mediaManifest: MasterMediaItem[] = input.sources.map(source => ({
    name: source.name,
    kind: source.kind ?? (/\.(png|jpe?g|webp|heic|heif|avif|gif)$/i.test(source.name) ? 'photo' : /\.(wav|mp3|m4a|aac|flac)$/i.test(source.name) ? 'audio' : 'video'),
    license: source.license?.trim() || '未标注',
  }))
  const base: Omit<FactMaster, 'hash'> = {
    version: 1,
    title,
    facts,
    viewpoints: normalizeViewpoints(input.viewpoints),
    mediaManifest,
  }
  return { ...base, hash: hashMaster(base) }
}

function xEditionLength(edition: Pick<PlatformEdition, 'title' | 'body' | 'tags'>): number {
  return codePointLength([edition.title, edition.body, edition.tags].filter(Boolean).join('\n'))
}

/**
 * Advances the fact master version and hash without overwriting hand-edited edition bodies.
 * Preparations bound to the previous master hash become stale with `master_updated`.
 * @param state - Current workspace state.
 * @param patch - Optional title, facts or viewpoints to update.
 * @returns Next state with the new master and only affected prepared editions marked stale.
 */
export function updateMasterFacts(state: MultiPlatformState, patch: MasterPatch): MultiPlatformState {
  const master = state.master
  if (!master) throw Error('请先冻结事实母版。')
  const base: Omit<FactMaster, 'hash'> = {
    version: master.version + 1,
    title: patch.title !== undefined ? (patch.title.trim() || master.title) : master.title,
    facts: patch.facts ? patch.facts.map(fact => ({ ...fact })) : master.facts.map(fact => ({ ...fact })),
    viewpoints: patch.viewpoints !== undefined ? normalizeViewpoints(patch.viewpoints) : master.viewpoints.map(item => ({ ...item })),
    mediaManifest: master.mediaManifest.map(item => ({ ...item })),
  }
  const nextMaster: FactMaster = { ...base, hash: hashMaster(base) }
  const editions = state.editions.map((edition) => {
    if (edition.status === 'paused_expired') return edition
    if (!edition.preparation || edition.preparation.masterHash === nextMaster.hash) return edition
    return { ...edition, status: 'stale' as const, staleReason: 'master_updated' as const }
  })
  return { ...state, master: nextMaster, editions }
}

function editionId(masterHash: string, platform: MultiPlatform, accountId: string, aspect: MultiAspect): string {
  return 'ed-' + sha256Hex([masterHash, platform, accountId, aspect].join('|')).slice(0, 12)
}

function deriveNativeCopy(
  master: FactMaster,
  platform: MultiPlatform,
): { title: string; body: string; tags: string } {
  const title = master.title.trim() || '活动现场'
  const facts = master.facts
  const viewpoints = master.viewpoints
  const first = facts[0]
  switch (platform) {
    case '小红书': {
      const lines = facts.map((fact, index) =>
        `${String(index + 1).padStart(2, '0')} ｜ ${formatStamp(fact.start)} ｜ ${quoteOf(fact)}`)
      const view = viewpoints.length ? '\n\n作者观点：\n' + viewpoints.map(item => '- ' + item.text).join('\n') : ''
      return {
        title: title + ' · 现场笔记',
        body: `${title}\n\n今天这场活动的关键原话：\n\n${lines.join('\n')}${view}\n\n收藏这份现场笔记，按时间码回看原话。`,
        tags: '#活动现场 #原话记录 #笔记',
      }
    }
    case '抖音': {
      const hook = first ? first.text : title
      const lines = facts.map(fact => `▸ ${quoteOf(fact)}`)
      return {
        title: title + '｜现场速看',
        body: `开场就来一句：${hook}\n\n${lines.join('\n')}\n\n${title}，你怎么看？评论区聊聊。`,
        tags: '#现场直击 #金句 #活动现场',
      }
    }
    case '公众号': {
      const quotes = facts.map((fact) => {
        const heading = fact.speaker.trim() ? fact.speaker.trim() : '现场'
        return `> ${heading}：${fact.text}\n（${formatStamp(fact.start)}–${formatStamp(fact.end)} · 来源 ${fact.source} · 许可 ${fact.license}）`
      })
      const view = viewpoints.map(item => '- ' + item.text).join('\n') || '（暂无观点）'
      const sources = new Map<string, string>()
      for (const fact of facts) sources.set(fact.source, fact.license)
      for (const item of master.mediaManifest) if (!sources.has(item.name)) sources.set(item.name, item.license)
      const licenseRows = [...sources].map(([name, license]) => `${name} · ${license}`).join('\n')
      return {
        title,
        body: `# ${title}\n\n## 现场原话\n\n${quotes.join('\n\n')}\n\n## 作者观点\n${view}\n\n## 来源与许可\n${licenseRows || '未标注'}`,
        tags: '#现场记录 #原话 #长文',
      }
    }
    case '视频号': {
      const lines = facts.map(fact => `“${fact.text}”${fact.speaker.trim() ? '——' + fact.speaker.trim() : ''}`)
      return {
        title: title + '｜现场对谈',
        body: `今天想和你聊聊「${title}」。\n\n现场听到这几句，很有感触：\n${lines.join('\n')}\n\n你怎么看？欢迎在评论区说说。`,
        tags: '#视频号 #现场 #对话',
      }
    }
    case '哔哩哔哩': {
      const chapters = facts.map((fact) => {
        const clean = fact.text.replace(/\s+/g, ' ').trim()
        const chapter = truncateCodePoints(clean, 14) || '现场'
        return `${formatStamp(fact.start)} ${chapter}`
      })
      const summary = `${title}，收录 ${facts.length} 段现场原话` +
        (viewpoints.length ? '，并附作者观点。' : '。')
      return {
        title: title + '｜完整时间码',
        body: `${summary}\n\n## 时间码章节\n${chapters.join('\n')}`,
        tags: '#B站 #活动现场 #时间码',
      }
    }
    case 'X 英文': {
      const shortTitle = truncateCodePoints(title + ' | live notes', 60)
      const quote = first ? truncateCodePoints(quoteOf(first), 120) : title
      let body = quote + (facts.length > 1 ? ` (+${facts.length - 1} more notes)` : '') +
        (viewpoints[0] ? ` — ${truncateCodePoints(viewpoints[0].text, 60)}` : '')
      let xTitle = shortTitle
      const tags = '#LiveNotes #OnSite'
      let total = codePointLength(xTitle) + 1 + codePointLength(body) + 1 + codePointLength(tags)
      if (total > 280) {
        body = truncateCodePoints(body, Math.max(0, codePointLength(body) - (total - 280)))
        total = codePointLength(xTitle) + 1 + codePointLength(body) + 1 + codePointLength(tags)
      }
      if (total > 280) {
        xTitle = truncateCodePoints(xTitle, Math.max(0, codePointLength(xTitle) - (total - 280)))
      }
      return { title: xTitle, body, tags }
    }
    case '广播': {
      const script = facts.map(fact => `[${formatStamp(fact.start)}–${formatStamp(fact.end)}] ${quoteOf(fact)}`)
      const view = viewpoints.length ? '\n\n作者观点：' + viewpoints.map(item => item.text).join('；') : ''
      const table = new Map<string, string>()
      for (const fact of facts) {
        const speaker = fact.speaker.trim() || '未标注说话人'
        table.set(`${speaker}｜${fact.source}｜${fact.license}`, `${speaker} ｜ 来源 ${fact.source} ｜ 许可 ${fact.license}`)
      }
      for (const item of master.mediaManifest) {
        const key = `素材｜${item.name}｜${item.license}`
        if (!table.has(key)) table.set(key, `素材 ${item.name} ｜ 许可 ${item.license}`)
      }
      return {
        title: title + '（广播完整串词）',
        body: `【广播完整串词】\n开场：欢迎收听「${title}」。\n\n${script.join('\n')}${view}\n\n【说话人与来源许可表】\n${[...table.values()].join('\n') || '未标注'}`,
        tags: '广播串词 · 本机成品',
      }
    }
  }
}

/**
 * Derives one deep-cloned native platform edition from the master for a specific account and aspect.
 * @param master - Frozen fact master.
 * @param platform - Target platform.
 * @param account - Local account binding with identifier and display name.
 * @param aspect - Output aspect ratio.
 * @returns A fresh draft edition bound to the master version and hash.
 */
export function derivePlatformEdition(
  master: FactMaster,
  platform: MultiPlatform,
  account: EditionAccountInput,
  aspect: MultiAspect,
): PlatformEdition {
  if (!MULTI_PLATFORMS.includes(platform)) throw Error('不支持的平台。')
  const aspectName: string = aspect
  if (aspectName !== '16:9' && aspectName !== '9:16') throw Error('画幅仅支持 16:9 或 9:16。')
  const copy = deriveNativeCopy(master, platform)
  return {
    id: editionId(master.hash, platform, account.accountId, aspect),
    masterVersion: master.version,
    masterHash: master.hash,
    platform,
    accountId: account.accountId,
    accountName: account.accountName,
    aspect,
    title: copy.title,
    body: copy.body,
    tags: copy.tags,
    mediaOrder: master.mediaManifest.map(item => item.name),
    editionVersion: 1,
    status: 'draft',
    platformReceived: false,
  }
}

/**
 * Edits only the target edition, bumping its version and marking only its prior preparation stale.
 * The fact master and sibling editions keep their content, order and status.
 * @param state - Current workspace state.
 * @param editionId - Target edition identifier.
 * @param patch - Title, body, tags or media order changes.
 * @returns Next state with a deep-cloned target edition.
 */
export function editEdition(state: MultiPlatformState, editionId: string, patch: EditionPatch): MultiPlatformState {
  const target = state.editions.find(edition => edition.id === editionId)
  if (!target) throw Error('未找到派生稿。')
  const next: PlatformEdition = {
    ...target,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.body !== undefined ? { body: patch.body } : {}),
    ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
    ...(patch.mediaOrder !== undefined ? { mediaOrder: [...patch.mediaOrder] } : {}),
    editionVersion: target.editionVersion + 1,
  }
  if (target.preparation && target.status !== 'paused_expired') {
    next.status = 'stale'
    next.staleReason = 'edition_modified'
  }
  return { ...state, editions: state.editions.map(edition => edition.id === editionId ? next : edition) }
}

/**
 * Transitions one account between active and expired. Only editions on that exact platform and account pause or restore.
 * @param state - Current workspace state.
 * @param platform - Account platform.
 * @param accountId - Account identifier.
 * @param status - New account status.
 * @returns Next state with isolated account and edition changes.
 */
export function setAccountStatus(
  state: MultiPlatformState,
  platform: MultiPlatform,
  accountId: string,
  status: AccountStatus,
): MultiPlatformState {
  const target = state.accounts.find(account => account.platform === platform && account.accountId === accountId)
  if (!target) throw Error('未找到账号。')
  const accounts = state.accounts.map(account =>
    account.platform === platform && account.accountId === accountId ? { ...account, status } : account)
  const editions = state.editions.map((edition) => {
    if (edition.platform !== platform || edition.accountId !== accountId) return edition
    if (status === 'expired') {
      if (edition.status === 'paused_expired') return edition
      return { ...edition, status: 'paused_expired' as const }
    }
    if (edition.status !== 'paused_expired') return edition
    const preparation = edition.preparation
    const outdated = preparation !== undefined && (
      state.master === null || preparation.masterHash !== state.master.hash ||
      preparation.editionVersion !== edition.editionVersion)
    if (outdated) {
      const staleReason: StaleReason = state.master === null || preparation.masterHash !== state.master.hash
        ? 'master_updated' : 'edition_modified'
      return { ...edition, status: 'stale' as const, staleReason }
    }
    const restored: PlatformEdition = { ...edition, status: 'draft' as const }
    Reflect.deleteProperty(restored, 'staleReason')
    return restored
  })
  return { ...state, accounts, editions }
}

/**
 * Adds one local account profile for a platform, rejecting duplicate identifiers.
 * @param state - Current workspace state.
 * @param input - Platform, account identifier and display name.
 * @returns Next state with the appended active account.
 */
export function addAccount(
  state: MultiPlatformState,
  input: { platform: MultiPlatform; accountId: string; accountName: string },
): MultiPlatformState {
  if (!MULTI_PLATFORMS.includes(input.platform)) throw Error('不支持的平台。')
  const accountId = input.accountId.trim()
  if (!accountId) throw Error('请填写账号标识。')
  if (state.accounts.some(account => account.platform === input.platform && account.accountId === accountId)) {
    throw Error('该平台已存在同名账号。')
  }
  const accountName = input.accountName.trim() || accountId
  return {
    ...state,
    accounts: [...state.accounts, { platform: input.platform, accountId, accountName, status: 'active' }],
  }
}

/**
 * Marks one edition locally prepared only after the verified account matches and format limits pass.
 * Stops at `prepared_local` with `platformReceived: false`; never claims upload or publication.
 * @param state - Current workspace state.
 * @param editionId - Target edition identifier.
 * @param verifiedAccountId - Account identifier the author verified in the actual platform form.
 * @returns Next state with the edition marked `prepared_local`.
 */
export function prepareLocalEdition(
  state: MultiPlatformState,
  editionId: string,
  verifiedAccountId: string,
): MultiPlatformState {
  const edition = state.editions.find(item => item.id === editionId)
  if (!edition) throw Error('未找到派生稿。')
  if (verifiedAccountId !== edition.accountId) {
    throw Error('账号不匹配（account_mismatch）：请核对当前实际账号后再本地准备。')
  }
  const account = state.accounts.find(item => item.platform === edition.platform && item.accountId === edition.accountId)
  if (!account || account.status !== 'active') throw Error('账号已过期或不可用，无法本地准备。')
  if (!edition.title.trim() || !edition.body.trim()) throw Error('请先填写标题和正文。')
  if (edition.platform === 'X 英文' && xEditionLength(edition) > 280) {
    throw Error('正文和话题超过 280 个字符，请精简。')
  }
  const masterHash = state.master?.hash ?? edition.masterHash
  const masterVersion = state.master?.version ?? edition.masterVersion
  const next: PlatformEdition = {
    ...edition,
    masterVersion,
    masterHash,
    status: 'prepared_local',
    platformReceived: false,
    preparation: {
      masterHash,
      masterVersion,
      editionVersion: edition.editionVersion,
      accountId: edition.accountId,
    },
  }
  Reflect.deleteProperty(next, 'staleReason')
  return { ...state, editions: state.editions.map(item => item.id === editionId ? next : item) }
}

function verifiedKey(platform: MultiPlatform, accountId: string): string {
  return JSON.stringify([platform, accountId])
}

/**
 * Retries only stale or failed editions whose account is active and listed in the verified accounts.
 * Unaffected `prepared_local`, `paused_expired` and draft editions stay untouched.
 * @param state - Current workspace state.
 * @param verifiedAccounts - Accounts the author explicitly re-verified.
 * @returns Next state with only affected editions recalculated.
 */
export function retryAffectedEditions(
  state: MultiPlatformState,
  verifiedAccounts: readonly VerifiedAccount[],
): MultiPlatformState {
  const verified = new Set(verifiedAccounts.map(item => verifiedKey(item.platform, item.accountId)))
  const editions = state.editions.map((edition) => {
    if (edition.status !== 'stale' && edition.status !== 'failed') return edition
    if (!verified.has(verifiedKey(edition.platform, edition.accountId))) return edition
    const account = state.accounts.find(item => item.platform === edition.platform && item.accountId === edition.accountId)
    if (!account || account.status !== 'active') return edition
    if (edition.platform === 'X 英文' && xEditionLength(edition) > 280) {
      return { ...edition, status: 'failed' as const }
    }
    const masterHash = state.master?.hash ?? edition.masterHash
    const masterVersion = state.master?.version ?? edition.masterVersion
    const next: PlatformEdition = {
      ...edition,
      masterVersion,
      masterHash,
      status: 'prepared_local',
      platformReceived: false,
      preparation: {
        masterHash,
        masterVersion,
        editionVersion: edition.editionVersion,
        accountId: edition.accountId,
      },
    }
    Reflect.deleteProperty(next, 'staleReason')
    return next
  })
  return { ...state, editions }
}

/** Default active account for each of the seven platforms. */
export function defaultAccounts(): MultiAccount[] {
  return MULTI_PLATFORMS.map(platform => ({
    platform, accountId: 'default', accountName: platform + ' 默认账号', status: 'active' as const,
  }))
}

/** Fresh workspace state before the author freezes a fact master. */
export function emptyMultiPlatformState(): MultiPlatformState {
  return { master: null, accounts: defaultAccounts(), editions: [] }
}

function validateVariantRows(rows: unknown): VariantRow[] {
  if (!Array.isArray(rows)) throw Error('变体模板必须是数组。')
  if (rows.length < 1 || rows.length > 8) throw Error('rows.json 必须包含 1 至 8 行。')
  const allowedRowKeys = new Set(['rowId', 'platform', 'accountId', 'aspect', 'variables', 'burnOverlay'])
  const allowedVariableKeys = ['title', 'badge', 'hook', 'cta'] as const
  const seenRowIds = new Set<string>()
  const seenTuples = new Set<string>()
  const result: VariantRow[] = []
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('变体模板行无效。')
    const record = raw as Record<string, unknown>
    for (const key of Object.keys(record)) {
      if (!allowedRowKeys.has(key)) throw Error('变体模板存在未知字段。')
    }
    if (typeof record.rowId !== 'string' || !record.rowId.trim() || record.rowId.length > 64) {
      throw Error('变体行缺少有效 rowId。')
    }
    if (typeof record.platform !== 'string' || !MULTI_PLATFORMS.includes(record.platform as MultiPlatform)) {
      throw Error('变体行不支持该平台。')
    }
    if (typeof record.accountId !== 'string' || !record.accountId.trim() || record.accountId.length > 64) {
      throw Error('变体行缺少有效 accountId。')
    }
    if (record.aspect !== '16:9' && record.aspect !== '9:16') {
      throw Error('画幅仅支持 16:9 或 9:16。')
    }
    if (!record.variables || typeof record.variables !== 'object' || Array.isArray(record.variables)) {
      throw Error('变体行缺少 variables。')
    }
    const variablesRecord = record.variables as Record<string, unknown>
    for (const key of Object.keys(variablesRecord)) {
      if (!(allowedVariableKeys as readonly string[]).includes(key)) throw Error('变体变量存在未知字段。')
    }
    for (const key of allowedVariableKeys) {
      if (typeof variablesRecord[key] !== 'string') throw Error('变体变量不完整。')
    }
    if (record.burnOverlay !== undefined && typeof record.burnOverlay !== 'boolean') {
      throw Error('burnOverlay 必须是布尔值。')
    }
    const variables = {
      title: variablesRecord.title as string,
      badge: variablesRecord.badge as string,
      hook: variablesRecord.hook as string,
      cta: variablesRecord.cta as string,
    }
    if (!variables.title.trim()) throw Error('变体行缺少标题。')
    const rowId = record.rowId
    const platform = record.platform as MultiPlatform
    const accountId = record.accountId
    if (seenRowIds.has(rowId)) throw Error('变体行存在重复的 rowId：' + rowId + '。')
    seenRowIds.add(rowId)
    const tuple = JSON.stringify([platform, accountId, rowId])
    if (seenTuples.has(tuple)) throw Error('变体行存在重复的 (platform, accountId, rowId)。')
    seenTuples.add(tuple)
    if ((platform === 'X 英文' || (platform as string) === 'x') &&
      codePointLength([variables.title, variables.hook, variables.cta].filter(Boolean).join('\n')) > 280) {
      throw Error('X 英文变体标题、钩子与行动号召合计不能超过 280 个字符。')
    }
    result.push({
      rowId,
      platform,
      accountId,
      aspect: record.aspect,
      variables,
      ...(record.burnOverlay !== undefined ? { burnOverlay: record.burnOverlay } : {}),
    })
  }
  return result
}

/**
 * Strictly parses `rows.json` text into validated variant rows.
 * @param jsonText - Raw JSON text.
 * @returns Validated rows with no duplicate keys and X rows within 280 code points.
 */
export function parseVariantRows(jsonText: string): VariantRow[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw Error('rows.json 不是有效 JSON。')
  }
  return validateVariantRows(parsed)
}

/**
 * Serializes validated variant rows with stable indentation.
 * @param rows - Variant rows to validate and serialize.
 * @returns Pretty-printed `rows.json` text.
 */
export function serializeVariantRows(rows: VariantRow[]): string {
  const normalized = validateVariantRows(rows)
  return JSON.stringify(normalized, null, 2)
}

function htmlEscape(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/**
 * Builds a path-free `data-composition-variables` HTML snippet for the given master and rows.
 * @param master - Frozen fact master supplying version and hash.
 * @param rows - Validated variant rows.
 * @returns HTML snippet whose embedded JSON contains no local absolute paths.
 */
export function buildCompositionVariablesHtml(master: FactMaster, rows: VariantRow[]): string {
  const normalized = validateVariantRows(rows)
  const payload = {
    format: 'alca-composition-variables',
    version: 1,
    masterVersion: master.version,
    masterHash: master.hash,
    rows: normalized.map(row => ({
      rowId: row.rowId,
      platform: row.platform,
      accountId: row.accountId,
      aspect: row.aspect,
      variables: {
        title: row.variables.title,
        badge: row.variables.badge,
        hook: row.variables.hook,
        cta: row.variables.cta,
      },
      burnOverlay: row.burnOverlay !== false,
    })),
  }
  const json = JSON.stringify(payload)
  const items = normalized.map(row =>
    `<li>${htmlEscape(row.rowId)} · ${htmlEscape(row.platform)} · ${htmlEscape(row.aspect)} · ${htmlEscape(row.variables.title)}</li>`)
  return `<section data-composition-variables="${htmlEscape(json)}">` +
    `<h3>多端变体组合变量</h3><ul>${items.join('')}</ul>` +
    `<p>母版 v${String(master.version)} · ${htmlEscape(master.hash)}</p></section>`
}

function portableMediaName(value: string): string {
  const parts = value.split(/[\\/]/)
  return parts.at(-1) ?? value
}

/**
 * Builds the delivery manifest JSON for the current state, with portable media names and honest pre-publish status.
 * @param state - Current workspace state.
 * @returns Manifest JSON text with no local absolute paths.
 */
export function buildDeliveryManifest(state: MultiPlatformState): string {
  const manifest = {
    format: 'alca-delivery-manifest.json',
    version: 1,
    disclaimer: '默认止于发布前，未执行真实上传与发布。',
    master: state.master ? {
      version: state.master.version,
      hash: state.master.hash,
      title: state.master.title,
      facts: state.master.facts.map(fact => ({
        cueId: fact.cueId,
        source: portableMediaName(fact.source),
        start: fact.start,
        end: fact.end,
        speaker: fact.speaker,
        text: fact.text,
        license: fact.license,
      })),
      viewpoints: state.master.viewpoints.map(item => ({ id: item.id, text: item.text })),
      mediaManifest: state.master.mediaManifest.map(item => ({
        name: portableMediaName(item.name), kind: item.kind, license: item.license,
      })),
    } : null,
    supportMatrix: PLATFORM_SUPPORT_MATRIX.map(row => ({
      platform: row.platform,
      localGenerated: row.localGenerated,
      fillableDraft: row.fillableDraft,
      platformReceived: row.platformReceived,
      unverifiedGaps: [...row.unverifiedGaps],
    })),
    accounts: state.accounts.map(account => ({
      platform: account.platform,
      accountId: account.accountId,
      accountName: account.accountName,
      status: account.status,
    })),
    editions: state.editions.map(edition => ({
      id: edition.id,
      platform: edition.platform,
      accountId: edition.accountId,
      accountName: edition.accountName,
      aspect: edition.aspect,
      masterVersion: edition.masterVersion,
      masterHash: edition.masterHash,
      editionVersion: edition.editionVersion,
      title: edition.title,
      body: edition.body,
      tags: edition.tags,
      mediaOrder: edition.mediaOrder.map(portableMediaName),
      status: edition.status,
      platformReceived: false,
      ...(edition.staleReason !== undefined ? { staleReason: edition.staleReason } : {}),
    })),
  }
  return JSON.stringify(manifest, null, 2)
}
