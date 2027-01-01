import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  PRO_LICENSE_REGISTRY, lintProCodeLayers, probeProEnvironment, renderBlenderHero, renderBlenderSequence,
  renderCodeVideo, renderProTimeline,
} from '../src/pro-handoff-engine.ts'
import { eventService } from '../src/event-service.ts'

const FFMPEG = '/opt/homebrew/bin/ffmpeg'
const FFPROBE = '/opt/homebrew/bin/ffprobe'
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function ff(...args) {
  execFileSync(FFMPEG, ['-nostdin', '-hide_banner', '-v', 'error', '-y', ...args])
}

function makeVideo(path, { size = '640x360', duration = 4, audio = true } = {}) {
  const args = ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${duration}`]
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration}`)
  args.push('-map', '0:v')
  if (audio) args.push('-map', '1:a', '-c:a', 'aac', '-ar', '48000', '-ac', '2')
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path)
  ff(...args)
}

function makeWebmOpus(path, duration = 4) {
  ff('-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=25:duration=${duration}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration}`,
    '-map', '0:v', '-map', '1:a', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8',
    '-b:v', '300k', '-c:a', 'libopus', '-ar', '48000', '-ac', '2', path)
}

function makeGreenForeground(path) {
  ff('-f', 'lavfi', '-i', 'color=c=0x00ff00:size=640x360:rate=25:duration=4',
    '-f', 'lavfi', '-i', 'testsrc2=size=240x180:rate=25:duration=4',
    '-filter_complex', '[0:v][1:v]overlay=60:60,format=yuv420p[out]', '-map', '[out]',
    '-c:v', 'libx264', '-preset', 'ultrafast', path)
}

function makeHeroPng(path) {
  ff('-f', 'lavfi', '-i', 'color=c=0x3366ff@0.75:size=240x160:duration=1:rate=25',
    '-frames:v', '1', '-pix_fmt', 'rgba', path)
}

function probeOf(path) {
  const raw = execFileSync(FFPROBE, ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,width,height,duration:stream_disposition=attached_pic', '-of', 'json', path],
  { encoding: 'utf8' })
  const parsed = JSON.parse(raw)
  const video = parsed.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  const audio = parsed.streams.find(stream => stream.codec_type === 'audio')
  return {
    video: video ? { width: video.width, height: video.height, duration: Number(video.duration) } : undefined,
    audio: audio ? { duration: Number(audio.duration) } : undefined,
    formatDuration: Number(parsed.format?.duration),
  }
}

