/** Local macOS arm64 preview journey. Run explicitly after packaging with MEDIADESK_LOCAL=1. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, realpathSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const {chromium}=createRequire(process.cwd()+'/apps/web/package.json')('playwright')

const base = process.env.M5_APP_DIR || fileURLToPath(new URL('../../desktop/.desktop-build/targets/mac-arm64/mediadesk-preview/mac-arm64/', import.meta.url))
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

async function launch(reopen,profile=primary) {
  const { HOME, USER, PATH, TMPDIR } = process.env
  let uploads = 0
  const receiver = createServer((request, response) => {
    uploads++
    request.resume()
    response.writeHead(200).end()
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  const endpointUrl = 'http://127.0.0.1:' + String(receiver.address().port) + '/logs'
  const child = spawn(executable, ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--lang=zh-CN'], {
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
    const windows = () => browser.contexts()[0].pages()
    const first = await until(() => windows().find(window =>
      window.url().includes('welcome.html') || window.url().startsWith('dsh-app://app/')), 'first application window')
    assert(!first.url().includes('welcome.html'), 'S1: API onboarding intercepted the creator')
    page = first
    page.setDefaultTimeout(12000)
    await page.getByRole('navigation', { name: '工作空间' }).waitFor()
    assert(!windows().some(window => window.url().includes('welcome.html')))
    assert.doesNotMatch(await page.locator('body').innerText(), /DeepSeek Harness|\bDSH\b|输入 API Key/i)
    assert(existsSync(join(profile, 'harness/profiles/desktop')))
    assert(!existsSync(unrelated))
    assert((await page.title()).includes('MediaDesk'))
    await page.getByRole('navigation',{name:'我的项目'}).waitFor({timeout:4000})
    await inspect(page,'home')
    const action = name=>page.getByRole('button',{name,exact:true})
    const composer = page.locator('[data-composer-input][contenteditable=true]:visible').first()
    const write = async text=>{
      await action('编辑文案').click()
      await page.getByRole('textbox',{name:'正文',exact:true}).fill(text)
      await action('保存版本').click()
      await page.getByText(text,{exact:true}).waitFor()
    }
    const name='画面日记'
    const marker='主项目待写的导语'
    const textA='落日映在第一份副本。',textB='相同标题，另一份正文。'
    await composer.waitFor()
    if(reopen==='B'){
      await page.getByRole('navigation',{name:'我的项目'}).getByRole('button',{name,exact:true}).waitFor()
      assert(!(await page.locator('body').innerText()).includes(textA))
      assert(!(await composer.innerText()).includes(marker))
      await write(textB)
      await inspect(page,'project-b')
      await action('引用资料').click()
      const pick=page.getByRole('region',{name:/^(引用资料|文件预览)$/})
      await pick.getByText(/暂无工作副本/).waitFor()
      await pick.getByRole('button',{name:'返回作品'}).click()
      console.log('PASS B project, same title independent content and no A file')
    } else if(reopen==='B2'||reopen==='A2'){
      await page.getByText(reopen==='B2'?textB:textA,{exact:true}).waitFor()
      assert(!(await page.locator('body').innerText()).includes(reopen==='B2'?textA:textB))
      await inspect(page,'reopened-'+reopen)
      console.log('PASS restart',reopen)
    } else {
      await write(textA)
      await composer.click()
      await page.keyboard.insertText(marker)
      const folder=join(profile,'Studio','Exports')
      const {mkdirSync,writeFileSync}=await import('node:fs')
      mkdirSync(folder,{recursive:true})
      writeFileSync(join(folder,'MediaDesk-7777aaaa-4444-4444-9999-eeeeeeeeeeee.txt'),'红杉林独有的文字')
      await action('引用资料').click()
      const pick=page.getByRole('region',{name:/^(引用资料|文件预览)$/})
      await pick.getByRole('button',{name:/^MediaDesk-7777/}).click()
      assert.equal(await pick.getByRole('textbox',{name:'文件内容'}).inputValue(),'红杉林独有的文字')
      await inspect(page,'reference')
      await pick.getByRole('button',{name:'引用到草稿'}).click()
      await pick.waitFor({state:'hidden',timeout:4500})
      assert((await composer.innerText()).includes(marker))
      assert((await composer.innerText()).includes('红杉林独有的文字'))
      await composer.click()
      await page.keyboard.press('Meta+z')
      await delay(400)
      assert.equal((await composer.innerText()).trim(),marker)
      await page.keyboard.press('Meta+Shift+z')
      await delay(400)
      assert((await composer.innerText()).includes('红杉林独有的文字'))
      console.log('PASS undo and redo do not lose the author draft')
      const collection=join(root,'旅行素材')
      mkdirSync(join(collection,'场记'),{recursive:true})
      writeFileSync(join(collection,'场记','步行.md'),'步道经过松林。')
      writeFileSync(join(collection,'.内部.md'),'不应出现的文件')
      writeFileSync(join(collection,'私人.key'),'不应读取')
      await action('引用资料').click()
      const folderInput=pick.locator('input[webkitdirectory]')
      await folderInput.waitFor({state:'attached',timeout:2500})
      await folderInput.setInputFiles(collection)
      await pick.getByRole('button',{name:/旅行素材.*步行.md/}).waitFor()
      assert.doesNotMatch(await pick.innerText(),/内部.md|私人.key/)
      await inspect(page,'folder')
      await pick.getByRole('button',{name:/旅行素材.*步行.md/}).click()
      assert.equal(await pick.getByRole('textbox',{name:'文件内容'}).inputValue(),'步道经过松林。')
      await pick.getByRole('button',{name:'引用到草稿'}).click()
      await pick.waitFor({state:'hidden'})
      assert((await composer.innerText()).includes('步道经过松林。'))
      assert((await composer.innerText()).includes(marker))
      await action('引用资料').click()
      await pick.getByRole('button',{name:'移除文件夹'}).click()
      assert.doesNotMatch(await pick.innerText(),/步行.md/)
      await pick.getByRole('button',{name:'返回作品'}).click()
      console.log('PASS folder tree, hidden and unsupported excluded, append to draft, detach')
      await action('新项目').click()
      const dialog=page.getByRole('dialog',{name:'新建项目'})
      await dialog.getByLabel('项目名称').fill('我的工作室')
      await dialog.getByRole('button',{name:'创建并打开'}).click()
      await dialog.getByText(/已有同名项目/).waitFor()
      await inspect(page,'duplicate')
      await dialog.getByLabel('项目名称').fill(name)
      await dialog.getByRole('button',{name:'创建并打开'}).click()
      await action(name).waitFor()
      const projects=join(profile,'MediaDesk Projects')
      const dir=join(projects,readdirSync(projects)[0])
      assert(dir.startsWith(root+'/'))
      const childPids=()=>execFileSync('/bin/ps',['-axww','-o','pid=,command='],{encoding:'utf8'}).split('\n').filter(line=>line.includes(executable+' --user-data-dir='+dir+' --lang=zh-CN')).map(line=>Number(line.trim().split(' ')[0])).filter(x=>Number.isSafeInteger(x)&&x>1)
      try{
        await until(()=>existsSync(join(dir,'harness/profiles/desktop')),'parallel project opened')
        await delay(4000)
        assert.equal(childPids().length,1)
        await action(name).click()
        await delay(3500)
        assert.equal(childPids().length,1)
        await inspect(page,'two-projects')
        console.log('PASS simultaneous windows, duplicate refused, reuse existing profile')
      }finally{ for(const pid of childPids())process.kill(pid,'SIGTERM') }
      await until(()=>!childPids().length,'test project closed')
      await delay(650)
      await launch('B',dir)
      await launch('B2',dir)
      assert((await composer.innerText()).includes(marker))
      await page.getByText(textA,{exact:true}).waitFor()
      console.log('PASS A retained unsent reference while B ran')
    }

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
await launch(false)
await launch('A2')
console.log('PASS M5')
