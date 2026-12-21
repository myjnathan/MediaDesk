'use strict'
paths.locked='M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2'
paths.unlocked='M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0M12 15v2'
const protectedTitle=(v,p)=>v.locks?.includes(v.cards[p][2]??p)
paths.find='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'
paths.star='M12 3l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'
const journeyActions=new Set(['find','findSource','favorite','disconnect','repair','verifyRoute','resumeDraft'])
function finder(){
 const u=me()
 show('搜索 · '+esc(u.label),'<input type="search" id="lookup" placeholder="查找资料、作品、对话、任务或设置" aria-label="全局关键词"><div id="hits"></div>')
 const field=$('#lookup')
 field.oninput=()=>{
  const query=field.value.trim().toLowerCase()
  let hits=''
  function group(name,items){
   const match=items.filter(([,title,detail,,body])=>[name,title,detail,body].join(' ').toLowerCase().includes(query))
   if(match.length)hits+='<h3>'+name+'</h3>'+match.slice(0,query?20:3).map(args=>row(...args)).join('')
  }
  group('作品',u.works.map((w,i)=>['work:'+i,w.topic,workSummary(w),image(w),[...w.v.map(v=>v.title+' '+v.body),...Object.keys(w.reviews||{}).map(k=>wordText(w,k))].join(' ')]))
  group('资料',visibleDocs().map(d=>['findSource:'+d.id,d.title,d.origin+' · '+d.text.slice(0,90),icon('knowledge'),d.text]))
  group('对话',u.works.flatMap((w,i)=>[w.prompt,...w.log.flat()].filter(Boolean).map(t=>['work:'+i,t,w.topic,icon('craft')])))
  group('任务',[[ 'watch',u.focus,'长期委托'],...(u.job?[['tasks',u.job.q,'当前任务']]:[]),...(u.offlineX?[['tasks','X 连接中断','恢复交接']]:[])])
  group('设置',[['tools','模型、Skills 与连接器','工具权限与配置'],['look','伙伴与界面','外观与分区']])
  $('#hits').innerHTML=hits||'<p>当前身份下无匹配结果。</p>'
 }
 field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#hits button')?.click()}
 field.oninput();field.focus()
 const invalidate=()=>{if(field.isConnected)field.oninput()}
 field.refreshIndex=invalidate
}
function worksPage(){
 const u=me()
 collectionPage('library','作品','<div class="actions">'+options('filter',['全部项目',...u.projects],0)+soft('projects','管理项目')+'</div><div id="works"></div>')
 const select=$('#filter')
 select.onchange=()=>{
  const items=u.works.map((w,i)=>({w,i})).filter(({w})=>!+select.value||w.project===+select.value-1)
  items.sort((a,b)=>(b.w.recent||0)-(a.w.recent||0))
  const draw=({w,i})=>'<div class="topic">'+row('work:'+i,w.topic,u.projects[w.project]+' · '+workSummary(w)+(w.clip?' · 短片':''),image(w))+btn('favorite:'+i,'','star',w.favorite?'取消收藏':'收藏',w.favorite?'saved':'')+'</div>'
  $('#works').innerHTML=[true,false].map(f=>{
   const list=items.filter(({w})=>!!w.favorite===f)
   return list.length?'<h3>'+(f?'已收藏':'最近作品')+'</h3>'+list.map(draw).join(''):''
  }).join('')||'<p>还没有作品。</p>'+primary('new','开始创作')
 }
 select.onchange()
}
function routeButton(v,l){
 if(l===1&&v.approved&&v.status!=='已回读'&&me().offlineX)return soft('repair:'+me().current,'修复连接')
}
function activeTasks(){
 const u=me()
 let html=u.job?jobControls():''
 if(u.offlineX){
  const i=u.works.findIndex(w=>w.routeIssue)
  if(i>=0)html+=row('repair:'+i,'X 连接中断 · '+u.works[i].topic,'查看连接设置，其他平台不受影响',icon('globe'))
 }
 return (html?'<h3>进行中与待恢复</h3>'+html:'')+'<h3>长期委托与建议</h3>'
}
function journey(action,i){
 const u=me()
 if(action==='find')return finder()
 if(action==='findSource'){
  if(!usable(i))return finder()
  openSources(true);libraryState.id=i;drawSources();return
 }
 if(action==='favorite'){
  const w=u.works[i];w.favorite=!w.favorite;save();return worksPage()
 }
 if(action==='disconnect'){
  u.offlineX=true;cur().routeIssue=true;refresh();return delivery()
 }
 if(action==='repair'){
  show('设置 · X 连接器','<p>'+esc(u.works[i].topic)+' · X v'+u.works[i].v[1].version+'</p><p>演示账号 @fieldnotes 连接中断。仅核对账号和草稿权限，不会发送作品。</p>'+label('模拟检测结果',options('testResult',['原账号可用','另一账号','缺少草稿权限'],0))+'<p id="reason" role="status"></p><div class="actions">'+soft('dismiss','取消')+primary('verifyRoute','验证连接')+'</div>')
  // Identify the target by object while a concurrent creation may reorder the list.
  repairWork=u.works[i];return
 }
 const index=u.works.indexOf(repairWork)
 if(index<0)return dlg.close()
 if(action==='verifyRoute'){
  const error=['','账号不符，请切回原账号。','未获草稿权限，请保留本地稿。'][+$('#testResult').value]
  if(error)return $('#reason').textContent=error
  u.offlineX=false
  u.works.forEach(w=>delete w.routeIssue)
  refresh()
  return show('连接已恢复','<p>模拟验证通过。尚未写入草稿，已完成的平台无需重试。</p>'+soft('dismiss','稍后')+primary('resumeDraft:'+index,'返回交接'))
 }
 if(action==='resumeDraft'){
  leaveDesk();if(u.current!==index)openWork(index)
  refresh();delivery()
 }
}
let repairWork=null
