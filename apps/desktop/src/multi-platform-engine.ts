import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readFile, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import {
  allowed, ffmpeg, probe, runProcess, tempDir, tool, toolEnv, toolError, type Control,
} from './event-engine.ts'

/** Platforms that accept native derived editions and parameterized video variants. */
export const MULTI_PLATFORMS = ['小红书', '抖音', '公众号', '视频号', '哔哩哔哩', 'X 英文', '广播'] as const

/** One supported delivery platform. */
export type MultiPlatform = typeof MULTI_PLATFORMS[number]

/** Output aspect ratio shared with the professional handoff renders. */
export type MultiAspect = '16:9' | '9:16'

/** Text variables burned into one parameterized variant. */
export type MultiVariantVariables = { title: string; badge: string; hook: string; cta: string }

/** One parameterized variant row rendered into its own MP4. */
export type MultiVariantRowInput = {
  rowId: string
  platform: MultiPlatform
  accountId: string
  aspect: MultiAspect
  variables: MultiVariantVariables
  burnOverlay?: boolean | undefined
}

/** Source clip range shared by every variant in one batch. */
export type MultiSourceClip = { path: string; start: number; end: number }

/** Input for `renderParameterizedVariants`. */
export type MultiRenderSpec = {
  masterHash: string
  sourceClip: MultiSourceClip
  rows: MultiVariantRowInput[]
}

/** Measured probe for one rendered variant MP4. */
export type MultiVariantProbe = {
  width: number
  height: number
  videoDuration: number
  audioDuration: number | null
  hasAudio: boolean
}

/** Path-free composition variables exported for one rendered variant. */
export type MultiCompositionVariables = {
  masterHash: string
  rowId: string
  platform: MultiPlatform
  accountId: string
  aspect: MultiAspect
  variables: MultiVariantVariables
  burnOverlay: boolean
}

/** One rendered parameterized variant with real hash, probe and sanitized variables. */
export type MultiVariantResult = {
  rowId: string
  platform: MultiPlatform
  accountId: string
  aspect: MultiAspect
  video: Uint8Array
  sha256: string
  probe: MultiVariantProbe
  compositionVariables: MultiCompositionVariables
}

/** Batch render result with per-row variants and a path-free manifest. */
export type MultiRenderResult = {
  variants: MultiVariantResult[]
  manifestJson: string
  elapsedMs: number
}

/** Kernel-level output ceiling for one variant MP4. */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

/** Font lookup matching the M44 professional handoff fallback. */
const FONT_CANDIDATES = ['/System/Library/Fonts/Hiragino Sans GB.ttc', '/System/Library/Fonts/STHeiti Medium.ttc'] as const

/** Batch-wide render ceiling. */
const MULTI_TIMEOUT_MS = 7_200_000

const variableSchema = z.strictObject({
  title: z.string().max(400),
  badge: z.string().max(80),
  hook: z.string().max(400),
  cta: z.string().max(200),
})

const rowSchema = z.strictObject({
  rowId: z.string().min(1).max(64),
  platform: z.enum(MULTI_PLATFORMS),
  accountId: z.string().min(1).max(64),
  aspect: z.enum(['16:9', '9:16']),
  variables: variableSchema,
  burnOverlay: z.boolean().optional(),
})

const sourceClipSchema = z.strictObject({
  path: z.string().min(1).max(4096),
  start: z.number().min(0).max(100_000_000).refine(Number.isFinite),
  end: z.number().positive().max(100_000_000).refine(Number.isFinite),
}).refine(clip => clip.end > clip.start)

const multiRenderSchema = z.strictObject({
  masterHash: z.string().min(1).max(128),
  sourceClip: sourceClipSchema,
  rows: z.array(rowSchema).min(1).max(8),
})

const detailedProbeSchema = z.object({
  streams: z.array(z.object({
    codec_type: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
    disposition: z.object({ attached_pic: z.number().optional() }).optional(),
  })),
  format: z.object({ duration: z.string().optional() }),
})

