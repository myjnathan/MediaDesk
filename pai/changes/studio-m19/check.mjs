import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
const stage = process.argv[2]
const root = dirname(resolve(execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()))
if (stage === 'FLOW') {
  const { chromium } = createRequire(resolve(root,'apps/web/package.json'))('playwright')
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try {
    const page = await browser.newPage()
    await page.goto(new URL('./flow.html',import.meta.url).href)
    await page.getByRole('button',{name:'生成视频'}).click()
    await page.getByText('已自动暂存',{exact:true}).waitFor({timeout:3000})
    await page.getByRole('button',{name:'返回原稿'}).click()
    await page.getByText('原稿 · 8 张卡',{exact:true}).waitFor({timeout:3000})
  } finally { await browser.close() }
} else {
  assert(['CARD','ART','DIRECT','FRONT'].includes(stage))
  const tests = ['apps/desktop/tests/m19-'+stage.toLowerCase()+'.test.mjs']
  if(stage==='CARD')tests.push('apps/desktop/tests/m17-card.test.mjs')
  if(stage==='FRONT')tests.push('apps/desktop/tests/mediadesk-studio-transport.test.mjs')
  for(const test of tests)assert.match(readFileSync(test,'utf8'),/assert[.(]/)
  const result = execFileSync(process.execPath,['--experimental-strip-types','--test','--test-concurrency=1',...tests],{encoding:'utf8',env:{...process.env,ALCA_TEST_ROOT:root}})
  console.log(result)
  assert.match(result,/pass [1-9]/)
  assert.match(result,/skipped 0/)
}