function rawFrame(path, time, pix = 'gray') {
  return execFileSync(FFMPEG, ['-nostdin', '-hide_banner', '-v', 'error', '-ss', String(time), '-i', path,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', pix, '-'], { maxBuffer: 16 * 1024 * 1024 })
}

function pngInfo(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], PNG_MAGIC)
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(view.subarray(12, 16).toString('ascii'), 'IHDR')
  return {
    width: view.readUInt32BE(16), height: view.readUInt32BE(20),
    bitDepth: view[24], colorType: view[25],
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function fileOf(path) {
  const info = await stat(path)
  return { path, size: info.size, modified: Math.floor(info.mtimeMs) }
}

function tempEnv(t) {
  const previous = process.env.ALCA_EVENT_TMPDIR
  t.after(() => {
    if (previous === undefined) delete process.env.ALCA_EVENT_TMPDIR
    else process.env.ALCA_EVENT_TMPDIR = previous
  })
  return (value) => {
    if (value === undefined) delete process.env.ALCA_EVENT_TMPDIR
    else process.env.ALCA_EVENT_TMPDIR = value
  }
}

function running(marker) {
  try {
    return execFileSync('/usr/bin/pgrep', ['-f', marker], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

test('M44 probe reports real Blender 5.3.1 Metal/EEVEE, license registry and honest T042 blocking', { timeout: 120_000 }, async () => {
  const probe = await probeProEnvironment()
  assert.equal(probe.platform, 'darwin')
  const names = probe.apps.map(app => app.name)
  for (const name of ['剪映专业版', 'CapCut', 'Adobe Photoshop', 'Final Cut Pro', 'DaVinci Resolve', 'Adobe Premiere Pro', '预览', 'QuickTime Player', 'Blender']) {
    assert.ok(names.includes(name), name)
  }
  assert.ok(probe.apps.every(app => typeof app.installed === 'boolean'))
  const blenderApp = probe.apps.find(app => app.name === 'Blender')
  assert.equal(blenderApp.installed, true)
  assert.ok(blenderApp.path === '/Applications/Blender.app/Contents/MacOS/Blender' || blenderApp.path === '/opt/homebrew/bin/blender')

  const tools = new Map(probe.tools.map(tool => [tool.name, tool]))
  for (const name of ['ffmpeg', 'ffprobe', 'whisperkit-cli', 'hyperframes', 'reelcue']) {
    assert.equal(typeof tools.get(name)?.installed, 'boolean', name)
  }
  assert.equal(tools.get('ffmpeg').installed, true)
  assert.match(tools.get('ffmpeg').version, /^\d+\.\d+/)
  assert.equal(tools.get('ffprobe').installed, true)

  assert.equal(probe.blender.installed, true)
  assert.match(probe.blender.version, /^5\.3\.1/)
  assert.equal(probe.blender.metalAvailable, true)
  assert.ok(probe.blender.metalDevices.length > 0)
  assert.equal(probe.blender.cyclesAvailable, true)
  assert.equal(probe.blender.eeveeAvailable, true)
  assert.equal(probe.blender.eeveeEngine, 'BLENDER_EEVEE')

  assert.deepEqual(probe.licenses, PRO_LICENSE_REGISTRY)
  assert.equal(Object.isFrozen(PRO_LICENSE_REGISTRY), true)
  assert.equal(PRO_LICENSE_REGISTRY.length, 6)
  const byId = new Map(PRO_LICENSE_REGISTRY.map(entry => [entry.id, entry]))
  assert.equal(byId.get('hyperframes').license, 'Apache-2.0')
  assert.equal(byId.get('hyperframes').status, 'allowed_adapter')
  assert.equal(byId.get('mcp-for-blender').license, 'MIT')
  assert.equal(byId.get('cinema-skill').status, 'allowed_adapter')
  assert.equal(byId.get('reelcue').license, 'MIT')
  const blocked = byId.get('onetake')
  assert.equal(blocked.license, 'PolyForm-Noncommercial-1.0.0')
  assert.equal(blocked.status, 'blocked_commercial')
  assert.ok(blocked.note.includes('严禁') && blocked.note.includes('非商用'))
  assert.equal(byId.get('muse-video').status, 'opt_in_user_credentials_only')

  const jianying = probe.apps.find(app => app.name === '剪映专业版').installed
  const photoshop = probe.apps.find(app => app.name === 'Adobe Photoshop').installed
  assert.equal(probe.handoff.jianyingInstalled, jianying)
  assert.equal(probe.handoff.photoshopInstalled, photoshop)
  assert.equal(probe.handoff.t042Blocked, !jianying || !photoshop)
  assert.equal(probe.blocked, probe.handoff.t042Blocked)
  assert.ok(probe.handoff.t042Message.includes('T042'))
  if (probe.handoff.t042Blocked) {
    assert.ok(probe.handoff.t042Message.includes('阻塞'))
    assert.ok(probe.handoff.t042Message.includes('不伪造'))
  }
  assert.ok(probe.cjkFont && existsSync(probe.cjkFont))
})

test('M44 timeline renders real 16:9 and 9:16 MP4 with burned CJK subtitles, SRT, FCPXML and WebM/Opus audio integrity', { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pro-timeline-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const clipA = join(dir, 'clipA.mp4')
  const clipB = join(dir, 'portrait.mp4')
  const webm = join(dir, 'voice.webm')
  makeVideo(clipA, { size: '640x360', duration: 4 })
  makeVideo(clipB, { size: '360x640', duration: 3 })
  makeWebmOpus(webm, 4)
  const originalHash = sha256(await readFile(clipA))

  const subtitleOne = '第一段：中文，引号“好”\n第二行 \'引号\''
  const spec = {
    title: '续剪 & 测试', aspect: '16:9', burnSubtitles: true,
    clips: [
      { path: clipA, start: 0.5, end: 2.0, subtitle: subtitleOne },
      { path: clipB, start: 0.5, end: 1.5, subtitle: '第二段 字幕：A/B' },
    ],
  }
  const result = await renderProTimeline(spec)
  assert.ok(result.video instanceof Uint8Array && result.video.length > 10_000)
  const out = join(dir, 'out-16x9.mp4')
  await writeFile(out, result.video)
  const probed = probeOf(out)
  assert.equal(probed.video.width, 1280)
  assert.equal(probed.video.height, 720)
  assert.ok(Math.abs(probed.video.duration - 2.5) <= 0.1, String(probed.video.duration))
  assert.ok(probed.audio, 'audio stream present')
  assert.ok(Math.abs(probed.audio.duration - 2.5) <= 0.1, String(probed.audio.duration))
  assert.equal(result.probe.width, 1280)
  assert.equal(result.probe.height, 720)
  assert.equal(result.probe.aspect, '16:9')
  assert.equal(result.probe.audio, true)
  assert.equal(result.probe.video, true)
  assert.ok(Math.abs(result.probe.audioDuration - 2.5) <= 0.1)
  assert.ok(Math.abs(result.probe.videoDuration - 2.5) <= 0.1)
  assert.equal(sha256(await readFile(clipA)), originalHash, 'original untouched')

  assert.ok(result.srt.includes('1\n00:00:00,000 --> 00:00:01,500\n' + subtitleOne))
  assert.ok(result.srt.includes('2\n00:00:01,500 --> 00:00:02,500\n第二段 字幕：A/B'))
  assert.ok(result.fcpxml.includes('<fcpxml version="1.11">'))
  assert.ok(result.fcpxml.includes('FFVideoFormat720p25'))
  assert.ok(result.fcpxml.includes('width="1280" height="720"'))
  assert.ok(result.fcpxml.includes('续剪 &amp; 测试'))
  assert.equal((result.fcpxml.match(/<asset-clip /g) ?? []).length, 2)
  assert.ok(result.fcpxml.includes('frameDuration="1/25s"'))
  assert.ok(result.fcpxml.includes('<spine>') && result.fcpxml.includes('</fcpxml>'))

  const plain = await renderProTimeline({ ...spec, burnSubtitles: false })
  const plainOut = join(dir, 'out-plain.mp4')
  await writeFile(plainOut, plain.video)
  const burned = rawFrame(out, 0.5, 'gray')
  const clean = rawFrame(plainOut, 0.5, 'gray')
  assert.equal(burned.length, clean.length)
  assert.equal(burned.equals(clean), false, 'burned subtitles change pixels')

  const portrait = await renderProTimeline({
    aspect: '9:16', burnSubtitles: true,
    clips: [{ path: clipB, start: 0.25, end: 1.75, subtitle: '竖屏字幕' }],
  })
  const portraitOut = join(dir, 'out-9x16.mp4')
  await writeFile(portraitOut, portrait.video)
  const portraitProbe = probeOf(portraitOut)
  assert.equal(portraitProbe.video.width, 720)
  assert.equal(portraitProbe.video.height, 1280)
  assert.ok(Math.abs(portraitProbe.video.duration - 1.5) <= 0.1, String(portraitProbe.video.duration))
  assert.ok(Math.abs(portraitProbe.audio.duration - 1.5) <= 0.1, String(portraitProbe.audio.duration))
  assert.equal(portrait.probe.width, 720)
  assert.equal(portrait.probe.height, 1280)

  const webmResult = await renderProTimeline({
    aspect: '16:9', burnSubtitles: false,
    clips: [{ path: webm, start: 1.0, end: 3.5 }],
  })
  const webmOut = join(dir, 'out-webm.mp4')
  await writeFile(webmOut, webmResult.video)
  const webmProbe = probeOf(webmOut)
  assert.ok(webmProbe.audio, 'WebM/Opus audio retained')
  assert.ok(Math.abs(webmProbe.audio.duration - 2.5) <= 0.1, String(webmProbe.audio.duration))
  assert.ok(Math.abs(webmProbe.video.duration - 2.5) <= 0.1, String(webmProbe.video.duration))

  await assert.rejects(renderProTimeline({ aspect: '16:9', burnSubtitles: false, clips: [] }), /参数/)
  await assert.rejects(renderProTimeline({ aspect: '4:3', burnSubtitles: false, clips: [{ path: clipA, start: 0, end: 1 }] }), /参数/)
  await assert.rejects(renderProTimeline({ aspect: '16:9', burnSubtitles: false, clips: [{ path: clipA, start: 2, end: 1 }] }), /时间/)
  await assert.rejects(renderProTimeline({ aspect: '16:9', burnSubtitles: false, clips: [{ path: clipA, start: 0, end: 99 }] }), /范围/)
  await assert.rejects(renderProTimeline({ aspect: '16:9', burnSubtitles: false, clips: [{ path: 'relative.mp4', start: 0, end: 1 }] }), /素材/)
})

test('M44 Blender hero gate renders real CYCLES METAL and BLENDER_EEVEE RGBA with .blend, frustum and approved sequence', { timeout: 300_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pro-blender-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const metal = await renderBlenderHero({ aspect: '16:9', engine: 'cycles_metal', samples: 4, title: '定妆 & Metal' })
  assert.equal(metal.renderDevice, 'CYCLES_METAL')
  assert.match(metal.blenderVersion, /^5\.3\.1/)
  assert.equal(metal.textMode, 'geometric_badge')
  assert.ok(metal.heroPng instanceof Uint8Array && metal.heroPng.length > 1000)
  const metalPng = pngInfo(metal.heroPng)
  assert.equal(metalPng.width, 1280)
  assert.equal(metalPng.height, 720)
  assert.equal(metalPng.colorType, 6, 'RGBA PNG')
  assert.ok(metal.blendBytes instanceof Uint8Array && metal.blendBytes.length > 1000)
  assert.equal(metal.frustum.clipped, false)
  assert.equal(metal.frustum.inFrustum, true)
  assert.equal(metal.frustum.safeMargin, 0.04)
  assert.ok(metal.frustum.minX >= 0.04 && metal.frustum.maxX <= 0.96)
  assert.ok(metal.frustum.minY >= 0.04 && metal.frustum.maxY <= 0.96)
  assert.ok(metal.frustum.minZ > 0)
  assert.ok(metal.frustum.maxZ > metal.frustum.minZ)
  const metalPath = join(dir, 'metal.png')
  await writeFile(metalPath, metal.heroPng)
  assert.equal(probeOf(metalPath).video.width, 1280)

  const clipped = await renderBlenderHero({ aspect: '16:9', engine: 'eevee', samples: 4, cameraDistance: 3 })
  assert.equal(clipped.renderDevice, 'EEVEE')
  assert.equal(clipped.frustum.clipped, true)
  assert.equal(clipped.frustum.inFrustum, false)
  assert.ok(clipped.frustum.minX < 0.04 || clipped.frustum.maxX > 0.96 || clipped.frustum.minY < 0.04 || clipped.frustum.maxY > 0.96)

  const eevee = await renderBlenderHero({ aspect: '9:16', engine: 'eevee', samples: 4, transparentBg: true })
  assert.equal(eevee.renderDevice, 'EEVEE')
  assert.match(eevee.blenderVersion, /^5\.3\.1/)
  const portraitPng = pngInfo(eevee.heroPng)
  assert.equal(portraitPng.width, 720)
  assert.equal(portraitPng.height, 1280)
  assert.equal(portraitPng.colorType, 6, 'transparent RGBA PNG')
  assert.equal(eevee.frustum.clipped, false)
  assert.equal(eevee.frustum.inFrustum, true)

  await assert.rejects(renderBlenderHero({ aspect: '1:1' }), /参数/)
  await assert.rejects(renderBlenderHero({ aspect: '16:9', engine: 'workbench' }), /参数/)
  await assert.rejects(renderBlenderHero({ aspect: '16:9', cameraDistance: 999 }), /参数/)

  await assert.rejects(renderBlenderSequence({ aspect: '16:9', heroApproved: false, frames: 4 }), /门禁/)
  await assert.rejects(renderBlenderSequence({ aspect: '16:9', heroApproved: true, frames: 2 }), /参数/)
  const sequence = await renderBlenderSequence({ aspect: '16:9', engine: 'cycles_metal', heroApproved: true, frames: 4, samples: 4 })
  assert.equal(sequence.frames, 4)
  assert.equal(sequence.fps, 12)
  assert.equal(sequence.renderDevice, 'CYCLES_METAL')
  assert.match(sequence.blenderVersion, /^5\.3\.1/)
  assert.equal(sequence.frustum.clipped, false)
  assert.ok(sequence.video instanceof Uint8Array && sequence.video.length > 1000)
  const seqPath = join(dir, 'sequence.mp4')
  await writeFile(seqPath, sequence.video)
  const seqProbe = probeOf(seqPath)
  assert.equal(seqProbe.audio, undefined)
  assert.ok(seqProbe.video.duration > 0.2 && seqProbe.video.duration < 0.5, String(seqProbe.video.duration))
  assert.equal(seqProbe.video.width, 1280)
  assert.equal(seqProbe.video.height, 720)
})

test('M44 code video precheck rejects invalid layers and renders plate + CJK drawtext + RGBA hero + keyed green foreground with zero-offset audio', { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pro-code-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const plate = join(dir, 'plate.mp4')
  const foreground = join(dir, 'green.mp4')
  const heroPath = join(dir, 'hero.png')
  makeVideo(plate, { size: '640x360', duration: 4 })
  makeGreenForeground(foreground)
  makeHeroPng(heroPath)
  const heroBytes = await readFile(heroPath)
  assert.equal(pngInfo(heroBytes).colorType, 6)
  const heroMeta = await fileOf(heroPath)

  assert.equal(lintProCodeLayers([
    { id: 'plate', tag: 'video' },
    { id: 'headline', tag: 'text', animations: [{ property: 'transform' }, { property: 'opacity' }] },
    { id: 'blur', blur: { fullScreen: true, dynamic: true, prerendered: true } },
  ]).ok, true)
  const lint = lintProCodeLayers([{ id: 'a' }])
  assert.deepEqual(lint.allowedAnimations, ['transform', 'opacity'])
  assert.equal(lint.checks.every(check => check.ok), true)

  const validLayers = [
    { id: 'plate', tag: 'video' },
    { id: 'headline', tag: 'text', animations: [{ property: 'transform' }, { property: 'opacity' }] },
    { id: 'hero', tag: 'img', animations: [{ property: 'opacity' }] },
    { id: 'foreground', tag: 'video' },
  ]
  const full = await renderCodeVideo({
    aspect: '16:9', layers: validLayers, plate: { path: plate },
    headline: { text: '三层夹心：代码剪辑，标题+3D+去绿幕\n第二行', position: 'bottom' },
    heroPng: { bytes: heroBytes }, hero: { widthPct: 30, xPct: 50, yPct: 30 },
    foreground: { path: foreground, keyColor: '#00ff00', similarity: 0.14, blend: 0.09 },
  })
  assert.equal(full.lint.ok, true)
  assert.ok(full.video instanceof Uint8Array && full.video.length > 10_000)
  assert.equal(full.probe.width, 1280)
  assert.equal(full.probe.height, 720)
  assert.equal(full.probe.aspect, '16:9')
  assert.equal(full.probe.audio, true)
  assert.equal(full.probe.video, true)
  assert.ok(Math.abs(full.probe.audioDuration - 4) <= 0.1, String(full.probe.audioDuration))
  assert.ok(Math.abs(full.probe.videoDuration - 4) <= 0.1, String(full.probe.videoDuration))
  const fullOut = join(dir, 'full.mp4')
  await writeFile(fullOut, full.video)
  const fullProbe = probeOf(fullOut)
  assert.ok(Math.abs(fullProbe.audio.duration - 4) <= 0.1, String(fullProbe.audio.duration))

  const plateOnly = await renderCodeVideo({ aspect: '16:9', layers: [{ id: 'plate', tag: 'video' }], plate: { path: plate } })
  const plateOut = join(dir, 'plate-only.mp4')
  await writeFile(plateOut, plateOnly.video)
  const noForeground = await renderCodeVideo({
    aspect: '16:9', layers: validLayers, plate: { path: plate },
    headline: { text: '保留标题' }, heroPng: { path: heroPath },
  })
  const noFgOut = join(dir, 'no-fg.mp4')
  await writeFile(noFgOut, noForeground.video)

  const fullFrame = rawFrame(fullOut, 1.0, 'rgb24')
  const noFgFrame = rawFrame(noFgOut, 1.0, 'rgb24')
  const plateFrame = rawFrame(plateOut, 1.0, 'rgb24')
  const corner = (frame) => [frame[30], frame[31], frame[32]]
  const fullCorner = corner(fullFrame)
  const noFgCorner = corner(noFgFrame)
  const plateCorner = corner(plateFrame)
  const quietGreen = (pixel) => !(pixel[1] > pixel[0] + 40 && pixel[1] > pixel[2] + 40)
  assert.equal(quietGreen(fullCorner), true, 'green screen keyed out at corner')
  const distance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
  assert.ok(distance(fullCorner, noFgCorner) < 90 || distance(fullCorner, plateCorner) < 90, 'keyed corner shows plate')
  assert.equal(fullFrame.equals(noFgFrame), false, 'foreground changes frame')
  assert.equal(noFgFrame.equals(plateFrame), false, 'headline/hero change frame')
  const centerChanged = (() => {
    const width = 1280
    const offset = (360 * width + 640) * 3
    const a = [noFgFrame[offset], noFgFrame[offset + 1], noFgFrame[offset + 2]]
    const b = [plateFrame[offset], plateFrame[offset + 1], plateFrame[offset + 2]]
    return distance(a, b) > 60
  })()
  assert.equal(centerChanged, true, 'hero overlay visible in center')

  const portrait = await renderCodeVideo({
    aspect: '9:16', layers: validLayers, plate: { path: plate },
    headline: { text: '竖屏大字', position: 'center' }, heroPng: { bytes: heroBytes },
  })
  assert.equal(portrait.probe.width, 720)
  assert.equal(portrait.probe.height, 1280)
  assert.ok(Math.abs(portrait.probe.videoDuration - 4) <= 0.1)
  assert.ok(Math.abs(portrait.probe.audioDuration - 4) <= 0.1)

  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'dup' }, { id: 'dup' }], plate: { path: plate },
  }), /重复/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'a', animations: [{ property: 'top' }] }], plate: { path: plate },
  }), /transform 或 opacity/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'a', animations: [{ property: 'width' }] }], plate: { path: plate },
  }), /width/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: Array.from({ length: 7 }, (_, index) => ({ id: 'layer-' + String(index) })), plate: { path: plate },
  }), /最多允许 6 层/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'a', blur: { fullScreen: true, dynamic: true } }], plate: { path: plate },
  }), /动态全屏模糊/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'plate' }], plate: { path: plate },
    heroPng: { bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]) },
  }), /PNG/)
  await assert.rejects(renderCodeVideo({
    aspect: '16:9', layers: [{ id: 'plate' }], plate: { path: plate },
    heroPng: { path: plate },
  }), /PNG/)
  assert.ok(heroMeta.size > 0)
})

