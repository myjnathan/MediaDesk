/** M12 uses a synthetic local source and independently probes the final video and frames. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { processMedia } from '../src/studio-media.ts'
import { timeline } from '../src/studio-timeline.ts'

const neutral = { light: 0, warm: 0, saturation: 0, zoom: 100 }
const cut = { start: 6, end: 9, speed: 0.5 }
test('reject grade values outside the slider range or a free-form filter', () => {
  for (const warm of [-70, 61, Infinity, '1,negate']) {
    assert.throws(() => timeline({ mute: false, cuts: [{ ...cut, grade: { ...neutral, warm } }] }))
  }
})

test('retain original-clock 2.5–18 with a warm half-speed middle and original sound', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-m12-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'source.mp4')
  const run = args => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args])
  run(['-f', 'lavfi', '-i', 'color=gray:s=160x90:r=30:d=18', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo:d=18',
    '-c:v', 'libx264', '-c:a', 'aac', source])
  const bytes = await readFile(source)
  const result = await processMedia({ op: 'clip', bytes, mute: false, cuts: [
    { start: 2.5, end: 6, speed: 1 }, { ...cut, grade: { ...neutral, warm: 50, zoom: 120 } }, { start: 9, end: 18, speed: 1 },
  ] }, root)
  assert.equal(result.ok, true, result.error)
  assert.deepEqual(await readFile(source), bytes)
  const output = join(root, result.file)
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output]))
  assert.deepEqual(info.streams.map(s => s.codec_type), ['video', 'audio'])
  for (const stream of info.streams) assert.ok(Math.abs(Number(stream.duration) - 18.5) < 0.12)
  for (const second of [1, 5, 12]) {
    const [r, , b] = run(['-ss', String(second), '-i', output, '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
    if (second === 5) assert.ok(r - b > 12, 'warm middle must visibly affect output pixels')
    else assert.ok(Math.abs(r - b) < 5, 'outside the selected range the image stays neutral')
  }
})

test('keeps audible test tone on each side of the muted source interval without shifting the track', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-mute-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root,'source.mp4')
  const ffmpeg = args => execFileSync('ffmpeg',['-v','error','-nostdin',...args])
  ffmpeg(['-f','lavfi','-i','color=gray:s=160x90:r=30:d=18','-f','lavfi','-i','sine=f=500:d=18',
    '-c:v','libx264','-c:a','aac',source])
  const result = await processMedia({ op:'clip',bytes:await readFile(source),mute:false,cuts:[
    { start:0,end:6,speed:1 }, { start:6,end:9,speed:1,muted:true }, { start:9,end:18,speed:1 },
  ] },root)
  assert.equal(result.ok,true,result.error)
  const output = join(root,result.file)
  for (const second of [4,7,12]) {
    const pcm = ffmpeg(['-ss',String(second),'-i',output,'-t','0.3','-vn','-ac','1','-f','s16le','-'])
    let peak = 0
    for (let i=0; i<pcm.length; i+=2) peak = Math.max(peak,Math.abs(pcm.readInt16LE(i)))
    assert.ok(pcm.length > 24000)
    if (second === 7) assert.ok(peak < 10,'selected range must be silent')
    else assert.ok(peak > 1000,'sound outside the selection must be retained')
  }
  assert.throws(() => timeline({mute:false,cuts:[{...cut,muted:'true'}]}))
})
