import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { prepareDesktopCli } from '../scripts/prepare-cli.ts'

const run = promisify(execFile)
function fixture(t) {
  const home = mkdtempSync('/tmp/alca-test-')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bin = join(home, 'Resources/runtime/cli')
  prepareDesktopCli(bin, 'darwin')
  mkdirSync(join(home, 'MacOS'))
  symlinkSync(process.execPath, join(home, 'MacOS/Alca'))
  mkdirSync(join(home, 'Resources/app.asar'))
  writeFileSync(join(home, 'Resources/app.asar/package.json'), '{"version":"1.2.3"}')
  const env = { ...process.env, HOME: home, ALCA_USER_DATA: home }
  return { home, invoke: (...args) => run(join(bin, 'bin/alca'), args, { env, timeout: 6000 }) }
}
test('Alca owns its help and version and never returns a stale current file offline', {skip:process.platform!=='darwin'}, async t => {
  const {invoke} = fixture(t)
  assert.match((await invoke('--help')).stdout, /alca studio current/)
  assert.match((await invoke('--version')).stdout, /1\.2\.3/)
  await assert.rejects(invoke('studio','current'), /请.*Alca/)
  await assert.rejects(invoke('studio','delete'), /alca studio current/)
})

test('current is a read on the foreground pane only and rejects a switched target', {skip:process.platform!=='darwin'}, async t => {
  const { serveCurrentStudio } = await import('../src/studio-current.ts')
  const {home, invoke} = fixture(t)
  const data = {id:'draft-1',mediaCount:1,media:['Sample-zh-0.jpg'],selected:1}
  let switchPane = false
  const owner = {
    mainFrame:{}, getURL:()=> 'dsh-app://app/', isDestroyed:()=>false,
    send(topic, request) {
      assert.equal(topic, 'mediadesk:studio-request')
      assert.deepEqual(request.args, { area:'media', action:'get' })
      assert.equal(request.sessionId, '')
      assert.equal('turn' in request, false)
      if (switchPane) current = undefined
      assert(bridge.reply(owner, request.requestId,{ok:true,data}))
      assert.equal(bridge.reply(owner, request.requestId,{ok:true,data}),false)
    },
  }
  let current = owner
  const bridge = serveCurrentStudio(home, ()=>current)
  t.after(bridge.close)
  const answer = await invoke('studio','current')
  assert.deepEqual(JSON.parse(answer.stdout), data)
  switchPane = true
  await assert.rejects(invoke('studio','current'), /请.*Alca/)
})
