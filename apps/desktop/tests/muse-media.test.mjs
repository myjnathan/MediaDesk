import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { processMedia } from '../src/studio-media.ts'
const root = mkdtempSync(join(tmpdir(), 'muse-check-'))
const cue = '1\r\n00:00:01,240 --> 00:00:02,920\r\n第一阵春风\r\n落在湖面\r\n\r\n2\r\n00:00:03,200 --> 00:00:03,800\r\n第二条\r\n'
const read = (data, source = 'subtitle') => processMedia({ op: 'firstCue', source, bytes: Buffer.from(data) }, join(root, 'exports'))
try {
  await test('first readable subtitle, accurate timing, no executable markup', async () => {
    const result = await read('\ufeff' + cue)
    assert.equal(result.ok, true, result.error)
    assert.equal(result.text, '第一阵春风\n落在湖面')
    assert.equal(result.timing, '00:00:01.240 → 00:00:02.920')
    const vtt = await read('WEBVTT\n\n00:04.010 --> 00:05.020 line:3\n<i>晚风</i>\n\n00:00.020 --> 00:03.200\n旧时光')
    assert.equal(vtt.text, '旧时光')
    assert.equal((await read('WEBVTT\n\n00:04.010 --> 00:05.020 line:3\n<i>晚风</i>')).text, '晚风')
  })
  await test('bad source and invalid ranges stay unavailable', async () => {
    for (const text of ['00:62.300 --> 00:64.300\n错', '00:02.001 --> 00:02.000\n错', '坏文件', '']) {
      assert.equal((await read(text)).ok, false)
    }
    assert.equal((await read(cue, 'unknown')).ok, false)
  })
  await test('MP4 subtitle and no subtitle, no saved material', async () => {
    const raw = join(root, 'plain.mp4')
    const input = join(root, 'source.srt')
    const sub = join(root, 'with.mp4')
    writeFileSync(input, cue)
    const encode = args => execFileSync('ffmpeg', ['-loglevel','error', ...args])
    encode(['-f','lavfi','-i','color=black:s=480x270:d=4','-c:v','libx264',raw])
    encode(['-i',raw,'-i',input,'-c:v','copy','-c:s','mov_text',sub])
    const result = await read(readFileSync(sub), 'video')
    assert.equal(result.text, '第一阵春风\n落在湖面')
    assert.equal(result.timing, '00:00:01.240 → 00:00:02.920')
    assert.equal((await read(readFileSync(raw), 'video')).noTrack, true)
    assert.deepEqual(readdirSync(join(root, 'exports')), [])
    const file = 'MediaDesk-e32856d6-8680-4ebf-b7cb-38b70c779e0a.mp4'
    const folder = join(root,'exports')
    writeFileSync(join(folder,file),readFileSync(sub))
    const op = { op:'firstCue',source:'video',file }
    assert.equal((await processMedia(op,folder)).text, '第一阵春风\n落在湖面')
    assert.equal((await processMedia({...op,file:'../with.mp4'},folder)).ok,false)
    assert.equal((await processMedia({...op,bytes:readFileSync(raw)},folder)).ok,false)
    assert.deepEqual(readFileSync(join(folder,file)),readFileSync(sub))
    assert.deepEqual(readdirSync(folder),[file])
  })
} finally { rmSync(root, { recursive: true, force: true }) }
