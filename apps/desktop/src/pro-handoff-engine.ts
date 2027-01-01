import { existsSync } from 'node:fs'
import { lstat, mkdir, open, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import {
  ffmpeg, interrupted, probe, runProcess, tempDir, tool, toolEnv, toolError, type Control,
} from './event-engine.ts'
import { editorTarget } from './studio-editor.ts'

/** Verified open-source ecosystem review registry shown with the professional handoff workspace. */
export type ProLicenseStatus = 'allowed_adapter' | 'blocked_commercial' | 'opt_in_user_credentials_only'

/** One reviewed external ecosystem entry. */
export type ProLicenseEntry = {
  readonly id: string
  readonly name: string
  readonly license: string
  readonly status: ProLicenseStatus
  readonly note: string
}

/** Read-only verified license registry; blocked entries must never be copied into Alca. */
export const PRO_LICENSE_REGISTRY: readonly ProLicenseEntry[] = Object.freeze([
  Object.freeze({
    id: 'hyperframes', name: 'heygen-com/hyperframes', license: 'Apache-2.0', status: 'allowed_adapter',
    note: '可选第三方素材/模型许可另算',
  }),
  Object.freeze({
    id: 'mcp-for-blender', name: 'ahujasid/mcp-for-blender', license: 'MIT', status: 'allowed_adapter',
    note: '原名 blender-mcp',
  }),
  Object.freeze({
    id: 'cinema-skill', name: 'cinema-skill / cinematic-skills', license: 'MIT', status: 'allowed_adapter',
    note: '引入前需核对目标仓与具体 commit',
  }),
  Object.freeze({
    id: 'reelcue', name: 'bmz404/ReelCue', license: 'MIT', status: 'allowed_adapter',
    note: '核心代码与文档 MIT；样本与 ReelCue Studio 商业条款另算',
  }),
  Object.freeze({
    id: 'onetake', name: 'feitangyuan/onetake (Cash-OneTake)', license: 'PolyForm-Noncommercial-1.0.0',
    status: 'blocked_commercial',
    note: '仅限非商用；严禁拷贝或并入商业 Alca 代码，仅作流程概念参考',
  }),
  Object.freeze({
    id: 'muse-video', name: 'Muse Video 2.0 (云端数字人)', license: 'Commercial SaaS',
    status: 'opt_in_user_credentials_only',
    note: '默认未配置；不强绑定付费云端',
  }),
])

/** Cancellation and timeout controls for professional handoff operations. */
export type ProControl = {
  active?: (() => boolean) | undefined
  signal?: AbortSignal | undefined
  timeoutMs?: number | undefined
}

/** Output aspect ratio supported by timeline and code-video renders. */
export type ProAspect = '16:9' | '9:16'

/** Render engine choices for the Blender 5.3.1 hero scene. */
export type ProBlenderEngine = 'cycles_metal' | 'eevee'

/** Probe row for one local signed application. */
export type ProAppProbe = { name: string; installed: boolean; path?: string }

/** Probe row for one local CLI tool. */
export type ProToolProbe = { name: string; installed: boolean; path?: string; version?: string }

/** Blender version, render-device and engine capability probe. */
export type ProBlenderProbe = {
  installed: boolean
  path?: string
  version?: string
  metalDevices: string[]
  metalAvailable: boolean
  cyclesAvailable: boolean
  eeveeEngine: string | null
  eeveeAvailable: boolean
  error?: string
}

/** Complete read-only professional environment probe with honest T042 blocking status. */
export type ProEnvironment = {
  platform: string
  apps: ProAppProbe[]
  tools: ProToolProbe[]
  blender: ProBlenderProbe
  licenses: readonly ProLicenseEntry[]
  cjkFont: string | null
  handoff: {
    jianyingInstalled: boolean
    photoshopInstalled: boolean
    t042Blocked: boolean
    t042Message: string
  }
  blocked: boolean
  elapsedMs: number
}

/** One authorized timeline clip in source time. */
export type ProTimelineClipInput = { path: string; start: number; end: number; subtitle?: string | undefined }

/** Input for `renderProTimeline`. */
export type ProTimelineSpec = {
  title?: string | undefined
  aspect: ProAspect
  burnSubtitles: boolean
  clips: ProTimelineClipInput[]
}

/** Verified output probe for timeline and code-video renders. */
export type ProVideoProbe = {
  duration: number
  audio: boolean
  video: boolean
  channels?: number
  audioDuration?: number
  videoDuration?: number
  width: number
  height: number
  aspect: ProAspect
}

/** Rendered timeline bytes with matching SRT and FCPXML exchange text. */
export type ProTimelineResult = {
  video: Uint8Array
  srt: string
  fcpxml: string
  probe: ProVideoProbe
  elapsedMs: number
}

/** Projected 8-corner hero bounding box in normalized camera coordinates. */
export type ProFrustum = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  clipped: boolean
  inFrustum: boolean
  safeMargin: number
}

/** Input for the single-frame Blender hero gate. */
export type ProBlenderHeroSpec = {
  aspect: ProAspect
  transparentBg?: boolean | undefined
  engine?: ProBlenderEngine | undefined
  cameraYawDeg?: number | undefined
  cameraDistance?: number | undefined
  subjectScale?: number | undefined
  accent?: string | undefined
  title?: string | undefined
  samples?: number | undefined
}

/** Single-frame Blender checkpoint and frustum verdict. */
export type ProBlenderHeroResult = {
  heroPng: Uint8Array
  blendBytes: Uint8Array
  blenderVersion: string
  renderDevice: string
  frustum: ProFrustum
  elapsedMs: number
  textMode: string
}

/** Input for the short Blender sequence; requires a passed hero gate. */
export type ProBlenderSequenceSpec = ProBlenderHeroSpec & {
  heroApproved: boolean
  frames?: number | undefined
}

/** Short orbit/push-in sequence encoded to MP4. */
export type ProBlenderSequenceResult = {
  video: Uint8Array
  frames: number
  fps: number
  renderDevice: string
  blenderVersion: string
  elapsedMs: number
  frustum: ProFrustum
}

/** Declarative code-video layer used by the deterministic precheck. */
export type ProCodeLayerInput = {
  id: string
  tag?: string | undefined
  role?: string | undefined
  animations?: { property: string }[] | undefined
  blur?: { fullScreen?: boolean | undefined; dynamic?: boolean | undefined; prerendered?: boolean | undefined } | undefined
}

/** Deterministic precheck result shared by renderer and UI. */
export type ProCodeLint = {
  ok: boolean
  layers: number
  allowedAnimations: ['transform', 'opacity']
  errors: { code: string; message: string }[]
  checks: { id: string; ok: boolean; message: string }[]
}

/** Headline drawtext layer specification. */
export type ProCodeHeadlineInput = {
  text: string
  position?: 'center' | 'bottom' | 'top' | undefined
  startSec?: number | undefined
  endSec?: number | undefined
  fontSizePx?: number | undefined
  color?: string | undefined
}

/** Optional transparent Blender PNG supplied as an authorized path or verified bytes. */
export type ProCodeHeroInput = { path: string } | { bytes: Uint8Array }

/** Optional local green-screen foreground specification. */
export type ProCodeForegroundInput = {
  path: string
  keyColor?: string | undefined
  similarity?: number | undefined
  blend?: number | undefined
}

/** Input for `renderCodeVideo`. */
export type ProCodeVideoSpec = {
  aspect: ProAspect
  layers: ProCodeLayerInput[]
  plate: { path: string }
  headline?: ProCodeHeadlineInput | undefined
  heroPng?: ProCodeHeroInput | undefined
  hero?: { widthPct?: number | undefined; xPct?: number | undefined; yPct?: number | undefined } | undefined
  foreground?: ProCodeForegroundInput | undefined
}

/** Rendered three-layer code video with precheck result and probe. */
export type ProCodeVideoResult = {
  video: Uint8Array
  lint: ProCodeLint
  probe: ProVideoProbe
}

