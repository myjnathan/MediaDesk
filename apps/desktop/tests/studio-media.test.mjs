/** Offline product exports, checked independently of the renderer. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { processMedia } from '../src/studio-media.ts'

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-media-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return { root, run: request => processMedia(request, root) }
}

test('two exports never overwrite, Word round trip preserves paragraphs', async t => {
  const { run, root } = await setup(t)
  const text = '留白\n镜头一。'
  const first = await run({ op: 'write', format: 'md', text })
  const second = await run({ op: 'write', format: 'md', text: '第二版' })
  assert.notEqual(first.file, second.file)
  assert.equal(await readFile(join(root, first.file), 'utf8'), text)
  const word = await run({ op: 'write', format: 'docx', text })
  const xml = execFileSync('/usr/bin/unzip', ['-p', join(root, word.file), 'word/document.xml']).toString()
  assert.match(xml, /镜头一/)
  const bytes = (await run({ op: 'read', file: word.file })).bytes
  assert.equal((await run({ op: 'extract', bytes })).text.trim(), text)
  assert.equal((await run({ op: 'list' })).files.length, 3)
})

test('reject names, symlinks, forged bytes, empty documents and unsupported output', async t => {
  const { run, root } = await setup(t)
  const link = 'MediaDesk-11111111-1111-4111-8111-111111111111.txt'
  await symlink(join(root, 'elsewhere'), join(root, link))
  for (const input of [null, { op: 'open', file: '../secrets' }, { op: 'read', file: link },
    { op: 'read', file: '../../outside.txt' }, { op: 'write', text: 'hi', format: 'app' },
    { op: 'image', bytes: Buffer.from('not png') }, { op: 'write', text: '  ', format: 'md' },
    { op: 'clip', bytes: Buffer.from('forged'), start: 0, end: 2, mute: false }]) {
    assert.equal((await run(input)).ok, false)
  }
  assert.deepEqual(await readdir(root), [link])
})

test('validate ranges against the source and export exactly the selected segment', async t => {
  const { run, root } = await setup(t)
  const input = join(root, 'original.mp4')
  const exe = name => '/opt/homebrew/bin/' + name
  execFileSync(exe('ffmpeg'), ['-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24',
    '-f', 'lavfi', '-i', 'anullsrc', '-t', '3', '-c:v', 'libx264', '-c:a', 'aac', input])
  const bytes = await readFile(input)
  const cmd = { op: 'clip', bytes, start: 0.5, end: 2, mute: true }
  for (const [start, end] of [[0, 4], [-1, 2], [2, 2], [2, 1], ['1', 3], [NaN, 2]]) {
    assert.equal((await run({ ...cmd, start, end })).ok, false)
  }
  assert.deepEqual(await readdir(root), ['original.mp4'])
  for (const mute of [true, false]) {
    const out = await run({ ...cmd, mute })
    assert.equal(out.ok, true, out.error)
    const detail = JSON.parse(execFileSync(exe('ffprobe'), ['-v', 'error', '-show_entries',
      'format=duration:stream=codec_type', '-of', 'json', join(root, out.file)]))
    assert(Math.abs(Number(detail.format.duration) - 1.5) < 0.1)
    assert.equal(detail.streams.some(s => s.codec_type === 'audio'), !mute)
  }
  assert.deepEqual(await readFile(input), bytes)
  assert.equal((await readdir(root)).length, 3)
})

test('multiple cuts follow author order and speed, center crop, preserve audio only when requested', async t => {
  const { run, root } = await setup(t)
  const input = join(root, 'red-blue.mp4')
  const exe = name => '/opt/homebrew/bin/' + name
  execFileSync(exe('ffmpeg'), ['-loglevel', 'error', '-nostdin',
    '-f', 'lavfi', '-i', 'color=red:size=320x192:rate=30:d=2',
    '-f', 'lavfi', '-i', 'color=blue:size=320x192:rate=30:d=2',
    '-f', 'lavfi', '-i', 'anullsrc', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map', '[v]', '-map', '2:a', '-t', '4', '-c:v', 'libx264', '-c:a', 'aac', input])
  const bytes = await readFile(input)
  const blue = { start: 2.5, end: 3.5, speed: 2 }, red = { start: 0.2, end: 1, speed: 0.5 }
  const request = { op: 'clip', bytes, cuts: [blue, red], frame: '9:16', mute: false }
  for (const patch of [{ cuts: [] }, { cuts: Array(9).fill(red) }, { cuts: [null] }, { cuts: ['x'] },
    { cuts: [{ ...red, speed: 0 }] }, { cuts: [{ ...blue, end: 6 }] }, { frame: '123' }, { frame: '9:16,negate' },
    { cuts: [{ ...red, start: -1 }] }, { cuts: [{ ...red, start: '1' }] }, { mute: 1 }]) {
    assert.equal((await run({ ...request, ...patch })).ok, false)
  }
  assert.deepEqual(await readdir(root), ['red-blue.mp4'])
  const inspect = path => JSON.parse(execFileSync(exe('ffprobe'), ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,width,height,duration', '-of', 'json', path]))
  for (const mute of [true, false]) {
    const out = await run({ ...request, mute })
    assert.equal(out.ok, true, out.error)
    const dest = join(root, out.file)
    const detail = inspect(dest)
    assert.equal(detail.streams[0].width, 108)
    assert.equal(detail.streams[0].height, 192)
    assert.equal(detail.streams.some(s => s.codec_type === 'audio'), !mute)
    assert(Math.abs(Number(detail.format.duration) - 2.1) < 0.08)
    for (const stream of detail.streams) assert(Math.abs(Number(stream.duration) - 2.1) < 0.08)
    const rgb = n => execFileSync(exe('ffmpeg'), ['-loglevel', 'error', '-nostdin', '-ss', String(n), '-i', dest,
      '-vf', 'scale=2:2', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
    const first = rgb(0.2), last = rgb(1.6)
    assert(first[2] > 200 && first[0] < 32)
    assert(last[0] > 200 && last[2] < 32)
    if (mute) {
      const repeat = await run({ op: 'clip', bytes: await readFile(dest), cuts: [red, red], mute: false, frame: '1:1' })
      assert.equal(repeat.ok, true, repeat.error)
      const info = inspect(join(root, repeat.file))
      assert.equal(info.streams.length, 1)
      assert.equal(info.streams[0].width, info.streams[0].height)
    }
  }
  assert.deepEqual(await readFile(input), bytes)
  assert((await readdir(root)).every(name => name.endsWith('.mp4')))
})

test('cut captions render only inside the intended segment. SRT uses the retimed output and rejects bad cues', async t => {
  const { run, root } = await setup(t)
  const input = join(root, 'dark.mp4')
  const exe = '/opt/homebrew/bin/ffmpeg'
  execFileSync(exe, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=black:size=480x270:rate=30:d=2', '-c:v', 'libx264', input])
  const bytes = await readFile(input)
  const one = { start: 1, end: 2, speed: 2 }
  const two = { start: 0, end: 1, speed: 1, caption: { text: '留白 100% %{n}\n第二行', position: '顶部', tone: '白色' } }
  const cmd = { op: 'clip', bytes, cuts: [one, two], mute: true }
  const movie = await run(cmd)
  assert(movie.ok, movie.error)
  const luminance = (file, time) => {
    const frame = execFileSync(exe, ['-v', 'error', '-ss', time, '-i', join(root, file), '-frames:v', '1',
      '-vf', 'crop=480:120:0:0,format=gray', '-f', 'rawvideo', '-'])
    return frame.filter(value => value > 140).length
  }
  assert.equal(luminance(movie.file, '0.2'), 0)
  assert(luminance(movie.file, '0.9') > 100)
  const only = await run({ ...cmd, cuts: [two] })
  assert(only.ok && luminance(only.file, '0.3') > 100)
  const out = await run({ ...cmd, op: 'subtitles' })
  assert(out.ok, out.error)
  assert.match(out.file, /\.srt$/)
  assert.equal(await readFile(join(root, out.file), 'utf8'), '1\n00:00:00,500 --> 00:00:01,500\n留白 100% %{n}\n第二行\n\n')
  for (const patch of [{ text: 'a'.repeat(42) }, { text: 'a\0' }, { text: '1\n2\n3' }, { position: 'anything' },
    { text: 'a --> b' }, { text: 'x\n\n' }, { tone: 'other' }]) {
    assert.equal((await run({ ...cmd, cuts: [{ ...two, caption: { ...two.caption, ...patch } }] })).ok, false)
  }
  assert.deepEqual(await readFile(input), bytes)
  assert.equal((await readdir(root)).length, 4)
})

test('preparing a project can read only its own exported PNG without creating a missing export folder', async t => {
  const { root, run } = await setup(t)
  const { writeFile, stat } = await import('node:fs/promises')
  const file = 'MediaDesk-12345678-1234-1234-1234-123456789abc.png'
  const request = { op: 'read', file }
  await writeFile(join(root, file), Buffer.from([1, 2]))
  assert.deepEqual((await run(request)).bytes, Buffer.from([1, 2]))
  const missing = join(root, 'other')
  assert.equal((await processMedia(request, missing)).ok, false)
  await assert.rejects(stat(missing), { code: 'ENOENT' })
  const { isAlbumRead } = await import('../src/studio-media.ts')
  assert.equal(isAlbumRead(request), true)
  for (const op of ['preview', 'reveal', 'list', 'write', 'firstCue', 'unpack']) {
    assert.equal(isAlbumRead({ op, file }), false)
  }
  for (const name of ['../' + file, join(root, file), file.replace('.png', '.md'), undefined]) {
    assert.equal(isAlbumRead({ op: 'read', file: name }), false)
  }
})
