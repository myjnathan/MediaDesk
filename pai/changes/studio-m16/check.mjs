/** Isolated checks for each M16 contract, run inside a linked Git worktree. */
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
    const input=page.locator('#draft')
    await input.fill('海风')
    await button('second')
    assert.equal(await input.inputValue(),'')
    await input.fill('水面')
    await button('first')
    assert.equal(await input.inputValue(),'海风')
    await button('second')
    assert.equal(await input.inputValue(),'水面')
    await button('failure')
    assert.equal(await input.inputValue(),'水面')
    await button('retry')
    await button('ready')
    assert((await input.inputValue()).includes('水面'))
    await button('first')
    assert.equal(await input.inputValue(),'海风')
  } finally { await browser.close() }
} else {
  const layout = 'packages/client/ui-layout/tests/'
  const workspace = 'packages/client/ui-workspace/tests/'
  for (const rel of ['','packages/client/ui-layout','packages/client/ui-conversation','packages/client/ui-workspace','apps/web','apps/desktop','apps/desktop-host','packages/boot/app-boot']) {
    const path = join(rel,'node_modules')
    if (!existsSync(path) && existsSync(join(root,path))) symlinkSync(join(root,path),path,'dir')
  }
  const unit = (...tests) => run(process.execPath,'--test',...tests)
  const ui = (...tests) => run(join(root,'node_modules/.bin/vitest'),'run','--maxWorkers=1',...tests)
  switch (stage) {
    case 'HOST':
      assert(existsSync('apps/desktop/tests/m16-startup.spec.ts'))
      unit(...['m8-single-app','m11-switch','studio-seed','mediadesk-studio-transport'].map(n=>'apps/desktop/tests/'+n+'.test.mjs'))
      ui('apps/desktop/tests/main-startup.spec.ts','apps/desktop/tests/backend-controller.spec.ts','apps/desktop/tests/host-process.spec.ts','apps/desktop-host/tests/authentication.spec.ts','packages/boot/app-boot/tests/profile-resolution.spec.ts','apps/desktop/tests/m16')
      break
    case 'CHAT':
      assert(existsSync(layout+'m16-project.client.spec.tsx'))
      ui(workspace+'recent-views.client.spec.ts',workspace+'workspace-browser.client.spec.tsx',workspace+'workspaces-service.client.spec.ts','packages/client/ui-conversation/tests/input-bar.client.spec.tsx',layout+'m12-media.client.spec.tsx',layout+'app-frame.client.spec.tsx',layout+'project-strip.client.spec.tsx',layout+'m16', 'apps/desktop/tests/m16')
      break
    default: throw Error('Unknown check')
  }
}
