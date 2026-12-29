/** Isolated extension acceptance. Only the OS picker and confirmation replies are automated. */
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
const { _electron } = createRequire(join(process.cwd(),'apps/web/package.json'))('playwright')
assert(process.env.ALCA_APP_DIR?.startsWith('/'))
const base=realpathSync(process.env.ALCA_APP_DIR)
const app=join(base,'Alca.app')
const executablePath=join(app,'Contents/MacOS/Alca')
const asar=join(app,'Contents/Resources/app.asar')
const cli=join(app,'Contents/Resources/runtime/cli/bin/alca')
const run=mkdtempSync(join(realpathSync(tmpdir()),'alca-plugins-'))
console.log('evidence',run)
const data=join(run,'profile')
const home=join(run,'home')
const tmp=join(run,'tmp')
const source=join(run,'Local plugins','smoke')
const broken=join(run,'bad')
const name='alca-local-smoke'
const marker=join(run,'mounted.txt')
const profile=join(data,'harness/profiles/desktop')
const manifest=join(profile,'package.json')
const queue=join(profile,'.alca-plugin-request.json')
for(const folder of [data,home,tmp,source,broken]) mkdirSync(folder,{mode:0o700,recursive:true})
const json=(path,value)=>writeFileSync(path, JSON.stringify(value,null,2)+'\n')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const metadata={name,version:'1.0.0',type:'module',dsh:{bundle:{patch:'./cordis.patch.yml'}}}
json(join(source,'package.json'),metadata)
json(join(broken,'package.json'),metadata)
writeFileSync(join(broken,'cordis.patch.yml'),'{not yaml')
writeFileSync(join(source,'cordis.patch.yml'),'- insert:\n    - id: alca-local-smoke\n      name: ./plugin.mjs\n')
writeFileSync(join(source,'plugin.mjs'),`import {writeFileSync} from 'node:fs'
export const name = '${name}'
export function apply(){writeFileSync(${JSON.stringify(marker)},String(process.pid))}
`)
const sourceDigest=sha(join(source,'plugin.mjs'))
execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app])
const receipt=existsSync(join(base,'receipt.json')) ? read(join(base,'receipt.json')) : null
const summary={source:receipt?.source,appAsar:sha(asar),limits:'Only native folder picker and confirmation replies are substituted. Synthetic offline profile. No model or external account.',steps:[]}
if(receipt?.sha256)assert.equal(summary.appAsar,receipt.sha256)
const block='http://127.0.0.1:9'
const env={ HOME:home,CFFIXED_USER_HOME:home,ZDOTDIR:home,USER:'test',PATH:process.env.PATH,
 TMPDIR:tmp+'/',LANG:'zh_CN.UTF-8',DSH_HOME:join(run,'unrelated'),DSH_AGENTS_HOME:join(run,'agents'),
 DSH_TELEMETRY_DISABLED:'1',DSH_TELEMETRY_MODE:'DISABLED',DEEPSEEK_BASE_URL:block,DEEPSEEK_SEARCH_BASE_URL:block,
 DSH_PRODUCT_ANALYTICS_OTLP_URL:block+'/logs',HTTP_PROXY:block,HTTPS_PROXY:block,NO_PROXY:'localhost,127.0.0.1,::1',NODE_USE_ENV_PROXY:'1' }
const args=['--user-data-dir='+data,'--lang=zh-CN','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
 '--proxy-server='+block,'--proxy-bypass-list=127.0.0.1;localhost;[::1]']
