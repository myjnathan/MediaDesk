/** Isolated checks for each M14 contract, run inside a linked Git worktree. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = dirname(resolve(execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()))
const stage = process.argv[2]
const run = (bin,...args) => execFileSync(bin,args,{stdio:'inherit'})
if (stage === 'FLOW') {
  const { chromium } = createRequire(join(root,'apps/web/package.json'))('playwright')
  const executablePath = process.env.ALCA_CHROME
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}) })
  try {
    const page = await browser.newPage()
    await page.route(/^https?:/,route=>route.abort())
    await page.goto(pathToFileURL(join(import.meta.dirname,'flow.html')).href)
    page.setDefaultTimeout(3500)
    const button = id=>page.locator('#'+id).click()
    const title = page.locator('#title')
    await button('prepare')
    const before = await title.inputValue()
    await title.fill('手写标题')
    await button('suggest')
    const status = page.locator('#status')
    assert.match(await status.innerText(),/重新准备|已失效|待更新/)
    assert.equal(await title.inputValue(),'手写标题')
    await button('keep')
    assert.equal(await title.inputValue(),'手写标题')
    await button('suggest')
    await button('apply')
    assert(!['手写标题',before,''].includes(await title.inputValue()))
    await button('prepare')
    assert.match(await status.innerText(),/已准备/)
    await button('warm')
    await page.locator('#body').fill('保留手动正文')
    await button('undo')
    assert.equal(await page.locator('#body').inputValue(),'保留手动正文')
    assert.match(await status.innerText(),/重新准备|已失效|待更新/)
  } finally { await browser.close() }
} else {
  const layout = 'packages/client/ui-layout/tests/'
  const workspace = 'packages/client/ui-workspace/tests/'
  for (const rel of ['','packages/client/ui-layout','packages/client/ui-workspace','apps/web','apps/desktop']) {
    const path = join(rel,'node_modules')
    if (!existsSync(path) && existsSync(join(root,path))) symlinkSync(join(root,path),path,'dir')
  }
  const unit = (...tests) => run(process.execPath,'--test',...tests)
  const ui = (...tests) => run(join(root,'node_modules/.bin/vitest'),'run','--maxWorkers=1',...tests)
  switch (stage) {
    case 'HOST':
      unit(...['m8-single-app','m11-switch','studio-seed','mediadesk-studio-transport'].map(n=>'apps/desktop/tests/'+n+'.test.mjs'))
      break
    case 'MERGE':
      unit(layout+'studio-merge.test.mjs')
      ui(layout+'studio-actions.client.spec.ts')
      break
    case 'CHAT':
      ui(workspace+'recent-views.client.spec.ts',workspace+'workspace-browser.client.spec.tsx')
      break
    case 'TEXT':
      ui(layout+'studio-requests.client.spec.tsx',layout+'studio-actions.client.spec.ts')
      break
    case 'MEDIA':
      ui(layout+'m12-media.client.spec.tsx',layout+'studio-delivery.client.spec.ts',layout+'app-frame.client.spec.tsx')
      break
    default: throw Error('Unknown check')
  }
}
