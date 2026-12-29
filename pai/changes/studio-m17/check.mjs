/** Isolated checks for each M17 contract, run inside a linked Git worktree. */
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
    const count = async n => assert.equal(await page.locator('[data-attachment]').count(),n)
    await button('attach')
    await count(2)
    await button('other')
    await count(0)
    assert.equal(await input.inputValue(),'')
    await button('other')
    await button('restart')
    await count(2)
    assert.equal(await input.inputValue(),'海风')
    await button('remove')
    await button('restart')
    await count(1)
    await button('broken')
    assert((await page.locator('#status').innerText()).trim())
    await button('retry')
    await count(1)
    await button('send')
    await button('restart')
    await count(0)
    const cover = () => page.locator('#cover').innerText()
    assert.match(await cover(),/最远不是终点/)
    await button('rewrite')
    assert.match(await cover(),/距离不是叙事终点/)
    await button('undo')
    assert.match(await cover(),/最远不是终点/)
  } finally { await browser.close() }
} else {
  const layout = 'packages/client/ui-layout/tests/'
  const workspace = 'packages/client/ui-workspace/tests/'
  for (const rel of ['','packages/client/ui-attachment','packages/client/ui-layout','packages/client/ui-conversation','packages/client/ui-workspace','apps/web','apps/desktop','apps/desktop-host','packages/boot/app-boot']) {
    const path = join(rel,'node_modules')
    if (!existsSync(path) && existsSync(join(root,path))) symlinkSync(join(root,path),path,'dir')
  }
  const unit = (...tests) => run(process.execPath,'--test',...tests)
  const ui = (...tests) => run(join(root,'node_modules/.bin/vitest'),'run','--maxWorkers=1',...tests)
  switch (stage) {
    case 'HOST':
      assert(existsSync('apps/desktop/tests/m17-startup.spec.ts'))
      unit(...['m8-single-app','m11-switch','studio-seed','mediadesk-studio-transport'].map(n=>'apps/desktop/tests/'+n+'.test.mjs'))
      ui('apps/desktop/tests/main-startup.spec.ts','apps/desktop/tests/backend-controller.spec.ts','apps/desktop/tests/host-process.spec.ts','apps/desktop-host/tests/authentication.spec.ts','packages/boot/app-boot/tests/profile-resolution.spec.ts','apps/desktop/tests/m16','apps/desktop/tests/m17-startup.spec.ts')
      break
    case 'STORE':
      assert(existsSync('packages/client/ui-conversation/tests/m17-attachments.client.spec.ts'))
      ui(...['draft-attachment-retention','draft-hub','service-orchestration','m17-attachments'].map(n=>'packages/client/ui-conversation/tests/'+n+'.client.spec.ts'))
      break
    case 'CARD':
      assert(existsSync(layout+'m17-card.client.spec.tsx'))
      unit('apps/desktop/tests/m17-card.test.mjs','apps/desktop/tests/mediadesk-studio-transport.test.mjs')
      ui(layout+'m17-card',layout+'m12-media',layout+'m13',layout+'m14')
      break
    case 'CHAT':
      assert(existsSync('packages/client/ui-conversation/tests/m17-resume.client.spec.tsx'))
      assert(existsSync(layout+'m16-project.client.spec.tsx'))
      ui('packages/client/ui-conversation/tests/m17',layout+'m17',workspace+'recent-views.client.spec.ts',workspace+'workspace-browser.client.spec.tsx',workspace+'workspaces-service.client.spec.ts','packages/client/ui-conversation/tests/input-bar.client.spec.tsx',layout+'m12-media.client.spec.tsx',layout+'app-frame.client.spec.tsx',layout+'project-strip.client.spec.tsx',layout+'m16', 'apps/desktop/tests/m16')
      break
    default: throw Error('Unknown check')
  }
}
