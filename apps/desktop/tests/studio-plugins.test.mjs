/** Offline Alca profile lifecycle. The optional signed CLI smoke uses only disposable data. */
import { test } from 'node:test'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { extensions } from '../src/studio-extensions.ts'

const name = 'alca-offline-example'
const base = ['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-desktop-host']
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'alca-offline-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const profile = join(home, 'harness/profiles/desktop')
  mkdirSync(profile, { recursive: true })
  const manifest = join(profile, 'package.json')
  writeFileSync(manifest, JSON.stringify({ private:true, name:'dsh-profile-desktop', dsh:{ profile:{ bundles:base } } }))
  const bundle = join(home, 'trusted bundle')
  mkdirSync(bundle)
  writeFileSync(join(bundle,'package.json'), JSON.stringify({ name, version:'1.0.0', dsh:{bundle:{patch:'./cordis.patch.yml'}} }))
  writeFileSync(join(bundle,'cordis.patch.yml'), '- insert:\n    - id: alca-offline-example\n      name: ./example.mjs\n')
  writeFileSync(join(bundle,'example.mjs'), 'export const name="alca-offline-example"; export function apply() {}')
  const root = join(home, 'Studio/Exports')
  return { home, root, bundle, profile, manifest, read: () => JSON.parse(readFileSync(manifest,'utf8')) }
}

test('the extension list includes the desktop bundle inventory', async t => {
  const { root, profile } = fixture(t)
  const manager = { list: path => { assert.equal(path, profile); return { plugins:[{name, enabled:true}] } } }
  const result = await extensions({ op:'list' }, root, manager)
  assert.deepEqual(result.plugins, [{name, enabled:true}])
})