const PRO_FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,wav,mp3,aac,flac,ogg,aiff,matroska,webm,mpegts,mpeg,avi,caf,image2,png_pipe'
const PRO_ALLOWED = ['-protocol_whitelist', 'file', '-format_whitelist', PRO_FORMATS]
const PRO_TIMEOUT_MS = 7_200_000
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024
const MAX_PNG_BYTES = 16 * 1024 * 1024
const MAX_BLEND_BYTES = 64 * 1024 * 1024
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const FPS = 25
const SEQUENCE_FPS = 12
const MIN_FRAMES = 4
const MAX_FRAMES = 24
const MAX_LAYERS = 6
const SAFE_MARGIN = 0.04
const FONT_CANDIDATES = ['/System/Library/Fonts/Hiragino Sans GB.ttc', '/System/Library/Fonts/STHeiti Medium.ttc'] as const
const BLENDER_CANDIDATES = ['/Applications/Blender.app/Contents/MacOS/Blender', '/opt/homebrew/bin/blender'] as const
const EMPTY_FRUSTUM: ProFrustum = {
  minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 1, maxZ: 2, clipped: false, inFrustum: true, safeMargin: SAFE_MARGIN,
}
const TOOL_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'] as const

function dimensions(aspect: ProAspect): { width: number; height: number } {
  return aspect === '16:9' ? { width: 1280, height: 720 } : { width: 720, height: 1280 }
}

function controlOf(options: ProControl) {
  const active = options.active ?? (() => true)
  const signal = options.signal
  const check = () => {
    if (signal?.aborted) throw new Error('已取消当前操作。')
    if (!active()) throw new Error('项目已切换。')
  }
  check()
  const control: Control = { active, ...(signal ? { signal } : {}) }
  return { check, control, timeoutMs: options.timeoutMs ?? PRO_TIMEOUT_MS }
}

function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  return bytes.length >= magic.length && magic.every((value, index) => bytes[index] === value)
}


async function readBounded(path: string, maxBytes: number, message: string, magic?: readonly number[]): Promise<Uint8Array> {
  const info = await lstat(path)
  const minimum = magic ? magic.length : 1
  if (!info.isFile() || info.size < minimum || info.size > maxBytes) throw new Error(message)
  const bytes = new Uint8Array(await readFile(path))
  if (magic && !hasMagic(bytes, magic)) throw new Error(message)
  return bytes
}

async function verifyPngHeader(path: string): Promise<void> {
  const info = await lstat(path)
  if (!info.isFile() || info.size <= PNG_MAGIC.length || info.size > MAX_PNG_BYTES) {
    throw new Error('PNG 图片为空、过大或不是有效 PNG。')
  }
  const handle = await open(path, 'r')
  try {
    const header = Buffer.alloc(PNG_MAGIC.length)
    const { bytesRead } = await handle.read(header, 0, PNG_MAGIC.length, 0)
    if (bytesRead !== PNG_MAGIC.length || !hasMagic(new Uint8Array(header), PNG_MAGIC)) {
      throw new Error('PNG 图片为空、过大或不是有效 PNG。')
    }
  } finally {
    await handle.close()
  }
}

function cjkFont(): string | null {
  return FONT_CANDIDATES.find(path => existsSync(path)) ?? null
}

function requiredFont(): string {
  const font = cjkFont()
  if (!font) throw new Error('缺少可用的 macOS 中文字体（Hiragino Sans GB / STHeiti）。')
  return font
}

function filterQuote(value: string): string {
  return "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'"
}

function srtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  const ms = totalMs % 1000
  const totalSeconds = Math.floor(totalMs / 1000)
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor(totalSeconds / 60) % 60)}:${pad(totalSeconds % 60)},${pad(ms, 3)}`
}

function fcpxTime(seconds: number): string {
  return `${Math.round(seconds * FPS)}/${FPS}s`
}

function xmlEscape(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function colorHex(value: string): string {
  return value.replace(/^#/, '').toLowerCase()
}

const detailedProbeSchema = z.object({
  streams: z.array(z.object({
    codec_type: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
    channels: z.number().optional(),
    duration: z.string().optional(),
    disposition: z.object({ attached_pic: z.number().optional() }).optional(),
  })),
  format: z.object({ duration: z.string().optional() }),
})

async function probeDetailed(path: string, control: Control) {
  if (!path || !isAbsolute(path)) throw new Error('请重新选择本机素材文件。')
  const info = await lstat(path)
  if (!info.isFile()) throw new Error('请重新选择本机素材文件。')
  const binary = tool('ffprobe')
  const args = ['-v', 'error', ...PRO_ALLOWED, '-show_entries',
    'format=duration:stream=codec_type,width,height,channels,duration:stream_disposition=attached_pic', '-of', 'json', path]
  try {
    const result = await runProcess(binary, args, {
      env: toolEnv(), active: control.active, signal: control.signal, maxBuffer: 2 * 1024 * 1024,
    })
    const parsed = detailedProbeSchema.parse(JSON.parse(result.stdout.toString('utf8')))
    const audioStreams = parsed.streams.filter(stream => stream.codec_type === 'audio')
    const audio = audioStreams[0]
    const video = parsed.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    const duration = Number(audio?.duration ?? parsed.format.duration)
    if ((!audio && !video) || !Number.isFinite(duration) || duration <= 0) throw new Error()
    const audioDuration = Number(audio?.duration)
    const videoDuration = Number(video?.duration)
    return {
      duration, audio: !!audio, video: !!video, channels: audio?.channels ?? 0, audioStreams: audioStreams.length,
      width: video?.width ?? 0, height: video?.height ?? 0,
      ...(Number.isFinite(audioDuration) ? { audioDuration } : {}),
      ...(Number.isFinite(videoDuration) ? { videoDuration } : {}),
    }
  } catch (error) {
    return toolError(error, () => new Error('无法读取素材时长或音视频轨道，请更换本机文件。'))
  }
}

async function runFfmpeg(
  args: string[],
  control: Control,
  options: { cwd?: string; timeoutMs?: number; maxBuffer?: number; failure?: string } = {},
): Promise<{ stdout: Buffer; stderr: Buffer }> {
  const binary = tool('ffmpeg')
  try {
    return await runProcess(binary, [...ffmpeg, ...PRO_ALLOWED, ...args], {
      env: toolEnv(), timeoutMs: options.timeoutMs ?? PRO_TIMEOUT_MS, active: control.active, signal: control.signal,
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
    })
  } catch (error) {
    return toolError(error, () => new Error(options.failure ?? '媒体处理失败，请检查素材、选段与可用空间。'))
  }
}

function buildProbe(info: Awaited<ReturnType<typeof probeDetailed>>, aspect: ProAspect): ProVideoProbe {
  return {
    duration: info.duration, audio: info.audio, video: info.video, channels: info.channels,
    ...(info.audioDuration !== undefined ? { audioDuration: info.audioDuration } : {}),
    ...(info.videoDuration !== undefined ? { videoDuration: info.videoDuration } : {}),
    width: info.width, height: info.height, aspect,
  }
}

// ---------------------------------------------------------------------------
// Environment probe
// ---------------------------------------------------------------------------

const PROBE_SCRIPT = [
  'import bpy, json',
  'out = {"version": bpy.app.version_string, "metalDevices": []}',
  'try:',
  '    out["cyclesAddon"] = "cycles" in bpy.context.preferences.addons',
  '    prefs = bpy.context.preferences.addons["cycles"].preferences',
  '    prefs.compute_device_type = "METAL"',
  '    prefs.get_devices()',
  '    out["metalDevices"] = [d.name for d in prefs.devices if d.type == "METAL"]',
  '    out["devices"] = [[d.name, d.type] for d in prefs.devices]',
  'except Exception as exc:',
  '    out["cyclesError"] = str(exc)',
  'try:',
  '    out["engines"] = list(bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys())',
  'except Exception:',
  '    out["engines"] = []',
  'try:',
  '    bpy.context.scene.render.engine = "BLENDER_EEVEE"',
  '    out["eeveeEngine"] = bpy.context.scene.render.engine',
  'except Exception as exc:',
  '    out["eeveeEngine"] = None',
  '    out["eeveeError"] = str(exc)',
  'print("ALCA_PRO_PROBE " + json.dumps(out))',
].join('\n')

const blenderProbeSchema = z.object({
  version: z.string(),
  metalDevices: z.array(z.string()),
  cyclesAddon: z.boolean().optional(),
  eeveeEngine: z.string().nullable().optional(),
  engines: z.array(z.string()).optional(),
})

function blenderCandidates(): string[] {
  return BLENDER_CANDIDATES.filter(path => existsSync(path))
}

function blenderEnv(dir: string): NodeJS.ProcessEnv {
  return {
    ...toolEnv(),
    BLENDER_USER_CONFIG: join(dir, 'config'),
    BLENDER_USER_SCRIPTS: join(dir, 'scripts'),
    BLENDER_USER_DATAFILES: join(dir, 'data'),
    BLENDER_USER_EXTENSIONS: join(dir, 'extensions'),
  }
}

async function prepareBlenderDirs(dir: string) {
  for (const name of ['config', 'scripts', 'data', 'extensions']) {
    await mkdir(join(dir, name), { recursive: true, mode: 0o700 })
  }
}

async function probeBlender(control: Control): Promise<ProBlenderProbe> {
  const binary = blenderCandidates()[0]
  if (!binary) {
    return {
      installed: false, metalDevices: [], metalAvailable: false, cyclesAvailable: false,
      eeveeEngine: null, eeveeAvailable: false,
    }
  }
  const dir = await tempDir('alca-pro-probe-')
  try {
    await prepareBlenderDirs(dir)
    const scriptPath = join(dir, 'probe.py')
    await writeFile(scriptPath, PROBE_SCRIPT)
    try {
      const result = await runProcess(binary, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', scriptPath], {
        env: blenderEnv(dir), cwd: dir, timeoutMs: 60_000, active: control.active, signal: control.signal,
        maxBuffer: 2 * 1024 * 1024,
      })
      const stdout = result.stdout.toString('utf8')
      const line = stdout.split(/\r?\n/).reverse().find(entry => entry.startsWith('ALCA_PRO_PROBE '))
      if (!line) throw new Error()
      const info = blenderProbeSchema.parse(JSON.parse(line.slice('ALCA_PRO_PROBE '.length)))
      return {
        installed: true, path: binary, version: info.version,
        metalDevices: info.metalDevices, metalAvailable: info.metalDevices.length > 0,
        cyclesAvailable: info.cyclesAddon === true,
        eeveeEngine: info.eeveeEngine ?? null,
        eeveeAvailable: info.eeveeEngine === 'BLENDER_EEVEE',
      }
    } catch (error) {
      if (interrupted(error)) throw error
      return {
        installed: true, path: binary, metalDevices: [], metalAvailable: false, cyclesAvailable: false,
        eeveeEngine: null, eeveeAvailable: false,
        error: '无法读取 Blender 版本或渲染设备；请检查本机 Blender 5.3.1。',
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function probeTool(name: string, control: Control): Promise<ProToolProbe> {
  const path = TOOL_DIRS.map(dir => join(dir, name)).find(candidate => existsSync(candidate))
  if (!path) return { name, installed: false }
  const versionArgs = name === 'ffmpeg' || name === 'ffprobe' ? ['-version'] : ['--version']
  try {
    const result = await runProcess(path, versionArgs, {
      env: toolEnv(), timeoutMs: 6000, active: control.active, signal: control.signal, maxBuffer: 64 * 1024,
    })
    const firstLine = result.stdout.toString('utf8').split(/\r?\n/)[0]?.trim() ?? ''
    const matched = /version\s+(\S+)/i.exec(firstLine)
    const version = matched?.[1] ?? (firstLine ? firstLine.slice(0, 80) : undefined)
    return { name, installed: true, path, ...(version ? { version } : {}) }
  } catch (error) {
    if (interrupted(error)) throw error
    return { name, installed: true, path }
  }
}

/**
 * Read-only probe of local signed apps, CLI tools, Blender Metal/EEVEE capabilities, license registry and T042 blocking status.
 * @param options - Cancellation controls.
 * @returns Probe rows, Blender capability, license registry and honest T042 handoff status.
 */
export async function probeProEnvironment(options: ProControl = {}): Promise<ProEnvironment> {
  const { check, control } = controlOf(options)
  const started = Date.now()
  const labels = ['剪映专业版', 'CapCut', 'Adobe Photoshop', 'Final Cut Pro', 'DaVinci Resolve', 'Adobe Premiere Pro', '预览', 'QuickTime Player']
  const [appRows, toolRows, blender] = await Promise.all([
    Promise.all(labels.map(async (name): Promise<ProAppProbe> => {
      if (process.platform !== 'darwin') return { name, installed: false }
      const path = await editorTarget(name)
      return path ? { name, installed: true, path } : { name, installed: false }
    })),
    Promise.all(['ffmpeg', 'ffprobe', 'whisperkit-cli', 'hyperframes', 'reelcue'].map(name => probeTool(name, control))),
    probeBlender(control),
  ])
  check()
  const apps: ProAppProbe[] = [
    ...appRows,
    { name: 'Blender', installed: blender.installed, ...(blender.path ? { path: blender.path } : {}) },
  ]
  const jianyingInstalled = apps.find(item => item.name === '剪映专业版')?.installed === true
  const photoshopInstalled = apps.find(item => item.name === 'Adobe Photoshop')?.installed === true
  const t042Blocked = !jianyingInstalled || !photoshopInstalled
  const t042Message = t042Blocked
    ? '剪映专业版或 Adobe Photoshop 未安装；M35.1 T042 实机摄影链路仍处于阻塞状态，不伪造连接成功。'
    : '剪映专业版与 Adobe Photoshop 已安装；M35.1 T042 实机摄影链路仍需独立人工核验。'
  return {
    platform: process.platform, apps, tools: toolRows, blender, licenses: PRO_LICENSE_REGISTRY,
    cjkFont: cjkFont(),
    handoff: { jianyingInstalled, photoshopInstalled, t042Blocked, t042Message },
    blocked: t042Blocked,
    elapsedMs: Date.now() - started,
  }
}

// ---------------------------------------------------------------------------
// Non-destructive timeline render
// ---------------------------------------------------------------------------

const timelineClipSchema = z.strictObject({
  path: z.string().min(1).max(4096),
  start: z.number().min(0).refine(Number.isFinite),
  end: z.number().positive().refine(Number.isFinite),
  subtitle: z.string().max(500).optional(),
})

const proTimelineSchema = z.strictObject({
  title: z.string().max(120).optional(),
  aspect: z.enum(['16:9', '9:16']),
  burnSubtitles: z.boolean(),
  clips: z.array(timelineClipSchema).min(1).max(200),
})

type ValidatedTimelineClip = {
  path: string
  start: number
  end: number
  subtitle: string
  info: Awaited<ReturnType<typeof probe>>
}

/**
 * Builds a sequential SRT document from timeline clips with subtitle text.
 * @param clips - Clips in timeline order with source ranges and captions.
 * @returns SRT text; empty when no clip has a caption.
 */
export function buildTimelineSrt(clips: { start: number; end: number; subtitle: string }[]): string {
  const cues: string[] = []
  let cursor = 0
  for (const clip of clips) {
    const length = clip.end - clip.start
    const text = clip.subtitle.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
    if (text) {
      cues.push(`${cues.length + 1}\n${srtTime(cursor)} --> ${srtTime(cursor + length)}\n${text}`)
    }
    cursor += length
  }
  return cues.join('\n\n')
}

export type TimelineFcpxmlClip = {
  path: string
  start: number
  end: number
  info: { duration: number; video: boolean; audio: boolean }
}

/**
 * Builds a minimal FCPXML 1.11 exchange document for the rendered timeline.
 * @param title - Project title.
 * @param aspect - Output aspect driving sequence format dimensions.
 * @param clips - Ordered clips with source metadata.
 * @returns FCPXML text.
 */
export function buildTimelineFcpxml(title: string, aspect: ProAspect, clips: TimelineFcpxmlClip[]): string {
  const { width, height } = dimensions(aspect)
  const assets = new Map<string, string>()
  const assetLines: string[] = []
  for (const clip of clips) {
    if (assets.has(clip.path)) continue
    const ref = 'r' + String(assets.size + 2)
    assets.set(clip.path, ref)
    assetLines.push(`    <asset id="${ref}" name="${xmlEscape(basename(clip.path))}" start="0s" duration="${fcpxTime(clip.info.duration)}" hasVideo="${clip.info.video ? '1' : '0'}" hasAudio="${clip.info.audio ? '1' : '0'}" src="${xmlEscape(pathToFileURL(clip.path).href)}"/>`)
  }
  const spine: string[] = []
  let cursor = 0
  for (const clip of clips) {
    const ref = assets.get(clip.path) ?? 'r2'
    const length = clip.end - clip.start
    spine.push(`            <asset-clip ref="${ref}" offset="${fcpxTime(cursor)}" name="${xmlEscape(basename(clip.path))}" start="${fcpxTime(clip.start)}" duration="${fcpxTime(length)}" tcFormat="NDF"/>`)
    cursor += length
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.11">',
    '  <resources>',
    `    <format id="r1" name="FFVideoFormat${height}p${FPS}" frameDuration="1/${FPS}s" width="${width}" height="${height}"/>`,
    ...assetLines,
    '  </resources>',
    '  <library>',
    '    <event name="Alca 专业续剪">',
    `      <project name="${xmlEscape(title || '专业续剪')}">`,
    `        <sequence format="r1" duration="${fcpxTime(cursor)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    '          <spine>',
    ...spine,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
  ].join('\n')
}

