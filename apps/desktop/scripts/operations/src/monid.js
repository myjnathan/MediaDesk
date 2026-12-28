import { validateImportTarget } from './accounts.js'
// 抓账号：通过用户自己装好的 Monid 命令行读取公开内容和互动数据。
// 密钥由 Monid 自己保管，这里只调用命令，不读也不存。每次调用都花用户的余额，所以端点和条数都是写死的。
import { execFile } from 'node:child_process'
import { lstat, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { assertPublicUrl } from './harvest.js'
import { newId } from './ops.js'
import { platformName, tr } from './i18n.js'
import { collectionTimestamp, COUNTERS, validCounter } from './metrics.js'

const POST_COUNT = 20
const RUN_WAIT_SECONDS = 120
const MAX_OUTPUT = 16 * 1024 * 1024
const COVER_MAX_BYTES = 8 * 1024 * 1024
const COVER_CONCURRENCY = 4
const SHORT_HOSTS = ['xhslink.com', 'v.douyin.com', 'b23.tv', 'vm.tiktok.com', 'vt.tiktok.com']


const SOURCES = {
  小红书: {
    query: id => ({ user_id: id }),
    calls: {
      posts: '/api/v1/xiaohongshu/app_v2/get_user_posted_notes',
      profile: '/api/v1/xiaohongshu/app_v2/get_user_info',
    },
  },
  抖音: {
    query: (id, kind) => (kind === 'posts' ? { sec_user_id: id, count: POST_COUNT } : { sec_user_id: id }),
    calls: {
      posts: '/api/v1/douyin/app/v3/fetch_user_post_videos',
      profile: '/api/v1/douyin/app/v3/handler_user_profile',
    },
  },
  B站: {
    query: (id, kind) => (kind === 'posts' ? { uid: id, ps: POST_COUNT } : { uid: id }),
    calls: {
      posts: '/api/v1/bilibili/web/fetch_user_post_videos',
      profile: '/api/v1/bilibili/web/fetch_user_profile',
      relation: '/api/v1/bilibili/web/fetch_user_relation_stat',
    },
  },
  TikTok: {
    query: (id, kind) => (kind === 'posts' ? { unique_id: id, count: POST_COUNT } : { unique_id: id }),
    calls: {
      posts: '/api/v1/tiktok/app/v3/fetch_user_post_videos',
      profile: '/api/v1/tiktok/app/v3/handler_user_profile',
    },
  },
  // Instagram 要先用用户名查到数字 ID，才能读帖子
  Instagram: {
    profileFirst: true,
    query: (id, kind, profile) => (kind === 'posts' ? { user_id: profile?.data?.user?.id, count: Math.min(POST_COUNT, 50) } : { username: id }),
    calls: {
      profile: '/api/v1/instagram/v1/fetch_user_info_by_username',
      posts: '/api/v1/instagram/v1/fetch_user_posts',
    },
  },
  // X 的帖子接口顺带返回账号资料，一次就够
  X: {
    query: id => ({ screen_name: id }),
    calls: {
      posts: '/api/v1/twitter/web/fetch_user_post_tweet',
    },
  },
}

// 主页链接里这些路径不是账号名
const RESERVED = {
  Instagram: new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv']),
  X: new Set(['i', 'home', 'search', 'explore', 'intent', 'share', 'settings', 'messages', 'notifications', 'hashtag', 'compose']),
}

function hostIs(host, name) {
  return host === name || host.endsWith(`.${name}`)
}

/** 从分享文案里找到第一个链接。App 分享出来的文字常常混着标题和口令。 */
export function findUrl(text) {
  const match = /https?:\/\/[^\s，。！？、；：「」《》（）()"'<>]+/i.exec(String(text ?? ''))
  return match?.[0] ?? null
}

/**
 * 从主页链接里取出平台和账号 ID。ID 会被传给命令行，所以只接受固定格式。
 * @param {string} raw - 链接。
 * @returns {{platform: string, id: string, url: string}|null} 认不出时返回 null。
 */
export function parseAccountUrl(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const host = url.hostname.toLowerCase()
  if (hostIs(host, 'xiaohongshu.com')) {
    const id = /^\/user\/profile\/([0-9a-f]{24})(?:\/|$)/i.exec(url.pathname)?.[1]
    return id ? { platform: '小红书', id, url: `https://www.xiaohongshu.com/user/profile/${id}` } : null
  }
  if (hostIs(host, 'douyin.com') || hostIs(host, 'iesdouyin.com')) {
    const id = /^\/(?:share\/)?user\/([\w-]{20,120})(?:\/|$)/.exec(url.pathname)?.[1]
    return id ? { platform: '抖音', id, url: `https://www.douyin.com/user/${id}` } : null
  }
  if (host === 'space.bilibili.com' || host === 'm.bilibili.com') {
    const id = /^\/(?:space\/)?(\d{1,20})(?:\/|$)/.exec(url.pathname)?.[1]
    return id ? { platform: 'B站', id, url: `https://space.bilibili.com/${id}` } : null
  }
  if (hostIs(host, 'tiktok.com')) {
    const id = /^\/@([\w.]{2,24})(?:\/|$)/.exec(url.pathname)?.[1]
    return id ? { platform: 'TikTok', id, url: `https://www.tiktok.com/@${id}` } : null
  }
  if (hostIs(host, 'instagram.com')) {
    const id = /^\/([\w.]{1,30})\/?$/.exec(url.pathname)?.[1]
    return id && !RESERVED.Instagram.has(id.toLowerCase()) ? { platform: 'Instagram', id, url: `https://www.instagram.com/${id}/` } : null
  }
  if (hostIs(host, 'x.com') || hostIs(host, 'twitter.com')) {
    const id = /^\/(\w{1,15})\/?$/.exec(url.pathname)?.[1]
    return id && !RESERVED.X.has(id.toLowerCase()) ? { platform: 'X', id, url: `https://x.com/${id}` } : null
  }
  return null
}

/** 粘贴的内容可能是短链，跟着跳转找到主页。只跟这几个平台的短链，每一跳都检查不是内网。 */
export async function resolveAccount(text, fetchImpl = fetch) {
  const first = findUrl(text)
  if (!first) throw Object.assign(new Error(tr('没找到链接，请贴账号主页的链接')), { status: 400 })
  const unsupported = () => Object.assign(new Error(tr('认不出这个主页。目前支持小红书、抖音、B 站、TikTok、Instagram 和 X 的账号主页链接，别的平台可以贴内容来提炼风格。')), { status: 400 })
  let current = first
  for (let hop = 0; hop < 4; hop += 1) {
    const account = parseAccountUrl(current)
    if (account) return account
    const url = new URL(current)
    if (!SHORT_HOSTS.includes(url.hostname.toLowerCase()) || url.username || url.password || url.port || url.protocol !== 'https:') throw unsupported()
    await assertPublicUrl(current)
    const res = await fetchImpl(current, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' } })
    const location = res.headers.get('location')
    if (!location) break
    current = new URL(location, current).toString()
  }
  throw Object.assign(new Error(tr('这个链接打开后不是账号主页。请到账号主页再复制一次链接。')), { status: 400 })
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function count(value) {
  return validCounter(value) ? value : null
}

function isoFromSeconds(value) {
  const date = Number.isFinite(value) && value > 0 ? new Date(value * 1000) : null
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function httpsUrl(value) {
  if (typeof value !== 'string' || !value) return null
  const url = value.startsWith('//') ? `https:${value}` : value.replace(/^http:\/\//, 'https://')
  return url.startsWith('https://') ? url : null
}

function firstLine(value, fallback) {
  const line = text(value, 300).split('\n').find(row => row.trim())?.trim() ?? ''
  return line.slice(0, 40) || fallback
}

function assertOk(platform, output) {
  const failed = platform === '抖音' || platform === 'TikTok' ? output?.status_code !== 0
    : platform === 'Instagram' ? !Array.isArray(output?.items ?? output?.data?.items)
      : platform === 'X' ? !Array.isArray(output?.timeline)
        : output?.code !== 0 && output?.code !== 200 && output?.success !== true
  if (failed) throw new Error(text(output?.status_msg ?? output?.msg ?? output?.message, 120) || tr('平台没有返回内容'))
}

/** 第三方接口的返回不可信：只取用得到的字段，并限制长度。 */
export function normalizePosts(platform, output) {
  assertOk(platform, output)
  if (platform === '小红书') {
    return (output?.data?.notes ?? []).filter(row => /^[0-9a-f]{24}$/i.test(row?.id ?? '')).map((row) => {
      const body = text(row.desc, 2000)
      return {
        id: row.id, title: text(row.title || row.display_title, 80) || firstLine(body, tr('无标题')), body, publishedAt: isoFromSeconds(row.create_time),
        url: `https://www.xiaohongshu.com/explore/${row.id}`, cover: httpsUrl(row.images_list?.[0]?.url_size_large ?? row.images_list?.[0]?.url),
        views: count(row.view_count), likes: count(row.likes), comments: count(row.comments_count), saves: count(row.collected_count), shares: count(row.share_count),
      }
    })
  }
  if (platform === '抖音') {
    return (output?.aweme_list ?? []).filter(row => /^\d+$/.test(row?.aweme_id ?? '')).map((row) => {
      const stat = row.statistics ?? {}
      const body = text(row.desc, 2000)
      return {
        id: row.aweme_id, title: firstLine(body, tr('无标题')), body, publishedAt: isoFromSeconds(row.create_time),
        url: `https://www.douyin.com/video/${row.aweme_id}`, cover: httpsUrl(row.video?.cover?.url_list?.[0]),
        views: count(stat.play_count), likes: count(stat.digg_count), comments: count(stat.comment_count), saves: count(stat.collect_count), shares: count(stat.share_count),
      }
    })
  }
  if (platform === 'TikTok') {
    return (output?.aweme_list ?? []).filter(row => /^\d+$/.test(row?.aweme_id ?? '')).map((row) => {
      const stat = row.statistics ?? {}
      const body = text(row.desc, 2000)
      const handle = /^[\w.]{2,24}$/.test(row.author?.unique_id ?? '') ? row.author.unique_id : 'tiktok'
      return {
        id: row.aweme_id, title: firstLine(body, tr('无标题')), body, publishedAt: isoFromSeconds(row.create_time),
        url: `https://www.tiktok.com/@${handle}/video/${row.aweme_id}`, cover: httpsUrl(row.video?.cover?.url_list?.[0] ?? row.video?.origin_cover?.url_list?.[0]),
        views: count(stat.play_count), likes: count(stat.digg_count), comments: count(stat.comment_count), saves: count(stat.collect_count), shares: count(stat.share_count),
      }
    })
  }
  if (platform === 'Instagram') {
    return (output?.items ?? output?.data?.items ?? []).filter(row => /^[\w-]{5,40}$/.test(row?.code ?? '')).map((row) => {
      const body = text(row.caption?.text, 2000)
      return {
        id: row.code, title: firstLine(body, tr('无标题')), body, publishedAt: isoFromSeconds(row.taken_at),
        url: `https://www.instagram.com/p/${row.code}/`, cover: httpsUrl(row.image_versions2?.candidates?.[0]?.url ?? row.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url),
        views: count(row.ig_play_count ?? row.play_count ?? row.view_count), likes: count(row.like_count), comments: count(row.comment_count), saves: null, shares: null,
      }
    })
  }
  if (platform === 'X') {
    const screen = /^\w{1,15}$/.test(output?.user?.profile ?? '') ? output.user.profile : 'i'
    return (output?.timeline ?? []).filter(row => /^\d+$/.test(row?.tweet_id ?? '')).map((row) => {
      const body = text(row.text, 2000)
      const at = Date.parse(row.created_at)
      const photo = (Array.isArray(row.media) ? row.media : []).map(m => m?.media_url_https ?? m?.url).find(Boolean)
      return {
        id: row.tweet_id, title: firstLine(body, tr('无标题')), body, publishedAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
        url: `https://x.com/${screen}/status/${row.tweet_id}`, cover: httpsUrl(photo),
        views: count(typeof row.views === 'string' && /^\d+$/.test(row.views) ? Number(row.views) : row.views), likes: count(row.favorites), comments: count(row.replies), saves: count(row.bookmarks), shares: count(row.retweets) !== null && count(row.quotes) !== null ? count(count(row.retweets) + count(row.quotes)) : null,
      }
    })
  }
  return (output?.data?.list?.vlist ?? []).filter(row => /^BV\w+$/.test(row?.bvid ?? '')).map(row => ({
    id: row.bvid, title: text(row.title, 80) || tr('无标题'), body: text(row.description, 2000), publishedAt: isoFromSeconds(row.created),
    url: `https://www.bilibili.com/video/${row.bvid}`, cover: httpsUrl(row.pic),
    views: count(row.play), likes: null, comments: count(row.comment), saves: null, shares: null,
  }))
}

export function normalizeProfile(platform, { profile, relation }) {
  if (platform === '小红书') {
    const data = profile?.data ?? {}
    const fans = (data.interactions ?? []).find(row => row?.type === 'fans')?.count ?? data.fans
    return { nickname: text(data.nickname, 40), description: text(data.desc, 300), followers: count(fans) }
  }
  if (platform === '抖音') {
    const user = profile?.user ?? {}
    return { nickname: text(user.nickname, 40), description: text(user.signature, 300), followers: count(user.follower_count) }
  }
  if (platform === 'TikTok') {
    const user = profile?.user ?? {}
    return { nickname: text(user.nickname, 40), description: text(user.signature, 300), followers: count(user.follower_count) }
  }
  if (platform === 'Instagram') {
    const user = profile?.data?.user ?? {}
    return { nickname: text(user.full_name || user.username, 40), description: text(user.biography, 300), followers: count(user.edge_followed_by?.count ?? user.follower_count) }
  }
  if (platform === 'X') {
    const user = profile ?? {}
    return { nickname: text(user.name, 40), description: text(user.desc, 300), followers: count(user.sub_count ?? user.followers_count) }
  }
  const data = profile?.data ?? {}
  return { nickname: text(data.name, 40), description: text(data.sign, 300), followers: count(relation?.follower ?? relation?.data?.follower) }
}

// Desktop never launches a package manager, a PATH shim or a user-provided command.
// Only accept a regular npm CLI entry in a fixed installation tree owned by this user or root.
async function installedEntry() {
  if (process.platform !== 'darwin' || !process.getuid || !isAbsolute(homedir())) return null
  const user = process.getuid()
  for (const prefix of [join(homedir(), '.npm-global'), join(homedir(), '.local'), '/opt/homebrew', '/usr/local']) {
    const path = join(prefix, 'lib/node_modules/@monid-ai/cli/dist/index.js')
    try {
      if (await realpath(path) !== path) continue
      let safe = true
      for (let current = path; current !== '/'; current = dirname(current)) {
        const info = await lstat(current)
        if ((current === path ? !info.isFile() : !info.isDirectory())
          || (info.uid !== user && info.uid !== 0) || (info.mode & 0o6022)) {
          safe = false
          break
        }
      }
      if (safe) return path
    } catch { /* Not installed in this prefix. */ }
  }
  return null
}

export function requestCount(platform) {
  return Object.keys(SOURCES[platform].calls).length
}

/** 从命令输出里解析 JSON。升级提示之类的内容可能混在前后。 */
function parseOutput(stdout) {
  const raw = String(stdout ?? '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * @param {typeof execFile} [exec] - 测试时替换。
 * @param {Function} [locate] - 测试时替换。
 * @returns {(args: string[]) => Promise<object|null>} 执行 monid 并返回 JSON；命令不存在时返回 null。
 */
export function createMonidRunner(exec = execFile, locate = installedEntry) {
  return async (args, timeoutSeconds = 12) => {
    const entry = await locate()
    if (!entry) return null
    const env = { HOME: homedir(), LANG: 'en_US.UTF-8', PATH: '/usr/bin:/bin', NO_COLOR: '1' }
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
    return new Promise((resolve, reject) => {
      const child = exec(process.execPath, [entry, ...args], {
        cwd: '/', shell: false, env, timeout: timeoutSeconds * 1000,
        maxBuffer: MAX_OUTPUT, killSignal: 'SIGKILL', encoding: 'utf8',
      }, (error, stdout) => {
        const result = parseOutput(stdout)
        if (result?.error) return resolve({ error: { code: result.error.code === 'AUTH_FAILED' ? 'AUTH_FAILED' : 'FAILED' } })
        if (error || !result) return reject(new Error('Monid 未返回有效结果，请到服务端核对本次记录。'))
        resolve(result)
      })
      child?.stdin?.end()
    })
  }
}

/** 连接状态。密钥和账号信息都不返回，只告诉界面下一步该做什么。 */
export async function monidStatus(run) {
  try {
    const data = await run(['balance', '-j'])
    if (data === null) return { state: 'missing' }
    if (data.error?.code === 'AUTH_FAILED') return { state: 'nokey' }
    if (data.error || !Number.isFinite(data.balance?.value)) return { state: 'error' }
    return { state: 'ready' }
  } catch {
    return { state: 'error' }
  }
}

async function runEndpoint(run, endpoint, query) {
  const data = await run(['run', '-p', 'tikhub', '-e', endpoint, '--query', JSON.stringify(query), '-w', String(RUN_WAIT_SECONDS), '-j'], RUN_WAIT_SECONDS + 30)
  if (data === null) throw Object.assign(new Error(tr('还没装好 Monid')), { status: 400 })
  if (data.error) {
    const authFailed = data.error.code === 'AUTH_FAILED'
    throw Object.assign(new Error(authFailed ? tr('Monid 还没配置密钥') : 'Monid 读取失败，请在服务端核对本次记录。'), { status: authFailed ? 400 : 502 })
  }
  if (data.status === 'BLOCKED') throw Object.assign(new Error(tr('这次导入被 Monid 后台的预算限制拦下了，可以到 app.monid.ai 调整后再试')), { status: 402 })
  if (data.status !== 'COMPLETED') throw Object.assign(new Error('Monid 未完成，请先在服务端核对本次记录。'), { status: 502 })
  return { output: data.output, cost: Number.isFinite(data.cost?.value) ? data.cost.value : 0 }
}

/**
 * 只读一页内容和账号资料，不翻页。实际费用由服务商决定。
 * @returns {Promise<{posts: object[], profile: object, cost: number}>} 内容、资料和实际花费（美元）。
 */
export async function fetchAccount(account, run) {
  const source = SOURCES[account.platform]
  const extras = {}
  let cost = 0
  if (source.profileFirst) {
    const first = await runEndpoint(run, source.calls.profile, source.query(account.id, 'profile'))
    extras.profile = first.output
    cost += first.cost
  }
  const posts = await runEndpoint(run, source.calls.posts, source.query(account.id, 'posts', extras.profile))
  // This is when this process observed the posts response, not a provider refresh guarantee.
  const collectedAt = new Date().toISOString()
  cost += posts.cost
  const list = normalizePosts(account.platform, posts.output).slice(0, POST_COUNT)
  if (!list.length) throw Object.assign(new Error(tr('没抓到内容，账号可能是私密的或者还没发过内容。')), { status: 404, cost })
  if (account.platform === 'X') extras.profile = posts.output?.user
  for (const kind of ['profile', 'relation']) {
    if (extras[kind]) continue
    if (!source.calls[kind]) continue
    try {
      const result = await runEndpoint(run, source.calls[kind], source.query(account.id, kind))
      extras[kind] = result.output
      cost += result.cost
    } catch { /* 资料读不到也不影响内容 */ }
  }
  return { posts: list, profile: normalizeProfile(account.platform, extras), cost, collectedAt }
}

function sniffImage(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return '.jpg'
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return '.png'
  if (buffer[0] === 0x47 && buffer[1] === 0x49) return '.gif'
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return '.webp'
  return null
}

/** 平台图片的地址会过期，封面要存到本地。失败时返回 null，内容照常导入。 */
async function saveCover(raw, filesDir, fetchImpl) {
  try {
    let current = raw
    for (let hop = 0; hop < 3; hop += 1) {
      await assertPublicUrl(current)
      const res = await fetchImpl(current, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location) {
        current = new URL(location, current).toString()
        continue
      }
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > COVER_MAX_BYTES) return null
      let size = 0
      const chunks = []
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > COVER_MAX_BYTES) return null
        chunks.push(chunk)
      }
      const buffer = Buffer.concat(chunks, size)
      const ext = buffer.length <= COVER_MAX_BYTES ? sniffImage(buffer) : null
      if (!ext) return null
      const name = `${newId('c')}${ext}`
      await writeFile(join(filesDir, name), buffer, { flag: 'wx', mode: 0o600 })
      return `media-desk/files/${name}`
    }
  } catch { /* 封面不是必需的 */ }
  return null
}

/** 给还没有封面的内容下载封面，返回 外部ID → 本地地址。 */
export async function saveCovers(posts, platform, state, filesDir, fetchImpl = fetch) {
  const known = new Set(state.items.filter(item => item.media?.src && item.externalId).map(item => item.externalId))
  const queue = posts.filter(post => post.cover && !known.has(`${platform}:${post.id}`))
  const saved = new Map()
  const worker = async () => {
    for (let post = queue.shift(); post; post = queue.shift()) {
      const src = await saveCover(post.cover, filesDir, fetchImpl)
      if (src) saved.set(post.id, src)
    }
  }
  await Promise.all(Array.from({ length: COVER_CONCURRENCY }, worker))
  return saved
}

/** Reimports retain authored content and append immutable cumulative observations. */
export function importPosts(draft, { account, profile, posts, accountId, collectedAt = null, covers = new Map(), now = new Date().toISOString() }) {
  if (!collectionTimestamp(now)) throw new Error('Import save time must include a valid timezone.')
  if (collectedAt !== null && !collectionTimestamp(collectedAt)) throw new Error('Import collection time must include a valid timezone.')
  const { platform } = account
  const nickname = profile.nickname || platformName(platform)
  const key = `${platform}:${account.id}`
  let row = validateImportTarget(draft,account,accountId) ?? draft.accounts.find(entry=>entry.externalId===key)
  if (!row) { row = {id:newId('ac'),createdAt:now,group:'',positioning:'',audience:'',defaultStyleId:null,archived:false}; draft.accounts.push(row) }
  Object.assign(row,{externalId:key,platform,handle:nickname,url:account.url,followers:profile.followers??null,description:profile.description,fetchedAt:now,fetchError:null})
  let added = 0
  for (const post of posts) {
    const externalId = `${platform}:${post.id}`
    const publishedAt = collectionTimestamp(post.publishedAt)
    // Attribution may change after import. Keep the originating profile distinct from the local owner.
    let item = draft.items.find(entry => entry.externalId === externalId &&
      (entry.importOrigin ? entry.importOrigin === key : !entry.accountId || entry.accountId === row.id))
    if (!item) {
      item = {
        id: newId('it'), accountId: row.id, kind: 'web', title: post.title, body: post.body, tags: [], status: 'published', personaIds: [], drafts: {},
        createdAt: publishedAt ?? now, publishedAt, scheduledAt: publishedAt, platform, url: post.url, source: nickname, media: null, imported: true, externalId,
      }
      draft.items.push(item)
      added += 1
    }
    item.importOrigin = key
    if (item.accountId === undefined || item.accountId === null) item.accountId = row.id
    if (covers.has(post.id)) item.media = { src: covers.get(post.id) }
    const numbers = Object.fromEntries(COUNTERS.map(key => [key, count(post[key])]))
    const replay = draft.metrics.some(metric => metric.itemId === item.id && metric.platform === platform && metric.externalId === externalId && (collectedAt !== null ? collectionTimestamp(metric.collectedAt) === collectionTimestamp(collectedAt) : metric.collectedAt == null && metric.recordedAt === now) && COUNTERS.every(key => metric[key] === numbers[key]))
    if (!replay) draft.metrics.push({ id: newId('m'), accountId: item.accountId, itemId: item.id, platform, date: publishedAt, ...numbers, externalId, fetchedAt: now, collectedAt, collectionTimeBasis: collectedAt === null ? null : 'local-response-observed', recordedAt: now, source: 'monid', semantics: 'cumulative' })
  }
  return Object.defineProperty({ added, updated: posts.length - added },'accountId',{value:row.id,enumerable:false})
}

/** 给风格提炼用的素材。互动最高的放前面，模型会更看重开头的内容。 */
export function postsToMaterial(posts) {
  const score = post => post.likes + post.comments + post.saves + post.shares
  return [...posts]
    .sort((a, b) => (b.views - a.views) || (score(b) - score(a)))
    .map(post => (post.body && !post.body.startsWith(post.title) ? `${post.title}\n${post.body}` : post.body || post.title))
    .join('\n\n---\n\n')
}