async function until(check,label,timeout=60000){
 const end=Date.now()+timeout
 while(Date.now()<end){const result=await check(); if(result)return result; await delay(100)}
 throw Error('Timed out waiting for '+label)
}
const button=(container,label)=>container.getByRole('button',{name:label,exact:true})
const readState=()=>({
 installed:Object.hasOwn(read(manifest).dependencies||{},name),
 enabled:read(manifest).dsh.profile.bundles.includes(name),
 loaded:existsSync(marker),
})
const stateFor=(installed,enabled)=>({installed,enabled,loaded:enabled})
async function stage(label,installed,enabled,action){
 const step={label,action}
 summary.steps.push(step)
 rmSync(marker,{force:true})
 console.log('starting',label)
 const instance=await _electron.launch({executablePath,env,args,cwd:run,timeout:45000})
 const child=instance.process()
 const exited=once(child,'exit')
 let page
 async function capture(id){
  await page.screenshot({path:join(run,id+'.png'),scale:'css',timeout:12000})
  writeFileSync(join(run,id+'.txt'),await page.locator('body').ariaSnapshot())
 }
 try {
  const actual=await instance.evaluate(({app})=>app.getPath('userData'))
  assert.equal(realpathSync(actual),data)
  page=await until(()=>instance.windows().find(p=>p.url().startsWith('dsh-app://app/')),'workbench')
  page.setDefaultTimeout(14000)
  await page.setViewportSize({width:1440,height:900})
  await page.getByRole('navigation',{name:'工作空间'}).waitFor({timeout:75000})
  await button(page,'扩展中心').first().click()
  const panel=page.getByRole('dialog',{name:'扩展中心'})
  await button(panel,'插件').click()
  const install=button(panel,'安装本地插件')
  await install.waitFor()
  await button(panel,'文档工具').waitFor()
  const row=button(panel,name)
  assert.equal(await row.count(),Number(installed))
  if(installed)assert((await row.innerText()).includes(enabled?'已启用':'已停用'))
  assert.equal(await panel.getByRole('alert').count(),0)
  assert(!existsSync(queue))
  assert(!existsSync(join(run,'unrelated')))
  assert.equal(sha(join(source,'plugin.mjs')),sourceDigest)
  step.state=readState()
  assert.deepEqual(step.state,stateFor(installed,enabled))
  assert.equal(existsSync(join(profile,'node_modules',name,'plugin.mjs')),installed)
  if(enabled)assert.match(readFileSync(marker,'utf8'),/^\d+$/)
  await capture(label)
  const before=sha(manifest)
  if(action) {
   const prompts=await instance.evaluateHandle(({dialog},{name,source,broken,action})=>{
    const log=[]
    const folders=action==='安装'?[broken,source,source]:[]
    const confirms=action==='安装'?[0,1]:[1]
    dialog.showOpenDialog=async options=>{
     const selected=folders.shift()
     if(!selected||options?.properties?.join(',')!=='openDirectory') throw Error('Unexpected directory request')
     log.push({picker:options.title,selected:selected===broken?'invalid':'valid'})
     return {canceled:false,filePaths:[selected]}
    }
    dialog.showMessageBox=async options=>{
     const response=confirms.shift()
     if(response===undefined||options.message!==action+' '+name+'？'||options.defaultId!==0||options.cancelId!==0||
       options.buttons.join(',')!=='取消,确认'+action||!options.detail.includes('当前项目')||
       (action==='安装'&&!options.detail.includes(source)))throw Error('Unexpected confirmation')
     log.push({message:options.message,buttons:options.buttons,response})
     return {response,checkboxChecked:false}
    }
    return log
   },{name,source,broken,action})
   if(action==='安装'){
    await install.click()
    await panel.getByRole('alert').filter({hasText:'有效的本地 DSH 插件包'}).waitFor()
    assert(!existsSync(queue));assert.equal(sha(manifest),before)
    await capture('bad-bundle')
    await install.click()
    await panel.getByText('已取消，插件未变。',{exact:true}).waitFor()
    assert(!existsSync(queue));assert.equal(sha(manifest),before)
    await capture('cancelled')
    await install.click()
   }else{
    await row.click()
    await button(panel,action+'插件').click()
   }
   await panel.getByRole('status').filter({hasText:'待'+action+' '+name}).waitFor()
   step.prompts=await prompts.jsonValue()
   await prompts.dispose()
   assert.equal(step.prompts.length, action==='安装'?5:1)
   assert.equal(read(queue).name,name)
   assert.equal(sha(manifest),before)
   assert.deepEqual(readState(),step.state)
   await capture(label+'-pending')
  }
 }catch(error){
  if(page)await capture(label+'-failed').catch(()=>{})
  throw error
 }finally{
  if(child.exitCode===null&&!child.signalCode){
   child.kill('SIGTERM')
   const timer=setTimeout(()=>{if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL')},8000)
   await exited
   clearTimeout(timer)
  }
 }
 assert(!lstatSync(join(data,'SingletonLock'),{throwIfNoEntry:false}),'profile still locked')
 const result=execFileSync(cli,['plugin','--profile','desktop','list','--depth','0','--json'],{
  cwd:run,env:{...env,DSH_HOME:'',ALCA_USER_DATA:data,npm_config_ignore_scripts:'true',npm_config_offline:'true'},
  encoding:'utf8',timeout:45000})
 const inventory=JSON.parse(result)
 step.listedByCLI=inventory.some(item=>Object.hasOwn(item.dependencies||{},name))
 assert.equal(step.listedByCLI,installed)
 assert.deepEqual(readState(),step.state)
 console.log('verified',JSON.stringify(step))
 json(join(run,'result.json'),summary)
}
try{
 const options={cwd:run,env:{...env,DSH_HOME:'',ALCA_USER_DATA:data},encoding:'utf8',timeout:15000}
 assert.match(execFileSync(cli,['--help'],options),/alca studio current/)
 summary.version=execFileSync(cli,['--version'],options).trim()
 assert.match(summary.version,/^Alca [0-9]/)
 assert.throws(()=>execFileSync(cli,['studio','current'],{...options,stdio:'pipe'}),/请先打开 Alca/)
 await stage('01-empty',false,false,'安装')
 await stage('02-installed',true,true,'停用')
 await stage('03-disabled',true,false,'启用')
 await stage('04-enabled',true,true,'卸载')
 await stage('05-removed',false,false)
 assert.equal(summary.appAsar,sha(asar))
 summary.result='PASS'
 console.log('PASS',run)
}catch(error){
 summary.result='FAIL'
 summary.failure=String(error).slice(0,900)
 console.error(error)
 process.exitCode=1
}finally{json(join(run,'result.json'),summary)}
