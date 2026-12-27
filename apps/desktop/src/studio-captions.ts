/** Read one local cue without opening or activating a player. */
import { MediaError, requireMedia } from './studio-timeline.ts'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const noCue = '没有找到有效字幕。请改选 UTF-8 的 SRT 或 VTT 文件。'
const stamp = /^(?:(\d{2,3}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/
function clock(value: string) {
  const hit = stamp.exec(value)
  return hit ? ((Number(hit[1] ?? 0) * 60 + Number(hit[2])) * 60 + Number(hit[3])) * 1000 + Number(hit[4]) : NaN
}

function format(ms: number) {
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return two(ms / 3600000) + ':' + two(ms / 60000 % 60) + ':' + two(ms / 1000 % 60) + '.' + String(ms % 1000).padStart(3, '0')
}

function first(text: string) {
  let best: { start: number; end: number; text: string } | undefined
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.trim().split('\n')
    if (/^(NOTE|REGION|STYLE|WEBVTT)(?:\s|$)/.test(lines[0] ?? '')) continue
    if (!lines[0]?.includes('-->')) lines.shift()
    const time = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t].*)?$/.exec(lines.shift()?.trim() ?? '')
    if (!time) continue
    const start = clock(time[1] ?? ''), end = clock(time[2] ?? '')
    if (!(start < end) || (best && start >= best.start)) continue
    const content = lines.join('\n').replace(/<[^>\n]{1,512}>/g, '').replace(/\{\\[^}\n]{1,256}\}/g, '')
      .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim()
    if (content) best = { start, end, text: content }
  }
  return best
}

type Cue = { text: string; timing: string; origin: string }
function original(cue: NonNullable<ReturnType<typeof first>>, origin: string): Cue {
  requireMedia(cue.text.length <= 4096, '首条字幕过长，请在字幕编辑器中核对。')
  return { text: cue.text, timing: format(cue.start) + ' → ' + format(cue.end), origin }
}

async function recognize(helper: string, mode: string, cwd: string): Promise<Cue> {
  try {
    const result = await run(helper, [mode], { cwd, timeout: 75000, maxBuffer: 65536, killSignal: 'SIGKILL',
      env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', HOME: process.env.HOME } })
    const data = JSON.parse(result.stdout) as { start: number; end: number; text: string }
    if (typeof data.text !== 'string' || !data.text.trim() || !(data.start >= 0 && data.end >= data.start && data.end <= 31)) throw Error()
    const start = format(Math.round(data.start * 1000))
    return { text: data.text.slice(0, 4096), timing: mode === 'ocr' ? '约 ' + start : start + ' → ' + format(Math.round(data.end * 1000)),
      origin: mode === 'ocr' ? '画面文字 · 待核对' : '语音转写 · 非原字幕' }
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
    throw new MediaError(code === 4 ? '这台 Mac 暂无对应的离线语音模型。请改选字幕文件或尝试画面识别。'
      : code === 3 ? '前 30 秒未识别到清晰内容。请改选字幕文件。' : '本机识别未完成。请改选字幕文件。')
  }
}

/** @param bytes - A user-selected file. @param mode - Explicit source, with inference opt-in only.
 * @param root - Private staging parent. @param binaries - Fixed local tools from the desktop host.
 * @returns Earliest timed text, a labelled estimate or an invitation to choose a different source.
 */
export async function readOpening(bytes: Buffer, mode: unknown, root: string,
  binaries: { ffmpeg?: string; ffprobe?: string; helper?: string | undefined }): Promise<Cue | { noTrack: true }> {
  if (mode === 'subtitle') {
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw new MediaError(noCue) }
    const cue = first(text)
    requireMedia(cue, noCue)
    return original(cue, '字幕文件')
  }
  requireMedia(mode === 'video' || mode === 'ocr' || mode === 'zh-CN' || mode === 'en-US', '请重新选择读取方式。')
  const { ffmpeg, ffprobe, helper } = binaries
  requireMedia(ffmpeg && ffprobe && bytes.subarray(4, 8).toString('ascii') === 'ftyp', '请选择 MP4 或 MOV 视频。')
  const cwd = await mkdtemp(join(root, '.caption-'))
  const options = { cwd, timeout: 45000, maxBuffer: 4 * 1024 * 1024, killSignal: 'SIGKILL' as const, env: { PATH: '/usr/bin:/bin' } }
  const flags = ['-v','error','-protocol_whitelist','file','-f','mov','-enable_drefs','0','-use_absolute_path','0']
  try {
    await writeFile(join(cwd, 'source.mov'), bytes, { mode: 0o600, flag: 'wx' })
    const input = ['-nostdin', ...flags, '-threads','2','-i','source.mov']
    if (mode === 'video') {
      const info = await run(ffprobe, [...flags, '-select_streams','s','-show_entries','stream=index,codec_name','-of','json','source.mov'], options)
      const tracks = (JSON.parse(info.stdout) as { streams: { index: number; codec_name: string }[] }).streams
      const usable = tracks.filter(s => Number.isSafeInteger(s.index) && ['mov_text','subrip','ass','webvtt','text'].includes(s.codec_name))
      for (const track of usable.slice(0, 4)) {
        const { stdout } = await run(ffmpeg, [...input, '-map','0:' + String(track.index),'-f','srt','pipe:1'], options)
        const cue = first(stdout)
        if (cue) return original(cue, '内嵌字幕 · 轨道 ' + String(track.index))
      }
      return { noTrack: true }
    }
    requireMedia(helper, '此版本没有本机识别组件。')
    await run(ffmpeg, [...input,'-t','30', ...mode === 'ocr'
      ? ['-an','-sn','-vf','fps=2,scale=960:540:force_original_aspect_ratio=decrease','-frames:v','60','f%d.png']
      : ['-vn','-sn','-ac','1','-ar','16000','-c:a','pcm_s16le','opening.wav']], options)
    return await recognize(helper, mode, cwd)
  } catch (error) {
    if (error instanceof MediaError) throw error
    throw new MediaError('无法解析所选视频或音轨。可以直接选择 SRT 或 VTT。')
  } finally { await rm(cwd, { recursive: true, force: true }) }
}
