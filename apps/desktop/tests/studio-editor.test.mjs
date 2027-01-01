/** No app is launched. Exercise the real signed macOS target and intercept only LaunchServices. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { join, basename } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { editorTarget, openEditorCopy } from '../src/studio-editor.ts'

const editor = 'QuickTime Player'
const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.mp4'
const video = Buffer.from([0, 0, 0, 32, 102, 116, 121, 112, 105, 115, 111, 109])

test('known macOS target only, copy before handover, preserve original', async t => {
  const root = await mkdtemp(join(tmpdir(), 'studio-editor-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const exports = join(root, 'Exports')
  await mkdir(exports)
  await writeFile(join(exports, file), video)
  assert.equal(await editorTarget('../editor.app'), undefined)
  const target = await editorTarget(editor)
  assert.equal(target, '/System/Applications/QuickTime Player.app')
  const calls = []
  const send = async (app, copy) => { calls.push([app, copy]) }
  for (const invalid of [{ file, editor: '/System/Applications/QuickTime Player.app' }, { file: '../' + file, editor },
    { editor, file: file.replace('mp4', 'png') }]) {
    assert.equal((await openEditorCopy(root, invalid, send)).ok, false)
  }
  assert.equal(calls.length, 0)
  const result = await openEditorCopy(root, { file, editor }, send)
  assert.equal(result.ok, true)
  assert.equal(result.application, target)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], target)
  assert.equal(basename(calls[0][1]), result.name)
  assert.equal(calls[0][1], join(root, 'Projects', result.name))
  assert.deepEqual(await readFile(calls[0][1]), video)
  await writeFile(calls[0][1], 'edited')
  assert.deepEqual(await readFile(join(exports, file)), video)
  const denied = await openEditorCopy(root, { file, editor }, async () => { throw Error('did not confirm') })
  assert.equal(denied.ok, false)
  assert.notEqual(denied.name, result.name)
  assert.deepEqual(await readFile(join(root, 'Projects', denied.name)), video)
  const link = file.replace('1111', '2222')
  await symlink(join(exports, file), join(exports, link))
  assert.equal((await openEditorCopy(root, { file: link, editor }, send)).ok, false)
  assert.equal(calls.length, 1)
})

test('photography handoff scopes saved PNGs to the exact work, source and signed app', async t => {
  const root = await mkdtemp(join(tmpdir(), 'studio-photo-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = file.replace('mp4','png')
  await mkdir(join(root,'Exports'))
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const path = join(root,'Exports',source)
  await writeFile(path,original)
  const req = { op:'photo-open', editor:'预览', file:source, scope:'article-a', ticket:'11111111-1111-4111-8111-111111111111' }
  const inspect = { ...req, op:'photo-read' }
  const calls = []
  const send = async (app,copy) => { calls.push([app,copy]) }
  const run = input => openEditorCopy(root,input,send)
  const opened = await run(req)
  assert.equal(opened.ok,true)
  const copy = calls[0][1]
  assert.equal(calls[0][0],'/System/Applications/Preview.app')
  assert.deepEqual(await readFile(copy),original)
  assert.equal((await run(inspect)).changed,false)
  assert.equal((await run(req)).ok,false)
  assert.equal(calls.length,1)
  const updated = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  await writeFile(copy,updated)
  for (const patch of [{ scope:'article-b' },{ editor:'Adobe Photoshop' },{ ticket:'../' },{ editor:'QuickTime Player' }]) {
    assert.equal((await run({ ...inspect,...patch })).ok,false)
  }
  const result = await run(inspect)
  assert.equal(result.changed,true)
  assert.deepEqual(Buffer.from(result.bytes),updated)
  assert.deepEqual(await readFile(path),original)
  await writeFile(copy,updated.subarray(0,36))
  assert.equal((await run(inspect)).ok,false)
  await rm(copy)
  await symlink(path,copy)
  assert.equal((await run(inspect)).ok,false)
})
