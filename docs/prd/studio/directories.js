'use strict'
// Session only. No file handles or descriptions enter the work database.
const mounts=new WeakMap()
function directory(name,parent=null,handle=null){
 return {name,parent,handle,children:[],note:'',loaded:!handle}
}
function roots(){
 if(!mounts.has(me())){
  const root=directory('山野拍摄 · 示例')
  root.note='晨雾专题。先找空镜，再核对拍摄记录。'
  const shots=directory('外景',root)
  shots.note='清晨的湖岸与远山，适合片头。'
  root.children=[shots,{name:'脚本.docx'},{name:'拍摄清单.xlsx'}]
  shots.children=[{name:'湖岸.mov',note:'00:08–00:16　小舟从雾中驶入画面，保留现场声。'},{name:'清晨.jpg'}]
  mounts.set(me(),[root])
 }
 return mounts.get(me())
}
function diskTabs(tab){
 return '<div class="railLabel">电脑文件夹</div>'+tab('diskPick','接入已有文件夹','plus')+
 roots().map((d,i)=>tab('diskRoot:'+i,d.name,'folder')).join('')
}
async function openDir(dir){
 const owner=me(),before=view
 if(!dir.loaded){
  try{
   const list=[]
   for await(const h of dir.handle.values()){
    if(h.name.startsWith('.'))continue
    list.push(h.kind==='directory'?directory(h.name,dir,h):{name:h.name})
   }
   dir.children=list.sort((a,b)=>Number(!!b.children)-Number(!!a.children)||a.name.localeCompare(b.name))
   dir.loaded=true
  }catch{return show('目录不可用','<p>请检查磁盘连接和读取权限，再重新接入。</p>')}
 }
 if(me()!==owner||view!==before||!inDesk())return
 view={mode:'disk',dir}
 paintDesk()
}
async function diskAction(a,i){
 const list=roots(),s=view
 if(a==='diskPick'){
  if(!window.showDirectoryPicker)return show('需要桌面浏览器','<p>请在桌面 Chrome 中打开原型，或先体验山野拍摄示例。</p>')
  try{
   const h=await window.showDirectoryPicker({mode:'read'})
   if(s!==view||list!==roots()||!inDesk())return
   for(const r of list)if(r.handle&&await h.isSameEntry(r.handle))return openDir(r)
   const root=directory(h.name,null,h)
   list.push(root)
   return openDir(root)
  }catch(e){if(e.name!=='AbortError')show('未能接入','<p>请检查浏览器的目录读取权限。</p>')}
  return
 }
 if(a==='diskRoot')return openDir(list[i])
 if(a==='diskUp')return openDir(s.dir.parent)
 if(a==='diskDrop'){list.splice(list.indexOf(s.root),1);return enterDesk()}
 if(a==='diskEntry'){
  const entry=s.dir.children[i]
  if(entry.children)return openDir(entry)
  s.file=entry
 }
 if(a==='diskOverview')s.file=null
 paintDisk()
}
function paintDisk(){
 const s=view,d=s.dir,active=s.file||d,path=[]
 for(let p=d;p;p=p.parent){path.unshift(p.name);s.root=p}
 const rail=$('.rail'),inv=$('.inventory')
 rail.querySelectorAll('button').forEach(b=>b.classList.toggle('current',b.dataset.do==='ds-diskRoot:'+roots().indexOf(s.root)))
 const item=(act,obj,ic,hint)=>'<button class="item '+(active===obj?'chosen':'')+'" data-do="'+act+'">'+icon(ic)+lines(obj.name,hint)+'</button>'
 inv.innerHTML='<div class="flex"><b>当前目录</b><span class="fill"></span>'+(d.parent?soft('ds-diskUp','上一级','up'):'')+'</div><div id="catalog">'+
 item('ds-diskOverview',d,'knowledge','目录 Wiki · '+d.children.length+' 项')+
 d.children.map((f,i)=>item('ds-diskEntry:'+i,f,f.children?'folder':'page',f.children?'子目录':f.note?'已写说明':'未解析')).join('')+'</div>'
 $('#sheet').innerHTML='<div class="sheetbar">'+icon('folder')+esc(path.join(' / '))+'<span class="fill"></span>'+(s.root.handle?soft('ds-diskDrop','断开并清除说明'):'演示目录')+'</div><article>'+
 '<div class="byline">'+(s.file?'文件说明 · 未解析原件':'目录 Wiki · 仅当前层')+'</div><h1>'+esc(active.name)+'</h1>'+
 '<label for="diskNote">'+(s.file?'给 AI 的素材说明':'这个文件夹里有什么？')+'</label><textarea id="diskNote" maxlength="1200" placeholder="'+(s.file?'可写画面、时间段、使用限制或关键页码':'概括用途，提示 AI 优先查看哪些子目录')+'"></textarea>'+
 '<div class="byline">自动暂存至刷新 · 原件只读 · 不上传</div><h3>AI 读取预览</h3><p class="byline">模拟本次展开范围，未调用模型</p><div id="diskContext"></div></article>'
 const box=$('#diskNote')
 box.value=active.note||''
 box.oninput=()=>{
  active.note=box.value
  const current=$('.item.chosen small')
  if(s.file)current.textContent=active.note.trim()?'已写说明':'未解析'
  $('#diskContext').textContent=[path.join(' / '),d.note?.trim()||'目录暂无说明',...(s.file?[s.file.name,'手写说明 · '+(active.note.trim()||'暂无，内容未知')]:d.children.slice(0,20).map(x=>(x.children?'目录　':'文件　')+x.name).concat(d.children.length>20?['仅预览前 20 项']:[]))].join('\n')
 }
 box.oninput()
}