/**
 * Renders an authorized timeline into a 16:9 or 9:16 MP4 with burned-in subtitles and matching SRT/FCPXML.
 * @param spec - Ordered clips in source time, aspect, burn flag and title.
 * @param options - Cancellation controls.
 * @returns Rendered MP4 bytes, SRT, FCPXML and measured probe.
 */
export async function renderProTimeline(spec: ProTimelineSpec, options: ProControl = {}): Promise<ProTimelineResult> {
  const parsed = proTimelineSchema.safeParse(spec)
  if (!parsed.success) throw new Error('专业续剪参数无效。')
  const data = parsed.data
  const { check, control, timeoutMs } = controlOf(options)
  const started = Date.now()
  const { width, height } = dimensions(data.aspect)
  const clips: ValidatedTimelineClip[] = []
  for (const clip of data.clips) {
    if (!isAbsolute(clip.path)) throw new Error('请重新选择本机素材文件。')
    if (clip.end <= clip.start) throw new Error('选段超出原片范围，请调整起止时间。')
    const info = await probe(clip.path, control)
    if (clip.end > info.duration + 1e-6) throw new Error('选段超出原片范围，请调整起止时间。')
    clips.push({ path: clip.path, start: clip.start, end: clip.end, subtitle: clip.subtitle ?? '', info })
    check()
  }
  const font = data.burnSubtitles ? requiredFont() : null
  const dir = await tempDir('alca-pro-')
  try {
    const inputs: string[] = []
    const filters: string[] = []
    let inputIndex = 0
    let cursor = 0
    const subtitleFiles: { file: string; start: number; end: number }[] = []
    for (const [index, clip] of clips.entries()) {
      check()
      const i = String(index)
      const length = clip.end - clip.start
      inputs.push(...PRO_ALLOWED, '-ss', clip.start.toFixed(6), '-i', clip.path)
      const input = String(inputIndex++)
      filters.push(clip.info.video
        ? `[${input}:V:0]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${FPS},format=yuv420p,trim=duration=${length.toFixed(6)},setpts=PTS-STARTPTS[v${i}]`
        : `color=black:size=${width}x${height}:rate=${FPS}:duration=${length.toFixed(6)},setsar=1,format=yuv420p,trim=duration=${length.toFixed(6)},setpts=PTS-STARTPTS[v${i}]`)
      filters.push(clip.info.audio
        ? `[${input}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${length.toFixed(6)},asetpts=PTS-STARTPTS[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${length.toFixed(6)},asetpts=PTS-STARTPTS[a${i}]`)
      const text = clip.subtitle.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
      if (data.burnSubtitles && text) {
        const file = `sub-${i}.txt`
        await writeFile(join(dir, file), text.slice(0, 500), 'utf8')
        subtitleFiles.push({ file, start: cursor, end: cursor + length })
      }
      cursor += length
    }
    const concatInputs = clips.map((_, index) => `[v${index}][a${index}]`).join('')
    filters.push(`${concatInputs}concat=n=${clips.length}:v=1:a=1[vcat][acat]`)
    let videoLabel = 'vcat'
    if (font !== null) {
      const fontSize = Math.max(28, Math.round(Math.min(width, height) * 0.055))
      for (const [index, subtitle] of subtitleFiles.entries()) {
        const label = `vtx${index}`
        filters.push(
          `[${videoLabel}]drawtext=textfile=${subtitle.file}:fontfile=${filterQuote(font)}:fontsize=${fontSize}:fontcolor=white:` +
          'borderw=4:bordercolor=black@0.65:box=1:boxcolor=black@0.4:boxborderw=12:line_spacing=8:' +
          `x=(w-text_w)/2:y=h*0.86-text_h:enable=${filterQuote(`between(t,${subtitle.start.toFixed(3)},${subtitle.end.toFixed(3)})`)}[${label}]`,
        )
        videoLabel = label
      }
    }
    const outName = 'timeline.mp4'
    await runFfmpeg([
      ...inputs,
      '-filter_complex', filters.join(';'),
      '-map', `[${videoLabel}]`, '-map', '[acat]',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outName,
    ], control, { cwd: dir, timeoutMs })
    check()
    const output = await probeDetailed(join(dir, outName), control)
    const expected = clips.reduce((sum, clip) => sum + (clip.end - clip.start), 0)
    const audioDuration = output.audioDuration
    const videoDuration = output.videoDuration
    if (!output.video || !output.audio || audioDuration === undefined || videoDuration === undefined ||
      Math.abs(audioDuration - expected) > 0.1 || Math.abs(videoDuration - expected) > 0.1 ||
      output.width !== width || output.height !== height) {
      throw new Error('导出时长、轨道或分辨率异常，请检查选段。')
    }
    const video = await readBounded(join(dir, outName), MAX_OUTPUT_BYTES, '续剪导出为空或超过 256 MiB，请缩短选段。')
    check()
    const exchange = clips.map(clip => ({ path: clip.path, start: clip.start, end: clip.end, info: clip.info }))
    return {
      video,
      srt: buildTimelineSrt(clips.map(clip => ({ start: clip.start, end: clip.end, subtitle: clip.subtitle }))),
      fcpxml: buildTimelineFcpxml(data.title ?? '', data.aspect, exchange),
      probe: buildProbe(output, data.aspect),
      elapsedMs: Date.now() - started,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// Blender 5.3.1 hero gate and sequence
// ---------------------------------------------------------------------------

const BLENDER_SCENE_SCRIPT = String.raw`
import bpy, json, math, sys, time, traceback
from mathutils import Vector, Euler
from bpy_extras.object_utils import world_to_camera_view

started = time.time()

def hex_linear(color):
    value = color.lstrip('#')
    return tuple((int(value[i:i+2], 16) / 255.0) ** 2.2 for i in (0, 2, 4))

def material(name, base, metallic, roughness, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    if bsdf is None:
        for node in nodes:
            if node.type == 'BSDF_PRINCIPLED':
                bsdf = node
                break
    bsdf.inputs['Base Color'].default_value = (*base, 1.0)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if emission is not None:
        for key in ('Emission Color', 'Emission'):
            if key in bsdf.inputs:
                bsdf.inputs[key].default_value = (*emission, 1.0)
                break
        if 'Emission Strength' in bsdf.inputs:
            bsdf.inputs['Emission Strength'].default_value = strength
    return mat

def add_box(name, dims, location, rotation=(0.0, 0.0, 0.0), bevel=0.05, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    if mat is not None:
        obj.data.materials.append(mat)
    return obj

params = json.load(open(sys.argv[-1], encoding='utf-8'))
accent = hex_linear(params.get('accent', '#38bdf8'))
scale = float(params.get('subjectScale', 1.0))
yaw = math.radians(float(params.get('cameraYawDeg', 25)))
dist = float(params.get('cameraDistance', 10.0))
engine = params.get('engine', 'cycles_metal')
mode = params.get('mode', 'hero')
transparent = bool(params.get('transparentBg', True)) and mode == 'hero'
aspect = params.get('aspect', '16:9')
samples = int(params.get('samples', 12))
frames = int(params.get('frames', 1))
result = {'ok': False}

try:
    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    stone = material('Plinth', (0.045, 0.065, 0.10), 0.55, 0.32)
    card_mat = material('Card', (0.84, 0.89, 0.94), 0.18, 0.22)
    glow = material('Accent', accent, 0.0, 0.25, emission=accent, strength=7.0)
    dark = material('Slot', (0.02, 0.03, 0.05), 0.4, 0.4)

    plinth = add_box('Plinth', (2.9 * scale, 1.95 * scale, 0.40 * scale), (0, 0, 0.20 * scale), bevel=0.075 * scale, mat=stone)
    card_rot = (math.radians(7), 0, math.radians(-14))
    card_center = Vector((0, 0, 2.08 * scale))
    card = add_box('Card', (1.95 * scale, 0.20 * scale, 1.20 * scale), card_center, rotation=card_rot, bevel=0.065 * scale, mat=card_mat)
    rot = Euler(card_rot, 'XYZ').to_matrix()
    bar_center = card_center + rot @ Vector((0, -0.135 * scale, 0.64 * scale))
    bar = add_box('AccentBar', (1.55 * scale, 0.06 * scale, 0.085 * scale), bar_center, rotation=card_rot, bevel=0.02 * scale, mat=glow)
    slot_center = card_center + rot @ Vector((0, -0.115 * scale, -0.18 * scale))
    slot = add_box('SlotBar', (1.15 * scale, 0.045 * scale, 0.16 * scale), slot_center, rotation=card_rot, bevel=0.02 * scale, mat=dark)
    slot2_center = card_center + rot @ Vector((-0.16 * scale, -0.115 * scale, -0.42 * scale))
    slot2 = add_box('SlotBarShort', (0.55 * scale, 0.045 * scale, 0.10 * scale), slot2_center, rotation=card_rot, bevel=0.016 * scale, mat=glow)

    target = bpy.data.objects.new('Target', None)
    scene.collection.objects.link(target)
    target.location = (0, 0, 1.35 * scale)

    def add_light(name, location, energy, size, color):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = energy
        data.color = color
        data.size = size
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = location
        con = obj.constraints.new('TRACK_TO')
        con.target = target
        con.track_axis = 'TRACK_NEGATIVE_Z'
        con.up_axis = 'UP_Y'
        return obj

    add_light('Key', (-5.2, -6.4, 6.8), 950 * scale * scale, 5.5, (1.0, 0.96, 0.9))
    add_light('Fill', (6.0, -4.2, 3.2), 300 * scale * scale, 4.0, (0.78, 0.88, 1.0))
    add_light('Rim', (3.6, 5.8, 5.6), 850 * scale * scale, 3.2, (accent[0] * 0.8 + 0.2, accent[1] * 0.8 + 0.2, accent[2] * 0.8 + 0.25))

    cam_data = bpy.data.cameras.new('Camera')
    cam_data.lens = 42
    cam = bpy.data.objects.new('Camera', cam_data)
    scene.collection.objects.link(cam)
    cam.location = (math.sin(yaw) * dist, -math.cos(yaw) * dist, 3.0)
    con = cam.constraints.new('TRACK_TO')
    con.target = target
    con.track_axis = 'TRACK_NEGATIVE_Z'
    con.up_axis = 'UP_Y'
    scene.camera = cam

    world = scene.world
    if world is None:
        world = bpy.data.worlds.new('World')
        scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg is not None:
        bg.inputs[0].default_value = (0.012, 0.018, 0.032, 1.0)
        bg.inputs[1].default_value = 0.55

    width, height = (1280, 720) if aspect == '16:9' else (720, 1280)
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    scene.render.film_transparent = transparent
    scene.render.fps = 25

    render_device = 'EEVEE'
    if engine == 'cycles_metal':
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        metal = [d for d in prefs.devices if d.type == 'METAL']
        if not metal:
            result = {'ok': False, 'code': 'no_metal_device', 'message': '本机 Blender 没有可用的 METAL GPU 设备。'}
            raise SystemExit(0)
        for d in prefs.devices:
            d.use = (d.type == 'METAL')
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'GPU'
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 4
        scene.cycles.transmission_bounces = 2
        scene.cycles.transparent_max_bounces = 4
        render_device = 'CYCLES_METAL'
    elif engine == 'eevee':
        scene.render.engine = 'BLENDER_EEVEE'
        if hasattr(scene, 'eevee') and hasattr(scene.eevee, 'taa_render_samples'):
            scene.eevee.taa_render_samples = max(16, samples * 2)
        render_device = 'EEVEE'
    else:
        result = {'ok': False, 'code': 'bad_engine', 'message': '不支持的渲染引擎。'}
        raise SystemExit(0)

    hero_objects = [plinth, card, bar, slot, slot2]

    def project_bounds():
        bpy.context.view_layer.update()
        project = []
        for obj in hero_objects:
            for corner in obj.bound_box:
                co = world_to_camera_view(scene, cam, obj.matrix_world @ Vector(corner))
                project.append((co.x, co.y, co.z))
        return {
            'minX': min(p[0] for p in project), 'maxX': max(p[0] for p in project),
            'minY': min(p[1] for p in project), 'maxY': max(p[1] for p in project),
            'minZ': min(p[2] for p in project), 'maxZ': max(p[2] for p in project),
        }

    def with_flags(bounds):
        clipped = bool(
            bounds['minX'] < 0.04 or bounds['maxX'] > 0.96 or
            bounds['minY'] < 0.04 or bounds['maxY'] > 0.96 or bounds['minZ'] <= 0
        )
        return {
            'minX': round(bounds['minX'], 4), 'maxX': round(bounds['maxX'], 4),
            'minY': round(bounds['minY'], 4), 'maxY': round(bounds['maxY'], 4),
            'minZ': round(bounds['minZ'], 4), 'maxZ': round(bounds['maxZ'], 4),
            'clipped': clipped, 'inFrustum': not clipped, 'safeMargin': 0.04,
        }

    if mode == 'sequence':
        aggregate = None
        for index in range(frames):
            progress = index / max(1, frames - 1)
            frame_yaw = yaw + math.radians(40.0) * (progress - 0.5)
            frame_dist = dist * (1.0 - 0.10 * progress)
            cam.location = (math.sin(frame_yaw) * frame_dist, -math.cos(frame_yaw) * frame_dist, 3.0)
            bounds = project_bounds()
            if aggregate is None:
                aggregate = bounds
            else:
                for key in ('minX', 'minY', 'minZ'):
                    aggregate[key] = min(aggregate[key], bounds[key])
                for key in ('maxX', 'maxY', 'maxZ'):
                    aggregate[key] = max(aggregate[key], bounds[key])
            scene.render.filepath = params['frame_pattern'] % index
            bpy.ops.render.render(write_still=True)
        frustum = with_flags(aggregate)
    else:
        bpy.context.view_layer.update()
        scene.frame_set(1)
        frustum = with_flags(project_bounds())
        scene['alca_title'] = params.get('title', '')
        bpy.ops.wm.save_as_mainfile(filepath=params['blend_path'])
        scene.render.filepath = params['png_path']
        bpy.ops.render.render(write_still=True)

    result = {
        'ok': True,
        'blenderVersion': bpy.app.version_string,
        'renderDevice': render_device,
        'frustum': frustum,
        'textMode': 'geometric_badge',
        'elapsedMs': int((time.time() - started) * 1000),
    }
except SystemExit:
    pass
except Exception as exc:
    result = {'ok': False, 'code': 'exception', 'message': str(exc), 'trace': traceback.format_exc()[-1500:]}

with open(params['result_path'], 'w', encoding='utf-8') as handle:
    json.dump(result, handle)
`

const blenderResultSchema = z.object({
  ok: z.boolean(),
  code: z.string().optional(),
  message: z.string().optional(),
  blenderVersion: z.string().optional(),
  renderDevice: z.string().optional(),
  textMode: z.string().optional(),
  frustum: z.object({
    minX: z.number(), maxX: z.number(), minY: z.number(), maxY: z.number(),
    minZ: z.number(), maxZ: z.number(), clipped: z.boolean(), inFrustum: z.boolean(), safeMargin: z.number(),
  }).optional(),
})

const blenderBaseSchema = {
  aspect: z.enum(['16:9', '9:16']),
  transparentBg: z.boolean().optional(),
  engine: z.enum(['cycles_metal', 'eevee']).optional(),
  cameraYawDeg: z.number().min(-180).max(180).refine(Number.isFinite).optional(),
  cameraDistance: z.number().min(2).max(24).refine(Number.isFinite).optional(),
  subjectScale: z.number().min(0.5).max(2).refine(Number.isFinite).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  title: z.string().max(80).optional(),
  samples: z.number().int().min(4).max(32).optional(),
}

const blenderHeroSchema = z.strictObject(blenderBaseSchema)

const blenderSequenceSchema = z.strictObject({
  ...blenderBaseSchema,
  heroApproved: z.boolean(),
  frames: z.number().int().min(MIN_FRAMES).max(MAX_FRAMES).optional(),
})

type BlenderParams = {
  mode: 'hero' | 'sequence'
  aspect: ProAspect
  transparentBg: boolean
  engine: ProBlenderEngine
  cameraYawDeg: number
  cameraDistance: number
  subjectScale: number
  accent: string
  title: string
  samples: number
  frames: number
  blend_path?: string
  png_path?: string
  frame_pattern?: string
  result_path: string
}

async function runBlender(binary: string, dir: string, combined: BlenderParams, control: Control, timeoutMs: number) {
  await prepareBlenderDirs(dir)
  const scriptPath = join(dir, 'scene.py')
  const paramsPath = join(dir, 'params.json')
  await writeFile(scriptPath, BLENDER_SCENE_SCRIPT, 'utf8')
  await writeFile(paramsPath, JSON.stringify(combined), 'utf8')
  try {
    return await runProcess(binary, [
      '-b', '--factory-startup', '--python-exit-code', '1', '--python', scriptPath, '--', paramsPath,
    ], {
      env: blenderEnv(dir), cwd: dir, timeoutMs, active: control.active, signal: control.signal,
      maxBuffer: 4 * 1024 * 1024,
    })
  } catch (error) {
    return toolError(error, () => new Error('Blender 渲染失败，请检查本机 Blender 5.3.1、METAL 设备与可用空间。'))
  }
}

async function readBlenderResult(path: string) {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch {
    throw new Error('Blender 渲染未产生结果，请检查本机 Blender 版本与渲染引擎。')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Blender 渲染结果损坏，请重试。')
  }
  const result = blenderResultSchema.safeParse(parsed)
  if (!result.success) throw new Error('Blender 渲染结果损坏，请重试。')
  return result.data
}

function blenderFailure(result: z.infer<typeof blenderResultSchema>): string {
  if (result.code === 'no_metal_device') return '本机 Blender 没有可用的 METAL GPU 设备；已按规格拒绝退回 CPU。'
  if (result.code === 'bad_engine') return 'Blender 渲染引擎无效。'
  return 'Blender 场景渲染失败，请检查本机 Blender 5.3.1。'
}

function baseBlenderParams(spec: ProBlenderHeroSpec, dir: string): BlenderParams {
  return {
    mode: 'hero',
    aspect: spec.aspect,
    transparentBg: spec.transparentBg ?? true,
    engine: spec.engine ?? 'cycles_metal',
    cameraYawDeg: spec.cameraYawDeg ?? 25,
    cameraDistance: spec.cameraDistance ?? 10,
    subjectScale: spec.subjectScale ?? 1,
    accent: spec.accent ?? '#38bdf8',
    title: spec.title ?? '',
    samples: spec.samples ?? 12,
    frames: 1,
    result_path: join(dir, 'result.json'),
  }
}

/**
 * Renders one Blender 5.3.1 hero still on CYCLES METAL GPU (or BLENDER_EEVEE), saves a `.blend` checkpoint
 * and measures the 8-corner bounding-box frustum verdict.
 * @param spec - Validated scene and renderer parameters.
 * @param options - Cancellation controls.
 * @returns RGBA/PNG bytes, `.blend` bytes, render device, version, frustum and timing.
 */
export async function renderBlenderHero(spec: ProBlenderHeroSpec, options: ProControl = {}): Promise<ProBlenderHeroResult> {
  const parsed = blenderHeroSchema.safeParse(spec)
  if (!parsed.success) throw new Error('Blender 定妆参数无效。')
  const { check, control } = controlOf(options)
  const binary = blenderCandidates()[0]
  if (!binary) throw new Error('找不到本机 Blender，请安装 Blender 5.3.1。')
  const dir = await tempDir('alca-pro-')
  try {
    const params = baseBlenderParams(parsed.data, dir)
    params.blend_path = join(dir, 'hero.blend')
    params.png_path = join(dir, 'hero.png')
    check()
    const started = Date.now()
    await runBlender(binary, dir, params, control, options.timeoutMs ?? 180_000)
    check()
    const result = await readBlenderResult(params.result_path)
    if (!result.ok) throw new Error(blenderFailure(result))
    if (!result.frustum || !result.renderDevice) throw new Error('Blender 渲染结果不完整，请重试。')
    const heroPng = await readBounded(join(dir, 'hero.png'), 32 * 1024 * 1024, 'Blender 定妆 PNG 为空或超过 32 MiB。', PNG_MAGIC)
    const blendBytes = await readBounded(params.blend_path, MAX_BLEND_BYTES, 'Blender 检查点为空或超过 64 MiB。')
    return {
      heroPng, blendBytes,
      blenderVersion: result.blenderVersion ?? 'unknown',
      renderDevice: result.renderDevice,
      frustum: result.frustum,
      elapsedMs: Date.now() - started,
      textMode: result.textMode ?? 'geometric_badge',
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Renders a 4 to 24 frame orbit/push-in sequence at 12 fps after the hero gate has been explicitly approved.
 * @param spec - Scene parameters plus `heroApproved: true` and optional frame count.
 * @param options - Cancellation controls.
 * @returns Encoded MP4 bytes with frame count, fps, render device and elapsed time.
 */
export async function renderBlenderSequence(spec: ProBlenderSequenceSpec, options: ProControl = {}): Promise<ProBlenderSequenceResult> {
  const parsed = blenderSequenceSchema.safeParse(spec)
  if (!parsed.success) throw new Error('Blender 序列参数无效。')
  if (!parsed.data.heroApproved) {
    throw new Error('请先通过单帧定妆门禁（heroApproved: true）再渲染短序列。')
  }
  const { check, control, timeoutMs } = controlOf(options)
  const binary = blenderCandidates()[0]
  if (!binary) throw new Error('找不到本机 Blender，请安装 Blender 5.3.1。')
  const frames = parsed.data.frames ?? 8
  const dir = await tempDir('alca-pro-')
  try {
    const params = baseBlenderParams(parsed.data, dir)
    params.mode = 'sequence'
    params.frames = frames
    params.samples = parsed.data.samples ?? 8
    params.transparentBg = false
    params.blend_path = join(dir, 'sequence.blend')
    params.frame_pattern = join(dir, 'frame-%03d.png')
    check()
    const started = Date.now()
    const renderTimeout = options.timeoutMs ?? Math.min(600_000, Math.max(120_000, frames * 20_000 + 60_000))
    await runBlender(binary, dir, params, control, renderTimeout)
    check()
    const result = await readBlenderResult(params.result_path)
    if (!result.ok) throw new Error(blenderFailure(result))
    for (let index = 0; index < frames; index++) {
      const framePath = join(dir, `frame-${String(index).padStart(3, '0')}.png`)
      await verifyPngHeader(framePath)
      check()
    }
    const outName = 'sequence.mp4'
    await runFfmpeg([
      '-framerate', String(SEQUENCE_FPS), '-i', 'frame-%03d.png',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outName,
    ], control, { cwd: dir, timeoutMs })
    check()
    const output = await probeDetailed(join(dir, outName), control)
    const expected = frames / SEQUENCE_FPS
    if (!output.video || output.videoDuration === undefined || Math.abs(output.videoDuration - expected) > 0.15) {
      throw new Error('Blender 序列编码异常，请重试。')
    }
    const video = await readBounded(join(dir, outName), MAX_OUTPUT_BYTES, 'Blender 序列为空或超过 256 MiB。')
    check()
    return {
      video, frames, fps: SEQUENCE_FPS,
      renderDevice: result.renderDevice ?? 'CYCLES_METAL',
      blenderVersion: result.blenderVersion ?? 'unknown',
      elapsedMs: Date.now() - started,
      frustum: result.frustum ?? EMPTY_FRUSTUM,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// Three-layer sandwich code video
// ---------------------------------------------------------------------------

const codeLayerSchema = z.strictObject({
  id: z.string().max(64),
  tag: z.string().max(32).optional(),
  role: z.string().max(32).optional(),
  animations: z.array(z.strictObject({ property: z.string().max(64) })).max(32).optional(),
  blur: z.strictObject({
    fullScreen: z.boolean().optional(),
    dynamic: z.boolean().optional(),
    prerendered: z.boolean().optional(),
  }).optional(),
})

const codeHeadlineSchema = z.strictObject({
  text: z.string().max(600),
  position: z.enum(['center', 'bottom', 'top']).optional(),
  startSec: z.number().min(0).max(600).refine(Number.isFinite).optional(),
  endSec: z.number().min(0).max(600).refine(Number.isFinite).optional(),
  fontSizePx: z.number().int().min(24).max(180).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})

const codeForegroundSchema = z.strictObject({
  path: z.string().min(1).max(4096),
  keyColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  similarity: z.number().min(0).max(1).refine(Number.isFinite).optional(),
  blend: z.number().min(0).max(1).refine(Number.isFinite).optional(),
})

const codeHeroImageSchema = z.union([
  z.strictObject({ path: z.string().min(1).max(4096) }),
  z.object({ bytes: z.instanceof(Uint8Array) }),
])

const proCodeVideoSchema = z.strictObject({
  aspect: z.enum(['16:9', '9:16']),
  layers: z.array(codeLayerSchema).max(64),
  plate: z.strictObject({ path: z.string().min(1).max(4096) }),
  headline: codeHeadlineSchema.optional(),
  heroPng: codeHeroImageSchema.optional(),
  hero: z.strictObject({
    widthPct: z.number().min(10).max(100).refine(Number.isFinite).optional(),
    xPct: z.number().min(0).max(100).refine(Number.isFinite).optional(),
    yPct: z.number().min(0).max(100).refine(Number.isFinite).optional(),
  }).optional(),
  foreground: codeForegroundSchema.optional(),
})

/**
 * Deterministic code-video precheck: unique layer ids, transform/opacity-only animation,
 * at most 6 layers and no dynamic full-screen blur without pre-render.
 * @param layers - Declarative layer list.
 * @returns Precheck verdict with localized errors and per-rule checks.
 */
export function lintProCodeLayers(layers: ProCodeLayerInput[]): ProCodeLint {
  const list = Array.isArray(layers) ? layers : []
  const errors: { code: string; message: string }[] = []
  const tooMany = list.length > MAX_LAYERS
  if (tooMany) errors.push({ code: 'too_many_layers', message: `代码剪辑最多允许 ${MAX_LAYERS} 层，当前 ${list.length} 层。` })
  const seen = new Set<string>()
  const duplicates: string[] = []
  let hasEmptyId = false
  for (const layer of list) {
    const id = typeof layer.id === 'string' ? layer.id.trim() : ''
    if (!id) { hasEmptyId = true; continue }
    if (seen.has(id)) {
      if (!duplicates.includes(id)) duplicates.push(id)
    } else {
      seen.add(id)
    }
  }
  if (hasEmptyId) errors.push({ code: 'invalid_id', message: '代码剪辑层 ID 不能为空。' })
  for (const id of duplicates) errors.push({ code: 'duplicate_id', message: `代码剪辑存在重复的层或视频 ID：${id}。` })
  const badAnimations: string[] = []
  for (const layer of list) {
    for (const animation of layer.animations ?? []) {
      const property = typeof animation.property === 'string' ? animation.property.trim() : ''
      if (property !== 'transform' && property !== 'opacity') {
        const label = property || '（空）'
        if (!badAnimations.includes(label)) badAnimations.push(label)
      }
    }
  }
  for (const property of badAnimations) {
    errors.push({ code: 'layout_animation', message: `只允许对 transform 或 opacity 做动画，拒绝布局属性动画：${property}。` })
  }
  const dynamicBlur = list.some(layer => layer.blur?.fullScreen === true && layer.blur.dynamic === true && layer.blur.prerendered !== true)
  if (dynamicBlur) errors.push({ code: 'dynamic_fullscreen_blur', message: '拒绝未预渲的动态全屏模糊，请改用预渲染底板或静态模糊。' })
  const checks = [
    { id: 'layers_limit', ok: !tooMany, message: tooMany ? `超过 ${MAX_LAYERS} 层（当前 ${list.length} 层）` : `层数 ${list.length} ≤ ${MAX_LAYERS}` },
    { id: 'unique_ids', ok: duplicates.length === 0 && !hasEmptyId, message: duplicates.length === 0 && !hasEmptyId ? '层与视频 ID 唯一' : `存在重复或空 ID：${[...duplicates, ...(hasEmptyId ? ['（空）'] : [])].join('、')}` },
    { id: 'animation_properties', ok: badAnimations.length === 0, message: badAnimations.length === 0 ? '仅使用 transform/opacity 动画' : '存在不允许的动画属性：' + badAnimations.join('、') },
    { id: 'static_blur', ok: !dynamicBlur, message: dynamicBlur ? '存在未预渲的动态全屏模糊' : '无未预渲动态全屏模糊' },
  ]
  return { ok: errors.length === 0, layers: list.length, allowedAnimations: ['transform', 'opacity'], errors, checks }
}

function escapeDrawtext(value: string): string {
  return value.replaceAll('\0', '')
}

/**
 * Renders a three-layer code video from an authorized plate, CJK headline drawtext, optional RGBA Blender PNG
 * and optional green-screen foreground keyed with chromakey/despill while keeping plate audio at zero offset.
 * @param spec - Plate, layers, headline, hero PNG and foreground specification.
 * @param options - Cancellation controls.
 * @returns MP4 bytes, deterministic precheck result and measured probe.
 */
export async function renderCodeVideo(spec: ProCodeVideoSpec, options: ProControl = {}): Promise<ProCodeVideoResult> {
  const parsed = proCodeVideoSchema.safeParse(spec)
  if (!parsed.success) throw new Error('代码剪辑参数无效。')
  const data = parsed.data
  const lint = lintProCodeLayers(data.layers)
  if (!lint.ok) throw new Error(lint.errors[0]?.message ?? '代码剪辑预检未通过。')
  const { check, control, timeoutMs } = controlOf(options)
  const { width, height } = dimensions(data.aspect)
  if (!isAbsolute(data.plate.path)) throw new Error('请重新选择本机底板视频。')
  const plateInfo = await probeDetailed(data.plate.path, control)
  if (!plateInfo.video) throw new Error('底板素材没有画面，请选择视频。')
  check()
  let foregroundInfo: Awaited<ReturnType<typeof probeDetailed>> | undefined
  if (data.foreground) {
    if (!isAbsolute(data.foreground.path)) throw new Error('请重新选择本机前景视频。')
    foregroundInfo = await probeDetailed(data.foreground.path, control)
    if (!foregroundInfo.video) throw new Error('前景素材没有画面，请选择绿幕视频。')
    check()
  }
  let heroSource: { path: string } | { bytes: Uint8Array } | undefined
  if (data.heroPng) {
    if ('bytes' in data.heroPng) {
      const bytes = data.heroPng.bytes
      const invalidBytes = !(bytes instanceof Uint8Array) || bytes.length <= PNG_MAGIC.length ||
        bytes.length > MAX_PNG_BYTES || !hasMagic(bytes, PNG_MAGIC)
      if (invalidBytes) throw new Error('Blender 定妆 PNG 为空、过大或不是有效 PNG。')
      heroSource = { bytes }
    } else {
      if (!isAbsolute(data.heroPng.path)) throw new Error('请重新选择本机 PNG 图片。')
      await verifyPngHeader(data.heroPng.path)
      heroSource = { path: data.heroPng.path }
    }
    check()
  }
  const font = data.headline && escapeDrawtext(data.headline.text).trim() ? requiredFont() : null
  const dir = await tempDir('alca-pro-')
  try {
    let heroPath: string | undefined
    if (heroSource) {
      if ('bytes' in heroSource) {
        heroPath = join(dir, 'hero.png')
        await writeFile(heroPath, heroSource.bytes)
      } else {
        heroPath = heroSource.path
      }
    }
    const inputs: string[] = [...PRO_ALLOWED, '-i', data.plate.path]
    let nextInput = 1
    let heroInput: number | undefined
    if (heroPath) {
      inputs.push(...PRO_ALLOWED, '-i', heroPath)
      heroInput = nextInput++
    }
    let fgInput: number | undefined
    if (data.foreground) {
      inputs.push(...PRO_ALLOWED, '-i', data.foreground.path)
      fgInput = nextInput++
    }
    const filters: string[] = []
    filters.push(`[0:V:0]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${FPS},format=yuv420p[plate]`)
    let videoLabel = 'plate'
    if (heroInput !== undefined) {
      const heroWidth = Math.max(32, Math.round(width * (data.hero?.widthPct ?? 42) / 100))
      const xFactor = ((data.hero?.xPct ?? 50) / 100).toFixed(4)
      const yFactor = ((data.hero?.yPct ?? 32) / 100).toFixed(4)
      filters.push(`[${heroInput}:V:0]scale=${heroWidth}:-2[heroScaled]`)
      filters.push(`[${videoLabel}][heroScaled]overlay=x='(W-w)*${xFactor}':y='(H-h)*${yFactor}':format=auto[heroComposed]`)
      videoLabel = 'heroComposed'
    }
    if (data.headline && font !== null) {
      const text = escapeDrawtext(data.headline.text).trim()
      if (text) {
        const file = 'headline.txt'
        await writeFile(join(dir, file), text, 'utf8')
        const start = Math.max(0, Math.min(data.headline.startSec ?? 0, plateInfo.duration))
        const end = Math.max(start, Math.min(data.headline.endSec ?? plateInfo.duration, plateInfo.duration))
        const fontSize = data.headline.fontSizePx ?? Math.max(36, Math.round(Math.min(width, height) * 0.075))
        const position = data.headline.position ?? 'center'
        const x = '(w-text_w)/2'
        const y = position === 'bottom' ? 'h*0.74' : position === 'top' ? 'h*0.1' : '(h-text_h)/2'
        const fadeIn = 0.4
        const fadeOut = 0.5
        const alpha = `max(0,min(1,if(lt(t,${(start + fadeIn).toFixed(3)}),(t-${start.toFixed(3)})/${fadeIn.toFixed(3)},if(gt(t,${(end - fadeOut).toFixed(3)}),(${end.toFixed(3)}-t)/${fadeOut.toFixed(3)},1))))`
        filters.push(
          `[${videoLabel}]drawtext=textfile=${file}:fontfile=${filterQuote(font)}:fontsize=${fontSize}:` +
          `fontcolor=0x${colorHex(data.headline.color ?? '#ffffff')}:borderw=${Math.max(2, Math.round(fontSize * 0.06))}:` +
          `bordercolor=black@0.6:box=1:boxcolor=black@0.38:boxborderw=${Math.max(8, Math.round(fontSize * 0.22))}:` +
          `x=${x}:y=${y}:alpha=${filterQuote(alpha)}:` +
          `enable=${filterQuote(`between(t,${start.toFixed(3)},${end.toFixed(3)})`)}[headlineComposed]`,
        )
        videoLabel = 'headlineComposed'
      }
    }
    if (fgInput !== undefined && data.foreground) {
      const keyHex = colorHex(data.foreground.keyColor ?? '#00ff00')
      const r = parseInt(keyHex.slice(0, 2), 16)
      const g = parseInt(keyHex.slice(2, 4), 16)
      const b = parseInt(keyHex.slice(4, 6), 16)
      const despill = g > r && g > b ? ',despill=type=green' : b > g && b > r ? ',despill=type=blue' : ''
      const similarity = (data.foreground.similarity ?? 0.12).toFixed(3)
      const blend = (data.foreground.blend ?? 0.08).toFixed(3)
      filters.push(
        `[${fgInput}:V:0]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},` +
        `fps=${FPS},chromakey=0x${keyHex}:${similarity}:${blend}${despill}[foregroundKeyed]`,
      )
      filters.push(`[${videoLabel}][foregroundKeyed]overlay=0:0:eof_action=pass:format=auto[foregroundComposed]`)
      videoLabel = 'foregroundComposed'
    }
    const outName = 'code.mp4'
    const args = [
      ...inputs,
      '-filter_complex', filters.join(';'),
      '-map', `[${videoLabel}]`,
      ...(plateInfo.audio ? ['-map', '0:a:0'] : []),
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      ...(plateInfo.audio ? ['-c:a', 'aac', '-b:a', '192k'] : []),
      '-movflags', '+faststart', outName,
    ]
    check()
    await runFfmpeg(args, control, { cwd: dir, timeoutMs })
    check()
    const output = await probeDetailed(join(dir, outName), control)
    const audioDrift = plateInfo.audio && output.audio &&
      output.audioDuration !== undefined && Math.abs(output.audioDuration - plateInfo.duration) <= 0.1
    if (!output.video || output.videoDuration === undefined || output.width !== width || output.height !== height ||
      Math.abs(output.videoDuration - plateInfo.duration) > 0.1 ||
      (plateInfo.audio && !audioDrift)) {
      throw new Error('代码剪辑导出时长、轨道或分辨率异常，请检查底板与前景素材。')
    }
    const video = await readBounded(join(dir, outName), MAX_OUTPUT_BYTES, '代码剪辑为空或超过 256 MiB，请缩短底板。')
    check()
    return { video, lint, probe: buildProbe(output, data.aspect) }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
