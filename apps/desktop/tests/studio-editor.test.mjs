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
