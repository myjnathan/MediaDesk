/** Scope-specific automated checks. Real Jianying, platform pages and account checks require a separate G4 receipt. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {dirname,resolve} from 'node:path'
const stage=process.argv[2]
const node=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'})
if(stage==='FLOW'){
  const common=execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()
  const {chromium}=createRequire(resolve(dirname(common),'apps/web/package.json'))('playwright')
  const b=await chromium.launch({channel:'chrome'})
  try{
    for(const width of [390,1180,1440]){
      const p=await b.newPage({viewport:{width,height:850}})
      await p.goto(new URL('../../roadmap/M20-review.html',import.meta.url).href)
      p.setDefaultTimeout(3000)
      for(const [name,expect] of [['我来剪一刀','只改后半段'],['我们改到同一处','沿用你的版本'],['我切走了','一步回到上篇'],['抖音登录失效','避免重复上传'],['发布前再改','最终提交由你完成']]){
        await p.getByRole('button',{name,exact:true}).click()
        assert((await p.locator('#state').innerText()).includes(expect))
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
      }
      await p.close()
    }
  }finally{await b.close()}
}else if(stage==='EDIT'){
  node('--test','apps/desktop/tests/m20-handoff.test.mjs','apps/desktop/tests/studio-platforms.test.mjs','apps/desktop/tests/m19-direct.test.mjs')
}else if(stage==='UI'){
  node('--test','apps/desktop/tests/m20-continuity.test.mjs')
}else throw Error('Expected FLOW, EDIT or UI')