test('M44 eventService validates pro ops, file metadata and PNG hero inputs', { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pro-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const clip = join(dir, 'clip.mp4')
  makeVideo(clip, { size: '360x640', duration: 2 })
  const file = await fileOf(clip)

  const probe = await eventService({ op: 'pro-probe' }, () => true)
  assert.match(probe.blender.version, /^5\.3\.1/)
  assert.equal(probe.licenses.length, 6)
  await assert.rejects(eventService({ op: 'pro-probe' }, () => false), /项目/)

  const edited = await eventService({
    op: 'pro-render-edit', title: '服务测试', aspect: '9:16', burnSubtitles: false,
    clips: [{ file, start: 0, end: 1, subtitle: '字幕' }],
  }, () => true)
  assert.ok(edited.video instanceof Uint8Array && edited.video.length > 5000)
  assert.equal(edited.probe.width, 720)
  assert.equal(edited.probe.height, 1280)
  assert.ok(edited.srt.includes('字幕'))
  assert.ok(edited.fcpxml.includes('width="720" height="1280"'))
  await assert.rejects(eventService({
    op: 'pro-render-edit', aspect: '9:16', burnSubtitles: false,
    clips: [{ file: { ...file, size: file.size + 1 }, start: 0, end: 1 }],
  }, () => true), /变化/)
  await assert.rejects(eventService({
    op: 'pro-render-edit', aspect: '4:3', burnSubtitles: false,
    clips: [{ file, start: 0, end: 1 }],
  }, () => true), /参数/)
  await assert.rejects(eventService({
    op: 'pro-render-edit', aspect: '16:9', burnSubtitles: false,
    clips: [{ file, start: 1.5, end: 1 }],
  }, () => true), /时间/)

  const hero = await eventService({
    op: 'pro-blender-hero', aspect: '16:9', engine: 'eevee', samples: 4, transparentBg: true, title: '服务定妆',
  }, () => true)
  assert.equal(hero.renderDevice, 'EEVEE')
  assert.match(hero.blenderVersion, /^5\.3\.1/)
  assert.deepEqual([...hero.heroPng.subarray(0, 8)], PNG_MAGIC)
  assert.equal(hero.frustum.inFrustum, true)
  assert.ok(hero.blendBytes.length > 1000)
  await assert.rejects(eventService({ op: 'pro-blender-hero', aspect: '1:1' }, () => true), /参数/)
  await assert.rejects(eventService({ op: 'pro-blender-hero', aspect: '16:9', engine: 'workbench' }, () => true), /参数/)
  await assert.rejects(eventService({ op: 'pro-blender-seq', aspect: '16:9', heroApproved: false, frames: 4 }, () => true), /门禁/)
  await assert.rejects(eventService({ op: 'pro-blender-seq', aspect: '16:9', heroApproved: true, frames: 2 }, () => true), /参数/)

  const code = await eventService({
    op: 'pro-codevideo', aspect: '16:9',
    layers: [{ id: 'plate', tag: 'video' }, { id: 'headline', animations: [{ property: 'opacity' }] }],
    plate: { file },
    headline: { text: '代码剪辑服务' },
    heroPng: hero.heroPng,
  }, () => true)
  assert.ok(code.video instanceof Uint8Array && code.video.length > 5000)
  assert.equal(code.lint.ok, true)
  assert.equal(code.probe.width, 1280)
  assert.equal(code.probe.height, 720)
  assert.equal(code.probe.audio, true)
  assert.ok(Math.abs(code.probe.audioDuration - 2) <= 0.1)

  const png = join(dir, 'hero-ref.png')
  await writeFile(png, hero.heroPng)
  const pngFile = await fileOf(png)
  const viaFile = await eventService({
    op: 'pro-codevideo', aspect: '9:16', layers: [{ id: 'plate', tag: 'video' }],
    plate: { file }, heroPng: { file: pngFile },
  }, () => true)
  assert.equal(viaFile.probe.width, 720)
  assert.equal(viaFile.probe.height, 1280)
  await assert.rejects(eventService({
    op: 'pro-codevideo', aspect: '16:9', layers: [{ id: 'plate' }],
    plate: { file }, heroPng: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
  }, () => true), /PNG/)
  await assert.rejects(eventService({
    op: 'pro-codevideo', aspect: '16:9', layers: [{ id: 'plate' }],
    plate: { file }, heroPng: { file },
  }, () => true), /PNG/)
  await assert.rejects(eventService({
    op: 'pro-codevideo', aspect: '16:9', layers: [{ id: 'dup' }, { id: 'dup' }],
    plate: { file },
  }, () => true), /重复/)
  await assert.rejects(eventService({
    op: 'pro-codevideo', aspect: '16:9', layers: [{ id: 'plate' }],
    plate: { file: { ...file, size: 1 } },
  }, () => true), /变化/)
})

