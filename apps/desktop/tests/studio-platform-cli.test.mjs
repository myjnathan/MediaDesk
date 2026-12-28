/** Run the desktop handoff entry with synthetic CLI output. Never inspect an installed account. */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, beforeEach } from 'node:test'

const home = await mkdtemp(join(tmpdir(), 'station-test-'))
const bin = join(home, '.local', 'bin')
const command = join(bin, 'douyin-interact-bridge-cli')
const savedHome = process.env.HOME
process.env.HOME = home
const fixture = new URL('data:text/javascript,' + encodeURIComponent(`
  export const app = {}, shell = {}, session = {}, WebContentsView = class {}, BrowserWindow = class {}
  export const calls = [], replies = []
  export function execFile(path, args, options, done) {
    calls.push({ path, args, options })
    const { response, failure, wait } = replies.shift() ?? {}
    const finish = () => done(failure, typeof response === 'string' ? response : JSON.stringify(response), 'PRIVATE')
    if (wait) options.signal.addEventListener('abort', finish, { once: true })
    else queueMicrotask(finish)
    return { stdin: { end() {} } }
  }
`))
const hooks = registerHooks({ resolve(name, context, next) {
  if (['electron', 'node:child_process'].includes(name)) return { shortCircuit: true, url: fixture.href }
  return next(name, context)
} })
const { StudioPlatforms } = await import('../src/studio-platform-windows.ts')
const { calls, replies } = await import(fixture.href)
hooks.deregister()
const owner = Object.assign(new EventEmitter(), { isDestroyed: () => false })
const app = new StudioPlatforms(join(home, 'exports'))
const read = (op = 'station-check') => app.handle(owner, { op, platform: 'douyin' })
const release = { response: { ok: true, channel: 'release', version: '1.2.3', skills: [{ dir: 'PRIVATE' }] } }
const granted = { response: { ok: true, logged_in: true, access_granted: true, token: 'PRIVATE' } }
const binary = Buffer.from(process.platform === 'linux' ? '7f454c46' : 'cffaedfe', 'hex')
await mkdir(bin, { recursive: true })
after(async () => {
  if (savedHome === undefined) delete process.env.HOME
  else process.env.HOME = savedHome
  await rm(home, { recursive: true, force: true })
})
beforeEach(async () => {
  calls.length = 0
  replies.length = 0
  await rm(command, { force: true })
  await writeFile(command, binary, { mode: 0o700 })
})

test('missing, symbolic and script executables are not run', async () => {
  await rm(command)
  assert.deepEqual(await read(), { kind: 'station', state: 'missing' })
  await symlink('/bin/echo', command)
  assert.equal((await read()).state, 'blocked')
  await rm(command)
  await writeFile(command, '#!/bin/sh', { mode: 0o700 })
  assert.equal((await read()).state, 'blocked')
  assert.equal(calls.length, 0)
})

test('only release clients with explicit access can return cloud works', async () => {
  for (const [results, expected] of [
    [[{ response: { ok: true, version: '1.0', channel: 'test' } }], 'incompatible'],
    [[release, { failure: { code: 4 }, response: { url: 'PRIVATE' } }], 'signed-out'],
    [[release, { response: { logged_in: true, access_granted: false, status_code: '40380' } }], 'denied'],
    [[release, { response: { logged_in: true } }], 'unavailable'],
    [[release, { response: { ...granted.response, status_code: 503 } }], 'unavailable'],
    [[release, { response: { ...granted.response, ok: 'false' } }], 'unavailable'],
    [[release, { failure: { killed: true }, response: granted.response }], 'unavailable'],
    [[release, granted, { response: { status_code: 40380, ok: false } }], 'denied'],
    [[release, granted, { response: 'PRIVATE' }], 'unavailable'],
    [[release, granted, { response: { ok: true } }], 'unavailable'],
  ]) {
    const count = results.length
    calls.length = 0
    replies.push(...results)
    const result = await read('station-list')
    assert.equal(result.state, expected)
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
    assert.equal(calls.length, count)
  }
})

test('check never reads works. list rechecks access and exposes at most ten bounded titles and statuses', async () => {
  replies.push(release, granted)
  assert.deepEqual(await read(), { kind: 'station', state: 'ready', version: '1.2.3' })
  const tasks = Array.from({ length: 13 }, (_, i) => ({ title: '作品' + i, status: '处理中', token: 'PRIVATE' }))
  replies.push(release, granted, { response: { ok: true, tasks } })
  const result = await read('station-list')
  assert.equal(result.state, 'works')
  assert.deepEqual(result.tasks, tasks.slice(0, 10).map(({ title, status }) => ({ title, status })))
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
  assert.deepEqual(calls.map(c => c.args), [['version', '--json'], ['auth', 'status', '--require-access', '--json'],
    ['version', '--json'], ['auth', 'status', '--require-access', '--json'], ['list', '--json']])
  for (const { path, options } of calls) {
    assert.equal(path, command)
    assert.equal(options.shell, false)
    assert.deepEqual(Object.keys(options.env).sort(), ['HOME', 'LANG', 'PATH'])
    assert.equal(options.env.HOME, home)
    assert(options.timeout > 0 && options.timeout <= 10000)
    assert(options.maxBuffer > 0 && options.maxBuffer <= 1024 * 1024)
  }
  replies.push(release, granted, { response: { ok: true, tasks: [] } })
  assert.deepEqual((await read('station-list')).tasks, [])
  assert.equal(owner.listenerCount('closed'), 0)
})

test('switching projects cancels an in-flight check before any further reads', async () => {
  replies.push({ ...release, wait: true }, granted)
  const pending = read('station-list')
  for (let i = 0; i < 100 && !calls.length; ++i) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(calls.length, 1)
  assert.equal((await read()).kind, 'manual')
  owner.emit('hide')
  assert.equal((await pending).state, 'unavailable')
  assert.equal(calls.length, 1)
  assert.equal(owner.listenerCount('hide'), 0)
})