import { StudioPlugins } from '../src/studio-plugins.ts'
import { cpSync, existsSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
function manager(f, response=1, runtime={node:'/missing', dsh:f.home}) {
  return new StudioPlugins(runtime,{
    showOpenDialog: async () => ({filePaths:[f.bundle]}),
    showMessageBox: async options => {
      assert.equal(options.defaultId,0)
      assert.ok(options.message.includes(name))
      return {response}
    },
  })
}

test('cancel, bad package, tampering and a renderer-supplied path leave the profile intact',async t => {
  const f = fixture(t)
  const original = f.read()
  const request = { op:'plugin', action:'install', path:'/wrong' }
  const cancel = await extensions(request,f.root,manager(f,0))
  assert.match(cancel.text,/取消/)
  assert.equal(manager(f).list(f.profile).pending,'')
  const host = manager(f)
  const queued = await extensions(request,f.root,host)
  assert.match(queued.pending,/待安装/)
  assert.deepEqual(f.read(),original)
  writeFileSync(join(f.bundle,'example.mjs'),'throw Error()')
  await host.apply(f.profile)
  assert.match(host.list(f.profile).pluginError,/未完成/)
  writeFileSync(join(f.bundle,'cordis.patch.yml'),'{ broken')
  assert.equal((await extensions(request,f.root,host)).ok,false)
  assert.equal((await extensions({op:'plugin',action:'remove',id:base[0]},f.root,host)).ok,false)
  assert.deepEqual(f.read(),original)
})

function installed(f) {
  cpSync(f.bundle,join(f.profile,'node_modules',name),{recursive:true})
  writeFileSync(f.manifest, JSON.stringify({...f.read(),dependencies:{[name]:'file:../bundle'},custom:'retained',
    dsh:{profile:{bundles:[...base,name,'other']}}}))
}
test('discovery and restart keep the active list authoritative while toggling one bundle', async t => {
  const f = fixture(t)
  installed(f)
  for (const action of ['disable','enable']) {
    const host = manager(f)
    const active = action === 'disable'
    assert.equal(host.list(f.profile).plugins[0].enabled,active)
    const request = {op:'plugin',action,id:name}
    assert.equal((await extensions(request,f.root,host)).ok,true)
    assert.equal(host.list(f.profile).plugins[0].enabled,active)
    assert.equal((await extensions(request,f.root,host)).ok,false)
    await manager(f).apply(f.profile)
    assert.equal(f.read().custom,'retained')
    assert.equal(f.read().dsh.profile.bundles.includes(name),!active)
    assert.deepEqual(f.read().dsh.profile.bundles.filter(x=>x!==name),[...base,'other'])
  }
})

async function checkLoad(node, f, home, expected) {
  const control = join(f.home,'control.txt')
  const marker = join(f.home,'mounted.txt')
  for (const path of [control,marker]) rmSync(path,{force:true})
  const child = spawn(node, ['--user-data-dir='+f.home, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    '--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=localhost;127.0.0.1;[::1]'], {
    cwd:home, stdio:'ignore', env:{ HOME:home, CFFIXED_USER_HOME:home, USER:'test', PATH:process.env.PATH,
      TMPDIR:home+'/', ZDOTDIR:home, DSH_HOME:join(home,'unrelated'), DSH_AGENTS_HOME:join(home,'agents'),
      DSH_TELEMETRY_DISABLED:'1', DSH_TELEMETRY_MODE:'DISABLED', DEEPSEEK_BASE_URL:'http://127.0.0.1:9',
      HTTP_PROXY:'http://127.0.0.1:9', HTTPS_PROXY:'http://127.0.0.1:9', NO_PROXY:'localhost,127.0.0.1,::1' },
  })
  const exited = once(child,'exit')
  try {
    const limit = Date.now()+30000
    while (!existsSync(control) && child.exitCode === null && Date.now()<limit) await delay(100)
    assert.ok(existsSync(control),'control plugin must load')
    await delay(1000)
    assert.equal(existsSync(marker),expected,'sample plugin actual mount')
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM')
    const kill = setTimeout(()=>{ child.kill('SIGKILL') },5000)
    await exited
    clearTimeout(kill)
  }
}

const app = process.env.ALCA_PLUGIN_SMOKE
test('signed CLI installs and removes a synthetic local package offline', { skip: !app }, async t => {
  const f = fixture(t)
  const runtime = {node:join(app,'Contents/MacOS/Alca'),dsh:join(app,'Contents/Resources/app.asar/dsh')}
  const home = join(f.home,'isolated')
  mkdirSync(home)
  process.env.HOME = home
  process.env.CFFIXED_USER_HOME = home
  writeFileSync(join(f.profile,'pnpm-workspace.yaml'),'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  const markerCode = (id,path) => `import {writeFileSync} from 'node:fs'
export const name=${JSON.stringify(id)}
export function apply(){writeFileSync(${JSON.stringify(join(f.home,path))},'mounted')}`
  writeFileSync(join(f.bundle,'example.mjs'),markerCode(name,'mounted.txt'))
  const control = join(f.home,'control.mjs')
  writeFileSync(control,markerCode('alca-test-control','control.txt'))
  writeFileSync(join(f.profile,'cordis.patch.yml'),'- insert:\n    - id: alca-test-control\n      name: '+pathToFileURL(control).href+'\n')
  const cli = join(runtime.dsh,'node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
  for (const action of ['install','disable','enable','remove']) {
    const host = manager(f,1,runtime)
    const result = await extensions({op:'plugin',action,id:name},f.root,host)
    assert.equal(result.ok,true,JSON.stringify(result))
    await host.apply(f.profile)
    const list = host.list(f.profile)
    assert.equal(list.pluginError,undefined,action+JSON.stringify(list))
    assert.equal(list.plugins.length,action === 'remove' ? 0 : 1)
    assert.equal(f.read().dsh.profile.bundles.includes(name),['install','enable'].includes(action))
    assert.equal(existsSync(join(f.profile,'node_modules',name,'example.mjs')),action !== 'remove')
    const output = execFileSync(runtime.node,['--expose-internals',cli,'plugin','--profile','desktop','list','--depth','0','--json'],{
      cwd:home, env:{HOME:home,CFFIXED_USER_HOME:home,PATH:process.env.PATH,DSH_HOME:join(f.home,'harness'),ELECTRON_RUN_AS_NODE:'1',
        DSH_TELEMETRY_DISABLED:'1',npm_config_ignore_scripts:'true',npm_config_offline:'true'},encoding:'utf8',
    })
    assert.equal(output.includes(name),action !== 'remove')
    if (process.env.ALCA_PLUGIN_LAUNCH === '1') await checkLoad(runtime.node,f,home,['install','enable'].includes(action))
  }
})