test('M44 pro ops cancel Blender and FFmpeg, kill processes and clean ALCA_EVENT_TMPDIR', { timeout: 120_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pro-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const work = await mkdtemp(join(tmpdir(), 'pro-work-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  tempEnv(t)(root)
  const long = join(work, 'long.mp4')
  ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=30',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', long)

  let live = true
  const rendering = renderProTimeline({
    aspect: '16:9', burnSubtitles: false, clips: [{ path: long, start: 0, end: 30 }],
  }, { active: () => live })
  setTimeout(() => { live = false }, 60)
  const started = Date.now()
  await assert.rejects(rendering, /项目/)
  assert.ok(Date.now() - started < 8000)
  await delay(150)
  assert.equal(running('timeline.mp4'), '')
  assert.deepEqual(await readdir(root), [])

  const stop = new AbortController()
  const aborting = renderProTimeline({
    aspect: '16:9', burnSubtitles: false, clips: [{ path: long, start: 0, end: 30 }],
  }, { signal: stop.signal })
  setTimeout(() => { stop.abort() }, 50)
  await assert.rejects(aborting, /已取消当前操作/)
  await delay(150)
  assert.equal(running('timeline.mp4'), '')
  assert.deepEqual(await readdir(root), [])

  let heroLive = true
  const hero = renderBlenderHero({ aspect: '16:9', engine: 'cycles_metal', samples: 4 }, { active: () => heroLive })
  setTimeout(() => { heroLive = false }, 150)
  await assert.rejects(hero, /项目/)
  await delay(200)
  assert.equal(running('alca-pro-'), '')
  assert.deepEqual(await readdir(root), [])

  const seqStop = new AbortController()
  const sequence = renderBlenderSequence({
    aspect: '16:9', engine: 'cycles_metal', heroApproved: true, frames: 8, samples: 4,
  }, { signal: seqStop.signal })
  setTimeout(() => { seqStop.abort() }, 150)
  await assert.rejects(sequence, /已取消当前操作/)
  await delay(200)
  assert.equal(running('alca-pro-'), '')
  assert.deepEqual(await readdir(root), [])
  assert.equal(existsSync(root), true)
})
