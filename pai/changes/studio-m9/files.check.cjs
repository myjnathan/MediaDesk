// Run with Node 24 from the repo root. An isolated verifier can resolve installed
// dependencies from the main checkout, but loads the implementation from its own HEAD.
const assert = require('node:assert/strict')
const { readFileSync, readdirSync, writeFileSync, mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { execFileSync } = require('node:child_process')
const { createRequire } = require('node:module')
const base = resolve(execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8'}).trim(),'..')
const root = createRequire(join(base,'package.json'))
const web = createRequire(join(base,'apps/web/package.json'))
const { JSDOM } = root('jsdom')
const src = 'packages/client/ui-layout/src/client/'
const stage = process.argv[2]
const tick = async () => new Promise(done => setTimeout(done, 90))
const file = path => ({type:'file',path})
const find = (doc,title) => [...doc.querySelectorAll('button')].find(b=>b.textContent.includes(title) || b.getAttribute('aria-label')?.includes(title))
async function check() {
  if (stage === 'prototype') {
    const html = readFileSync(join(__dirname,'workbench.html'),'utf8')
    const dom = new JSDOM(html, {runScripts:'dangerously'})
    const doc = dom.window.document
    const text = doc.querySelector('textarea[aria-label="正文"]')
    assert(text && !text.readOnly && !text.disabled)
    text.value = '未完成的旅行'
    text.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    find(doc,'脚本.md').click()
    await tick()
    assert(doc.querySelector('textarea[aria-label="文件内容"]'))
    assert(!doc.querySelector('dialog[open],[aria-modal="true"]'))
    find(doc,'返回作品').click()
    assert.equal(doc.querySelector('textarea[aria-label="正文"]').value,'未完成的旅行')
    dom.window.close()
    return
  }
  if (stage === 'backend') {
    const { sessionFiles } = require(resolve(src,'session-shelf.ts'))
    const rows = ['b.md','.DS_Store','2.jpg','10.jpg','2.jpg','/outside','../x','a/.key','a//x','a/../y','C:/x','a\\x',''].map(file)
    rows.push({type:'other',path:'symlink'},{type:'directory',path:'cards'})
    assert.deepEqual(sessionFiles(rows).sort(),['10.jpg','2.jpg','b.md'])
    assert.deepEqual(sessionFiles([]),[])
    assert.deepEqual(sessionFiles([file('测试/封面.png')]),['测试/封面.png'])
    return
  }
  assert.equal(stage,'frontend')
  const dom = new JSDOM('<div id="app"></div>',{url:'http://localhost/',pretendToBeVisual:true})
  for (const k of ['window','document','CustomEvent','Event','HTMLElement','AbortController','AbortSignal']) globalThis[k]=dom.window[k]
  const react=web('react')
  const ts=root('typescript')
  const loader=(mod,path)=>{
    const source=readFileSync(path,'utf8')
    const original=mod.require.bind(mod)
    mod.require=name=>name.startsWith('react') ? web(name) : original(name)
    mod._compile(ts.transpileModule(source,{fileName:path,compilerOptions:{module:ts.ModuleKind.CommonJS,
      target:ts.ScriptTarget.ES2023,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,path)
  }
  require.extensions['.tsx']=loader
  require.extensions['.ts']=loader
  require.extensions['.css']=mod=>{mod.exports={}}
  const { SessionShelf }=require(resolve(src,'SessionShelf.tsx'))
  const shelf=web('react-dom/client').createRoot(document.querySelector('#app'))
  const temp=mkdtempSync(join(tmpdir(),'shelf-'))
  writeFileSync(join(temp,'脚本.md'),'片头')
  writeFileSync(join(temp,'.private'),'private')
  let replay,opened
  window.addEventListener('mediadesk:workspace-files',event=>{
    const {sessionId,complete,path}=event.detail
    event.preventDefault()
    assert.equal(path,'.')
    if(sessionId==='late'){ replay=complete;return }
    complete({rows:sessionId==='A'?readdirSync(temp).map(file):[],truncated:false})
  })
  window.addEventListener('mediadesk:preview-file',event=>{opened=event.detail})
  async function visit(sessionId) {
    shelf.render(react.createElement(SessionShelf,{sessionId,cwd:temp,running:false}))
    await tick()
    await tick()
  }
  await visit('A')
  assert(!document.body.textContent.includes('.private'))
  find(document,'脚本.md').click()
  assert.equal(opened.sessionId,'A')
  assert.equal(opened.cwd,temp)
  assert.equal(opened.path,'脚本.md')
  await visit('late')
  await visit('B')
  replay({rows:[file('别人的文件')],truncated:false})
  await tick()
  assert(!document.body.textContent.includes('别人的文件') && !find(document,'脚本.md'))
  await visit('A')
  assert(find(document,'脚本.md'))
  shelf.unmount()
  dom.window.close()
}
check().then(()=>console.log('PASS',stage), e=>{console.error(e);process.exitCode=1})
