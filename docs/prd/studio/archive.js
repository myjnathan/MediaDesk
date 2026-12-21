'use strict'
// Library and composer share profile-local sources. These fixtures never touch a user directory.
Object.assign(paths,{
 all:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 star:'M12 3l3 6 6.6 1-4.8 4.6 1.2 6.5-6-3.2-6 3.2 1.2-6.5L2.4 10 9 9z',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 search:'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
 source:'M9 15l6-6m-4-2 2.5-2.5a4.3 4.3 0 0 1 6 6L17 13m-4 4-2.5 2.5a4.3 4.3 0 1 1-6-6L7 11',
 page:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4'
})
const desk=$('#desk'),inDesk=()=>!desk.hidden
const ext=10001
const reportText='本季相机销量同比增长 12%。本次统计仅覆盖样本门店。'
for(const [n,u] of db.profiles.entries()){
 if(!u.shelf){
  u.shelf={folders:[],pages:[],source:n?'none':'read',serial:Math.max(0,...u.docs.map(d=>d.id))+1}
  if(!n){
   u.docs.push({id:ext,external:true,topic:'行业观察',title:'相机市场季报',origin:'外部目录 · 演示',text:reportText})
   u.shelf.pages.push({topic:'山水摄影',ids:[0,1,2,3],title:'山水摄影中的留白',my:'先让读者看见小舟，再解释留白。',past:[]},
    {topic:'行业观察',ids:[ext],title:'相机市场观察',my:'我更关心增长来自哪些门店。',past:[]})
  }
 }
}
const shelf=()=>me().shelf,visibleDocs=()=>records().filter(d=>!d.trash)
const docBy=id=>me().docs.find(x=>x.id===id)
const usable=id=>visibleDocs().find(x=>x.id===id)
const folders=()=>[...new Set([...visibleDocs().map(x=>x.topic),...shelf().folders])]
let view
let currentArea='home'
function changeArea(area){
 currentArea=area
 document.body.classList.remove('fullscreen')
 document.body.classList.toggle('browsing',area!=='home')
 $('#pages').hidden=area==='home'
 desk.hidden=area!=='sources'
 $('#collection').hidden=!['tasks','library'].includes(area)
 if(desk.hidden)desk.replaceChildren()
 if($('#collection').hidden)$('#collection').replaceChildren()
 for(const b of document.querySelectorAll('#nav button'))b.classList.toggle('on',b.dataset.do===area)
}
function leaveDesk(){changeArea('home')}
function enterDesk(mode='all',id=null,folder=''){
 dlg.close()
 changeArea('sources')
 view={mode,id,folder,q:'',ask:''}
 paintDesk()
}
const lines=(name,small)=>'<span>'+esc(name)+'<small>'+esc(small)+'</small></span>'
function paintDesk(){
 const u=me(),lib=shelf(),s=view
 $('#nav [data-do="home"]').classList.remove('on')
 $('#nav [data-do="sources"]').classList.add('on')
 const tab=(a,t,ic,num='')=>'<button data-do="ds-'+a+'" class="'+(a===s.mode||(a.startsWith('folder:')&&s.folder===t)?'current':'')+'">'+icon(ic)+esc(t)+'<small>'+num+'</small></button>'
 const menu=tab('all','全部资料','all',visibleDocs().length)+tab('wiki','专题 Wiki','knowledge',lib.pages.length)+tab('recent','最近添加','clock')+tab('stars','我的收藏','star')+tab('trash','回收站','trash')
 desk.innerHTML='<div class="rail"><h1>资料库</h1>'+menu+diskTabs(tab)+'<div class="railLabel">分组<span class="fill"></span>'+btn('ds-mkdir','','plus','新建分组')+'</div>'+
 folders().map((x,i)=>tab('folder:'+i,x,'folder',visibleDocs().filter(d=>d.topic===x).length)).join('')+
 '<div class="railEnd">'+tab('access','来源与授权','source')+'<small>'+esc(u.label)+' · 本机演示</small></div></div>'+
 '<div class="inventory"><div class="flex"><b>'+esc(s.folder||({disk:'电脑文件夹',recent:'最近添加',wiki:'专题 Wiki',stars:'收藏',trash:'回收站',access:'来源与授权',all:'全部资料'})[s.mode])+'</b><span class="fill"></span>'+
 (s.mode==='wiki'?soft('ds-newWiki','建专题','plus'):['access','trash'].includes(s.mode)?'':soft('addDoc','添加资料','plus'))+
 '</div>'+(s.mode==='access'?'':'<label class="finder">'+icon('search',17)+input('catalogSearch',s.q||'',70)+'</label>')+'<div id="catalog"></div></div><div id="sheet"></div>'
 if(s.mode==='disk')return paintDisk()
 const box=$('#catalogSearch')
 if(box){box.placeholder=s.mode==='wiki'?'搜索专题':'搜索标题、来源或正文';box.oninput=()=>{s.q=box.value;s.ask='';renderList()}}
 renderList()
}
function renderList(){
 const s=view,lib=shelf(),wiki=s.mode==='wiki',access=s.mode==='access'
 const match=t=>t.toLowerCase().includes(s.q.trim().toLowerCase())
 let items=access?[{title:'应用内资料',origin:'本地保存',id:0},{title:'摄影报告 · 外部目录',origin:sourceStatus(),id:1}]:
 wiki?lib.pages.map((x,id)=>({...x,id,origin:x.ids.filter(usable).length+' 份依据 · v'+(x.past.length+1)})).filter(d=>match(d.title+d.my)):
 records().filter(d=>!!d.trash===(s.mode==='trash')&&(s.mode!=='stars'||d.star)&&(!s.folder||d.topic===s.folder)&&match([d.title,d.origin,d.topic,d.text].join(' ')))
 if(s.mode==='recent')items=items.slice(0,10)
 const active=items.find(x=>x.id===s.id)||items[0]
 s.id=active?.id;s.items=items
 $('#catalog').innerHTML=items.map(x=>'<button data-do="ds-read:'+x.id+'" class="item '+(s.id===x.id?'chosen':'')+'">'+
 (x.art!=null?'<img src="'+art(x.art)+'" alt="">':'<i>'+icon(wiki?'knowledge':access?'folder':'page',22)+'</i>')+lines(x.title,x.origin)+(x.star?icon('star',14):'')+'</button>').join('')||'<p>没有匹配的内容</p>'
 $('#sheet').innerHTML=!active?'<div class="blank">'+icon('folder',38)+'<h2>这里还没有资料</h2><p>检查搜索条件，或从其他分组选取。</p>'+soft('ds-all','全部资料')+'</div>':
 access?permissionPage(s.id):wiki?wikiPage(lib.pages[s.id]):documentPage(active)
 $('#sheet').scrollTop=0
 if($('#writeAccess'))$('#writeAccess').onchange=e=>{
  lib.source=e.target.checked?'write':'read';save();renderList()
 }
 if($('#askDoc'))bindResearch(items)
}
function documentPage(d){
 const x=shelf().pages.findIndex(p=>p.ids.includes(d.id))
 const cover=d.art!=null?'<img class="panorama" src="'+art(d.art)+'" alt="山水摄影示意">':''
 const controls=d.trash?primary('trashDoc','恢复资料','undo'):soft('starDoc',d.star?'已收藏':'收藏','star')+
 (d.external?soft('ds-access','查看权限','source'):btn('trashDoc','','trash','移入回收站'))+primary('useDoc','引用到对话','plus')
 return '<div class="sheetbar">'+icon('folder',16)+esc(d.topic)+'<span class="fill"></span>'+controls+'</div><article>'+
 cover+'<div class="byline">'+icon('page',15)+esc(d.origin)+(d.external?'　·　模拟数据':'')+'</div><h1>'+esc(d.title)+'</h1><p class="prose">'+esc(d.text)+'</p>'+
 (d.trash?'<p>已退出研究与引用范围。</p>':'<div class="buttons">'+(cur()&&me().tab<2?soft('insertDoc','插入正文','craft'):'')+soft('ds-organize','移动或改名','folder')+
 (d.undo?soft('ds-undo','撤销整理','undo'):'')+(x<0?soft('ds-newWiki','建立 Wiki','knowledge'):btn('ds-wiki:'+x,'查看关联 Wiki','knowledge'))+'</div>'+
 '<div class="askbox"><div class="flex">'+icon('spark',17)+'<b>问问 '+esc(db.name)+'</b><small>当前范围 · '+view.items.length+' 份资料</small></div><div class="finder">'+input('askDoc',view.ask,100)+btn('ds-ask','','up','查找原文','primary')+'</div><div id="answers"></div></div>')+'</article>'
}
function bindResearch(list){
 const box=$('#askDoc')
 box.placeholder='向这些资料提问，例如雾气有什么作用？'
 const answer=()=>{
  view.ask=box.value
  const keys=box.value.trim().toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g)||[]
  const terms=keys.flatMap(k=>k.length<2||/^\w/.test(k)?[k]:Array.from(k.slice(1),(_,i)=>k.slice(i,i+2))).filter(k=>!['什么','如何','怎么','哪些','为何','可以','作用','有什'].includes(k))
  const hits=list.flatMap(x=>x.text.split(/(?<=[。！？])|\n/).map(line=>({x,line,score:terms.filter(k=>line.toLowerCase().includes(k)).length}))).filter(h=>h.score).sort((a,b)=>b.score-a.score)
  $('#answers').innerHTML=!box.value?'':hits.slice(0,4).map(({x,line})=>row('ds-read:'+x.id,line,'原文 · '+x.title)).join('')||'<p>当前资料没有匹配依据。试试其他关键词。</p>'
 }
 box.oninput=answer;box.onkeydown=e=>{if(e.key==='Enter')answer()};answer()
}
function addPage(title,docs){
 shelf().pages.unshift({title,ids:docs.map(x=>x.id),topic:docs[0].topic,my:'',past:[]})
}
function deskAction(a,i,k){
 if(a.startsWith('disk'))return diskAction(a,i)
 const s=view,lib=shelf(),d=docBy(s.id),value=id=>$('#'+id).value.trim()
 if(['all','wiki','stars','trash','access'].includes(a))return enterDesk(a,Number.isFinite(i)?i:a==='access'?1:null)
 if(a==='folder')return enterDesk('folder',null,folders()[i])
 if(a==='read'){s.id=i;renderList();$('#sheet').scrollIntoView({block:'nearest'});return}
 if(a==='ask'){$('#askDoc').oninput();$('#answers').scrollIntoView({block:'nearest'});return}
 if(a==='mkdir')return show('新建分组',label('分组名称',input('folderName','',28))+primary('ds-create','新建'))
 if(a==='create'){
  const name=value('folderName')
  if(!name)return $('#folderName').focus()
  if(!folders().includes(name))lib.folders.push(name)
  save();return enterDesk('folder',null,name)
 }
 if(a==='organize'){
  if(d.external&&lib.source!=='write')return show('外部目录只读','<p>可以单独授权可恢复的改名和移动。不删除外部原件。</p>'+primary('ds-access','查看来源'))
  return show('整理资料',label('名称',input('renameDoc',d.title,60))+label('移至分组',options('moveDoc',folders(),folders().indexOf(d.topic)))+'<p>仅更改演示记录，可撤销上一次整理。</p>'+primary('ds-move','保存'))
 }
 if(a==='move'||a==='undo'){
  if(d.external&&lib.source!=='write')return note('请先授予整理权限')
  if(a==='undo'){Object.assign(d,d.undo);delete d.undo}
  else{
   if(!value('renameDoc'))return $('#renameDoc').focus()
   d.undo={title:d.title,topic:d.topic}
   d.aliases=[...new Set([...(d.aliases||[]),d.title])]
   d.title=value('renameDoc');d.topic=folders()[+value('moveDoc')]
  }
  save();return enterDesk('all',d.id)
 }
 if(a==='recent')return enterDesk('recent')
 if(a==='cite'){
  const x=usable(i)
  if(!x)return
  if(!me().picks.includes(i))me().picks.push(i)
  leaveDesk();refresh();$('#input').focus();return
 }
 if(a==='starDoc'||a==='trashDoc'){
  if(a==='starDoc')d.star=!d.star
  else {d.trash=!d.trash;me().picks=me().picks.filter(id=>id!==d.id);chips()}
  save();paintDesk();return
 }
 if(a==='insertDoc'){leaveDesk();return quoteDraft([d])}
 if(a==='useDoc')return deskAction('cite',d.id)
 if(a==='addDoc')return sourceAction(a,i)
 return wikiAction(a,i,k)
}
