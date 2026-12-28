/** Local macOS arm64 preview journey. Run explicitly after packaging with MEDIADESK_LOCAL=1. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, realpathSync, mkdtempSync, readFileSync, } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const {chromium}=createRequire(process.cwd()+'/apps/web/package.json')('playwright')

const base = process.env.M8_APP_DIR || fileURLToPath(new URL('../../desktop/.desktop-build/targets/mac-arm64/mediadesk-preview/mac-arm64/', import.meta.url))
const executable = join(base, 'MediaDesk Preview.app/Contents/MacOS/MediaDesk Preview')
assert(existsSync(executable), 'Build the local preview first')
const nativeRoot = join(base, 'MediaDesk Preview.app/Contents/Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-cua-macos/native/bin/darwin-arm64')
const receipt = JSON.parse(readFileSync(join(nativeRoot, 'current.json'), 'utf8'))
assert.equal(receipt.variant, 'mediadesk', 'Do not launch an official CUA helper in the preview')
const helper = join(nativeRoot, receipt.bundle, 'MediaDesk Computer Use.app')
execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R=identifier "com.myjnathan.mediadesk.preview.computer-use"', helper])
const root = realpathSync(mkdtempSync(join(tmpdir(), 'mediadesk-journey-')))
const primary = join(root, 'profile')
const unrelated = join(root, 'unrelated')
console.log('Isolated test directory', root)

async function inspect(page, name) {
  await page.screenshot({ path: join(root, name + '.png'), scale: 'css' })
}

async function launch(profile=primary) {
  const { PATH } = process.env;const HOME=root,USER='test',TMPDIR=root
  let uploads = 0
  const receiver = createServer((request, response) => {
    uploads++
    request.resume()
    response.writeHead(200).end()
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  const endpointUrl = 'http://127.0.0.1:' + String(receiver.address().port) + '/logs'
  const child = spawn(executable, ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--lang=zh-CN','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'], {
    env: { HOME, USER, PATH, TMPDIR, LANG: 'zh_CN.UTF-8', DSH_HOME: unrelated,
      DSH_PRODUCT_ANALYTICS_OTLP_URL: endpointUrl, DSH_TELEMETRY_MODE: 'PRODUCT', DSH_TELEMETRY_DISABLED: '' },
    cwd: root, stdio: ['ignore', 'ignore', 'pipe'],
  })
  const exited = once(child, 'exit')
  let endpoint
  let browser
  let page
  child.stderr.on('data', chunk => {
    endpoint ??= chunk.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1]
  })
  async function until(get, label) {
    const end = Date.now() + 45000
    while (Date.now() < end && child.exitCode === null && !child.signalCode) {
      const result = get()
      if (result) return result
      await delay(150)
    }
    throw new Error('Unavailable in the test instance: ' + label)
  }
  try {
    browser = await chromium.connectOverCDP(await until(() => endpoint, 'Electron renderer'))
    const windows = () => browser.contexts().flatMap(c=>c.pages())
    const first = await until(() => windows().find(window =>
      window.url().includes('welcome.html') || window.url().startsWith('dsh-app://app/')), 'first application window')
    assert(!first.url().includes('welcome.html'), 'S1: API onboarding intercepted the creator')
    page = first
    page.setDefaultTimeout(12000)
    const started = Date.now()
    await page.getByRole('navigation', { name: '工作空间' }).waitFor({timeout:60000})
    console.log('navigation after renderer found in ms',Date.now()-started)
    assert(!windows().some(window => window.url().includes('welcome.html')))
    assert.doesNotMatch(await page.locator('body').innerText(), /DeepSeek Harness|\bDSH\b|输入 API Key/i)
    assert(existsSync(join(profile, 'harness/profiles/desktop')))
    assert(!existsSync(unrelated))
    assert((await page.title()).includes('MediaDesk'))
    await page.getByRole('navigation',{name:'我的项目'}).waitFor({timeout:4000})
    await inspect(page,'home')
    await page.setViewportSize({width:1440,height:900})
    const action=name=>page.getByRole('button',{name,exact:true}).first()
    const nav=page.getByRole('navigation',{name:'我的项目'})
    await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor()
    await delay(400)
    const rail=await nav.boundingBox()
    const ext=await action('扩展中心').boundingBox()
    const feature=await page.evaluate(()=>typeof window.mediaDeskStudio?.subscribe)
    console.log('initial geometry and toolkit',{rail,ext,feature})
    assert(rail?.width<320 && rail?.height>400&&ext?.x<300 && feature==='function','left extensions and live toolkit unavailable')
    const project = '同一应用的栏目'
    const notes = ['甲草稿，保留标点。','乙项目独立']
    const typing = target => target.locator('[data-composer-input][contenteditable=true]:visible').first()
    const choose = (target,name)=>target.getByRole('navigation',{name:'我的项目'}).getByRole('button',{name,exact:true})
    const list = () => browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url().startsWith('dsh-app://app/'))
    const check = async (target, name, pages) => {
      await choose(target,name).and(target.locator('[aria-current="true"]')).waitFor({timeout:20000})
      await target.waitForFunction(()=>document.visibilityState==='visible',null,{timeout:15000})
      assert.equal(list().length,pages)
      const processes=execFileSync('ps',['-axo','pid,command'],{encoding:'utf8'}).split('\n')
        .filter(s=>s.includes(executable+' ') && s.includes('--user-data-dir=') && !s.includes('--type=') && !s.includes(' Contents/Frameworks/') && s.includes(root))
      assert.equal(processes.length,1)
      assert.equal(Number(processes[0].trim().split(' ')[0]),child.pid)
      console.log('project',name,'app pid',child.pid,'renderers',pages)
    }
    const windowId = () => execFileSync('/usr/bin/swift',['-e',`
      import CoreGraphics
      import Foundation
      let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String:Any]] ?? []
      for row in rows where row["kCGWindowOwnerPID"] as? Int == ${child.pid} && row["kCGWindowLayer"] as? Int == 0 {
        if let rect = row["kCGWindowBounds"] as? [String:Any], let w = rect["Width"] as? Double, w > 500 {
          print(row["kCGWindowNumber"]!)
        }
      }`], {encoding:'utf8'}).trim()
    await check(first,'我的工作室',1)
    const original = windowId()
    assert.match(original,/^\d+$/)
    const firstTime = await first.evaluate(()=>performance.timeOrigin)
    await typing(first).fill(notes[0])
    await action('新项目').click()
    await page.getByLabel('项目名称').fill(project)
    await action('创建并打开').click()
    const second=await until(()=>list().find(p=>p!==first),'second project in the original application')
    second.setDefaultTimeout(16000)
    page=second
    await check(second,project,2)
    const secondTime = await second.evaluate(()=>performance.timeOrigin)
    assert.equal(windowId(),original,'Switch replaced the native workspace')
    await typing(second).waitFor()
    assert(!(await typing(second).innerText()).includes(notes[0]))
    await typing(second).fill(notes[1])
    await inspect(second,'second')
    for (let n=0; n<2; n++){
      await choose(second,'我的工作室').click()
      await check(first,'我的工作室',2)
      assert.equal((await typing(first).innerText()).trim(),notes[0])
      await choose(first,project).click()
      await check(second,project,2)
      assert.equal((await typing(second).innerText()).trim(),notes[1])
    }
    assert.equal(windowId(),original)
    assert.equal(await first.evaluate(()=>performance.timeOrigin),firstTime)
    assert.equal(await second.evaluate(()=>performance.timeOrigin),secondTime)
    console.log('PASS one native window',original,'both documents retained, distinct unsent input')

  } catch (error) {
    if (page && !page.isClosed()) await inspect(page, 'failure')
    throw error
  } finally {
    try { await browser?.close() } finally {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM')
      await exited
      receiver.close()
      assert.equal(uploads, 0, 'Preview must not export product events, even when the launch environment requests PRODUCT')
    }
  }
}
await launch()