/** Cancellation and timeout controls for parameterized variant rendering. */
export type MultiControl = {
  active?: (() => boolean) | undefined
  signal?: AbortSignal | undefined
  timeoutMs?: number | undefined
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

function variantDimensions(aspect: MultiAspect): { width: number; height: number } {
  return aspect === '16:9' ? { width: 1280, height: 720 } : { width: 720, height: 1280 }
}

function cleanOverlayText(value: string): string {
  return value.replaceAll('\0', '').replace(/\r\n?|\n/g, ' ').trim().slice(0, 400)
}

async function probeDimensions(path: string, control: Control): Promise<{ width: number; height: number }> {
  const binary = tool('ffprobe')
  const args = ['-v', 'error', ...allowed, '-show_entries',
    'format=duration:stream=codec_type,width,height,duration:stream_disposition=attached_pic', '-of', 'json', path]
  try {
    const result = await runProcess(binary, args, {
      env: toolEnv(), active: control.active, signal: control.signal, maxBuffer: 2 * 1024 * 1024,
    })
    const parsed = detailedProbeSchema.parse(JSON.parse(result.stdout.toString('utf8')))
    const video = parsed.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    return { width: video?.width ?? 0, height: video?.height ?? 0 }
  } catch (error) {
    return toolError(error, () => new Error('无法读取变体成片分辨率，请重试。'))
  }
}

async function runFfmpeg(args: string[], control: Control, cwd: string, timeoutMs: number) {
  const binary = tool('ffmpeg')
  try {
    return await runProcess(binary, [...ffmpeg, ...args], {
      env: toolEnv(), cwd, timeoutMs, active: control.active, signal: control.signal,
    })
  } catch (error) {
    return toolError(error, () => new Error('多端变体渲染失败，请检查原片、选段与可用空间。'))
  }
}

type OverlaySpec = { key: string; text: string; x: string; y: string; fontSize: number }

function overlaySpecs(row: MultiVariantRowInput, width: number, height: number): OverlaySpec[] {
  const short = Math.min(width, height)
  const title = cleanOverlayText(row.variables.title)
  const badge = cleanOverlayText(row.variables.badge)
  const hook = cleanOverlayText(row.variables.hook)
  const cta = cleanOverlayText(row.variables.cta)
  const list: OverlaySpec[] = []
  if (badge) {
    list.push({ key: 'badge', text: badge, x: '28', y: '28', fontSize: Math.max(20, Math.round(short * 0.032)) })
  }
  if (title) {
    list.push({ key: 'title', text: title, x: '(w-text_w)/2', y: 'h*0.14', fontSize: Math.max(30, Math.round(short * 0.062)) })
  }
  if (hook) {
    list.push({ key: 'hook', text: hook, x: '(w-text_w)/2', y: 'h*0.27', fontSize: Math.max(24, Math.round(short * 0.044)) })
  }
  if (cta) {
    list.push({ key: 'cta', text: cta, x: '(w-text_w)/2', y: 'h*0.86-text_h', fontSize: Math.max(24, Math.round(short * 0.044)) })
  }
  return list
}

/**
 * Renders each parameterized variant row into its own MP4 inside one private temp directory.
 * Input selection keeps the M42 `-ss <start> -i` + `atrim=duration=<len>,asetpts=PTS-STARTPTS` audio rule,
 * scales/crops to 1280×720 or 720×1280 and burns textfile drawtext overlays with `borderw=2`.
 * @param spec - Master hash, source clip range and 1–8 validated variant rows.
 * @param options - Cancellation and timeout controls.
 * @returns Per-row MP4 bytes, real SHA-256, probe metrics and a path-free manifest.
 */
export async function renderParameterizedVariants(
  spec: MultiRenderSpec,
  options: MultiControl = {},
): Promise<MultiRenderResult> {
  const started = Date.now()
  const parsed = multiRenderSchema.safeParse(spec)
  if (!parsed.success) throw new Error('多端变体参数无效：请检查画幅、平台与字段。')
  const data = parsed.data
  const active = options.active ?? (() => true)
  const signal = options.signal
  const check = () => {
    if (signal?.aborted) throw new Error('已取消当前操作。')
    if (!active()) throw new Error('项目已切换。')
  }
  check()
  const timeoutMs = options.timeoutMs ?? MULTI_TIMEOUT_MS
  const seenRowIds = new Set<string>()
  const seenTuples = new Set<string>()
  for (const row of data.rows) {
    if (!row.rowId.trim()) throw new Error('变体行缺少 rowId。')
    if (!row.accountId.trim()) throw new Error('变体行缺少 accountId。')
    if (!row.variables.title.trim()) throw new Error('变体行缺少标题。')
    if (seenRowIds.has(row.rowId)) throw new Error('变体行存在重复的 rowId：' + row.rowId + '。')
    seenRowIds.add(row.rowId)
    const tuple = JSON.stringify([row.platform, row.accountId, row.rowId])
    if (seenTuples.has(tuple)) {
      throw new Error('变体行存在重复的 (platform, accountId, rowId)：' + row.rowId + '。')
    }
    seenTuples.add(tuple)
    const platform: string = row.platform
    if ((platform === 'x' || platform === 'X 英文') && xLength(row) > 280) {
      throw new Error('X 英文变体标题、钩子与行动号召合计不能超过 280 个字符。')
    }
  }
  const clip = data.sourceClip
  if (!isAbsolute(clip.path)) throw new Error('请重新选择本机素材文件。')
  try {
    const fileInfo = await lstat(clip.path)
    if (!fileInfo.isFile()) throw new Error()
  } catch {
    throw new Error('请重新选择本机素材文件。')
  }
  const control: Control = { ...(options.active ? { active } : {}), ...(signal ? { signal } : {}) }
  const source = await probe(clip.path, control)
  if (!source.video && !source.audio) throw new Error('素材没有可用的音轨或画面，请更换原片。')
  if (clip.end > source.duration + 1e-6) throw new Error('选段超出原片范围，请调整起止时间。')
  check()
  const length = clip.end - clip.start
  const lengthText = length.toFixed(6)
  const needsOverlay = data.rows.some(row =>
    row.burnOverlay !== false && overlaySpecs(row, 1, 1).length > 0)
  const font = needsOverlay ? requiredFont() : null
  const dir = await tempDir('alca-multi-')
  try {
    const variants: MultiVariantResult[] = []
    for (const [index, row] of data.rows.entries()) {
      check()
      const { width, height } = variantDimensions(row.aspect)
      const inputs = [...allowed, '-ss', clip.start.toFixed(6), '-i', clip.path]
      const filters: string[] = []
      const base = source.video
        ? `[0:V:0]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=25,format=yuv420p,trim=duration=${lengthText},setpts=PTS-STARTPTS[base]`
        : `color=black:size=${width}x${height}:rate=25:duration=${lengthText},setsar=1,fps=25,format=yuv420p,trim=duration=${lengthText},setpts=PTS-STARTPTS[base]`
      filters.push(base)
      let label = 'base'
      let stage = 0
      if (font !== null && row.burnOverlay !== false) {
        for (const overlay of overlaySpecs(row, width, height)) {
          const file = `row-${index}-${overlay.key}.txt`
          await writeFile(join(dir, file), overlay.text, 'utf8')
          const next = 'o' + String(stage++)
          filters.push(
            `[${label}]drawtext=textfile=${file}:fontfile=${filterQuote(font)}:fontsize=${overlay.fontSize}:` +
            'fontcolor=white:borderw=2:bordercolor=black@0.55:box=1:boxcolor=black@0.42:boxborderw=12:line_spacing=6:' +
            `x=${overlay.x}:y=${overlay.y}[${next}]`,
          )
          label = next
        }
      }
      if (source.audio) {
        filters.push(`[0:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${lengthText},asetpts=PTS-STARTPTS[aud]`)
      }
      const out = `row-${index}.mp4`
      const args = [
        ...inputs,
        '-filter_complex', filters.join(';'),
        '-map', `[${label}]`,
        ...(source.audio ? ['-map', '[aud]', '-c:a', 'aac', '-b:a', '192k'] : ['-an']),
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', out,
      ]
      await runFfmpeg(args, control, dir, timeoutMs)
      check()
      const output = join(dir, out)
      const [info, dimensions] = await Promise.all([
        probe(output, control),
        probeDimensions(output, control),
      ])
      const videoDuration = info.videoDuration ?? info.duration
      const audioDuration = info.audio ? (info.audioDuration ?? info.duration) : null
      const expectedAudio = source.audio
      const audioOk = info.audio === expectedAudio &&
        (audioDuration === null || Math.abs(audioDuration - length) <= 0.15)
      if (!info.video || !Number.isFinite(videoDuration) || Math.abs(videoDuration - length) > 0.15 ||
        dimensions.width !== width || dimensions.height !== height || !audioOk) {
        throw new Error('变体成片时长、音轨或分辨率异常，请检查选段。')
      }
      const stats = await lstat(output)
      if (!stats.isFile() || stats.size <= 0 || stats.size > MAX_OUTPUT_BYTES) {
        throw new Error('变体成片为空或超过 256 MiB，请缩短选段。')
      }
      const video = new Uint8Array(await readFile(output))
      const sha256 = createHash('sha256').update(video).digest('hex')
      const compositionVariables: MultiCompositionVariables = {
        masterHash: data.masterHash,
        rowId: row.rowId,
        platform: row.platform,
        accountId: row.accountId,
        aspect: row.aspect,
        variables: {
          title: row.variables.title.trim(),
          badge: row.variables.badge.trim(),
          hook: row.variables.hook.trim(),
          cta: row.variables.cta.trim(),
        },
        burnOverlay: row.burnOverlay !== false,
      }
      variants.push({
        rowId: row.rowId,
        platform: row.platform,
        accountId: row.accountId,
        aspect: row.aspect,
        video,
        sha256,
        probe: {
          width: dimensions.width,
          height: dimensions.height,
          videoDuration,
          audioDuration,
          hasAudio: info.audio,
        },
        compositionVariables,
      })
    }
    const manifest = {
      format: 'alca-variants-manifest.json',
      version: 1,
      masterHash: data.masterHash,
      sourceClip: {
        start: clip.start,
        end: clip.end,
        duration: Number(length.toFixed(6)),
      },
      rows: variants.map(variant => ({
        rowId: variant.rowId,
        platform: variant.platform,
        accountId: variant.accountId,
        aspect: variant.aspect,
        sha256: variant.sha256,
        probe: variant.probe,
        compositionVariables: variant.compositionVariables,
      })),
    }
    return {
      variants,
      manifestJson: JSON.stringify(manifest),
      elapsedMs: Date.now() - started,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function xLength(row: MultiVariantRowInput): number {
  return Array.from([row.variables.title, row.variables.hook, row.variables.cta].filter(Boolean).join('\n')).length
}
