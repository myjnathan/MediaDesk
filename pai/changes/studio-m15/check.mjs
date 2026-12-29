/** Isolated checks for each M15 contract, run inside a linked Git worktree. */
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
    const chat = page.locator('#chat')
    await chat.fill('写到一半')
    await button('arrive')
    assert(await chat.isVisible())
    assert.equal(await chat.inputValue(),'写到一半')
    await button('media')
    await page.locator('#instruction').fill('调暖一点')
    await button('back')
    assert.equal(await chat.inputValue(),'写到一半')
    await button('other')
    assert.equal(await chat.inputValue(),'')
    await button('first')
    assert.equal(await chat.inputValue(),'写到一半')
  } finally { await browser.close() }
} else {
  const layout = 'packages/client/ui-layout/tests/'
  const workspace = 'packages/client/ui-workspace/tests/'
  for (const rel of ['','packages/client/ui-layout','packages/client/ui-conversation','packages/client/ui-workspace','apps/web','apps/desktop']) {
    const path = join(rel,'node_modules')
    if (!existsSync(path) && existsSync(join(root,path))) symlinkSync(join(root,path),path,'dir')
  }
  const unit = (...tests) => run(process.execPath,'--test',...tests)
  const ui = (...tests) => run(join(root,'node_modules/.bin/vitest'),'run','--maxWorkers=1',...tests)
  switch (stage) {
    case 'HOST':
      unit(...['m8-single-app','m11-switch','studio-seed','mediadesk-studio-transport'].map(n=>'apps/desktop/tests/'+n+'.test.mjs'))
      ui('apps/desktop/tests/main-startup.spec.ts','apps/desktop/tests/backend-controller.spec.ts')
      break
    case 'CHAT':
      ui(workspace+'recent-views.client.spec.ts',workspace+'workspace-browser.client.spec.tsx',workspace+'workspaces-service.client.spec.ts','packages/client/ui-conversation/tests/input-bar.client.spec.tsx',layout+'m12-media.client.spec.tsx')
      break
    default: throw Error('Unknown check')
  }
}
