'use strict'
const sourceStatus=()=>({read:'只读 · 同步中',write:'允许整理 · 同步中',off:'已撤权',gone:'已遗忘',none:'未连接'})[shelf().source]
const affected=(v,d)=>d&&[d,...(d.aliases||[]).map(title=>({...d,title}))].some(x=>v.body.includes(attribution(x)))
const risk=v=>(v.blocked||[]).some(q=>v.body.includes(q))
function wikiPage(p){
 const docs=p.ids.map(usable).filter(Boolean),v=p.past.length+1
 const report=docs.find(x=>x.external)
 const photo=docs.find(x=>x.art!=null)
 const insight=report?'先确认样本覆盖范围，再讨论行业趋势。门店样本不足以代表整个市场。':photo?'选片时比较两种裁切，观察画面边缘是否改变了读者的注意力。':'先对照原文的作者、时间和适用条件，补齐独立证据。'
 return '<div class="sheetbar">'+icon('knowledge',16)+'专题 Wiki　·　v'+v+'<span class="fill"></span>'+btn('ds-versions','历史','history')+soft('ds-markdown','Markdown')+(docs.length?primary('ds-citeWiki','引用依据','plus'):'')+'</div><article>'+
 '<div class="byline">专题笔记　/　'+docs.length+' 份可用依据</div><h1>'+esc(p.title)+'</h1>'+
 (report?'<div class="buttons">'+soft('ds-research',shelf().updated?'再次检查':'模拟收到更正','spark')+btn('tasks','查看任务','tasks')+'</div>':'')+
 (photo?'<p class="prose">让山与山之间的雾、船头前的水面成为画面的一部分。选片时，先看主体周围还剩下多少空间。</p>':'')+
 (report&&shelf().updated?me().works.flatMap((w,j)=>w.v.map((x,l)=>risk(x)?row('ds-fix:'+j+':'+l,'待修订 · '+x.title,channel[l]+' v'+x.version+' · 预览替换后的引文'):'')).join(''):'')+
 (p.conflict?'<div class="notice"><b>来源已更正 · 你的原话已保留</b><p>统计值已从 12% 更正为 2%。建议把结论限定到样本门店。</p>'+soft('ds-editWiki','核对我的观点')+btn('ds-keep','保留原话')+'</div>':'')+
 '<h3>原文与出处</h3>'+docs.map(d=>row('ds-original:'+d.id,excerpt(d),d.title+' · '+d.origin)).join('')+
 (p.ids.length>docs.length?'<p>部分依据不可用，已排除相关引文。</p>':'')+
 '<h3>我的观点 '+btn('ds-editWiki','编辑','craft')+'</h3><p class="author">'+esc(p.my||'写下自己的判断。来源更新时，保留你的手改。')+'</p>'+
 (docs.length?'<h3>Agent 分析　·　演示</h3><p>'+insight+'</p><h3>反证与未知</h3><p>'+(report?'同口径的完整市场数据仍然缺失。':photo?'并非所有画面都需要留白。密集的街景可能更适合满构图。':'尚未找到独立反证，暂不推断作者立场。')+'</p>':'')+
 '<div class="buttons">'+soft('ds-links','编辑关联资料','source')+soft('ds-follow','跟踪专题','clock')+'</div></article>'
}
function affectedWorks(){
 const d=docBy(ext)
 return me().works.filter(w=>w.v.some(v=>affected(v,d)||risk(v)))
}
function permissionPage(i){
 const lib=shelf(),d=docBy(ext),on=d&&lib.source!=='off'
 const details=!i?'<p>从文本或 Markdown 保存到当前身份的内部副本。整理、回收和恢复不改变原文件。</p>'+soft('addDoc','添加资料','plus'):
 '<p>模拟外部目录。所有操作仅作用于本机浏览器演示数据。</p><div class="notice"><b>'+sourceStatus()+'</b><p>原件不删除。读取与研究只在本机进行，不授权向外部模型传输或公开发布。</p></div>'+
 (on?'<h3>授权范围</h3><p>读取、持续同步、本地研究和候选创作</p><label><input type="checkbox" id="writeAccess" '+(lib.source==='write'?'checked':'')+'> 允许可撤销的改名与移动</label><p>'+soft('ds-original:'+ext,'查看目录资料','folder')+'</p>':'')+
 (d?'<h3>影响范围</h3><p>1 份原文　·　'+lib.pages.filter(p=>p.ids.includes(ext)).length+' 篇 Wiki　·　'+affectedWorks().length+' 份关联作品</p>'+
 affectedWorks().map(w=>'<p>《'+esc(w.topic)+'》 · 保留文稿，受限版本暂停交接</p>').join('')+
 '<div class="buttons">'+(on?soft('ds-revoke','撤销授权'):primary('ds-resume','重新只读授权'))+btn('ds-forget','彻底遗忘…')+'</div>':
 lib.source==='none'?primary('ds-connect','连接示例目录'):'<p>已清理演示原文、关联引用和候选任务中的来源副本。保留的已保存作品可能含有原文。没有操作外部文件。</p>')
 return '<div class="sheetbar">'+icon('source')+'来源与授权</div><article><h1>'+(i?'摄影报告':'应用内资料')+'</h1>'+details+'</article>'
}
function invalidate(d){
 const u=me()
 u.picks=u.picks.filter(id=>id!==d.id)
 if(u.job?.citations?.some(c=>c.id===d.id)){
  u.job.citations=u.job.citations.filter(c=>c.id!==d.id)
  u.job.paused=true
 }
 for(const w of u.works){
  w.citations=w.citations?.filter(c=>c.id!==d.id)
  for(const v of w.v)for(const version of [v,...v.past]){
   if(!affected(version,d))continue
   v.approved=false
   v.blocked=[...new Set([...(v.blocked||[]),excerpt(d)])]
  }
 }
}
function wikiAction(a,i,k){
 const lib=shelf(),s=view,d=docBy(ext),p=lib.pages[s?.id],u=me()
 if(a==='fix'&&d&&lib.source!=='off'){
  const l=Number(k),v=u.works[i].v[l]
  const next=v.body.replace(/「本季相机销量同比增长 12%。」\n—— [^\n]+/,attribution(d))
  leaveDesk()
  if(u.current!==i)openWork(i,l)
  else openTab(l)
  refresh();edit()
  $('#body').value=next
  $('#drawer h2').textContent='核对更正 · 保存后重新审核'
  return
 }
 if(a==='notice'){
  lib.alert=false;save()
  const j=lib.pages.findIndex(x=>x.ids.includes(ext))
  return j===-1?enterDesk('all',ext):enterDesk('wiki',j)
 }
 if(a==='original')return enterDesk('all',i)
 if(a==='newWiki'||a==='links'){
  const current=a==='links'?p:null
  show(current?'编辑关联资料':'建立专题 Wiki',label('专题名称',input('wikiTitle',current?.title||s.folder||'',48))+'<p>选择原文作为依据，引用时仅使用仍可用的材料。</p>'+
  visibleDocs().map(x=>'<label class="row"><input type="checkbox" name="evidence" value="'+x.id+'" '+((current?current.ids.includes(x.id):s.mode!=='wiki'&&x.id===s.id)?'checked':'')+'>'+esc(x.title)+'</label>').join('')+
  '<p id="wikiHint"></p>'+primary(current?'ds-saveLinks':'ds-saveWiki','保存专题'))
  return
 }
 if(a==='saveWiki'||a==='saveLinks'){
  const docs=Array.from(document.querySelectorAll('[name=evidence]:checked'),x=>usable(+x.value)).filter(Boolean)
  const title=$('#wikiTitle').value.trim()
  if(!title||!docs.length)return $('#wikiHint').textContent='请填写标题并选择至少一份资料。'
  if(a==='saveLinks'&&p){p.past.unshift({my:p.my,why:'调整关联资料'});p.auto=false;p.title=title;p.ids=docs.map(x=>x.id)}
  else addPage(title,docs)
  save();return enterDesk('wiki',a==='saveLinks'&&p?s.id:0)
 }
 if(a==='editWiki')return show('编辑我的观点','<p>只修改作者段落，其他依据独立更新。</p><textarea id="opinion" rows="6" maxlength="600">'+esc(p.my)+'</textarea>'+primary('ds-saveOpinion','保存观点'))
 if(a==='saveOpinion'||a==='restoreOpinion'){
  const my=a==='saveOpinion'?$('#opinion').value.trim():p.past[i].my
  p.past.unshift({my:p.my,why:a==='saveOpinion'?'修改前的观点':'恢复前的观点'})
  p.my=my;p.conflict=false
 }
 if(a==='versions')return show('专题历史 · v'+(p.past.length+1),'<p>恢复仅取回作者段落，来源以当前授权和更正为准。</p>'+(p.past.map((x,j)=>row('ds-restoreOpinion:'+j,'恢复 v'+(p.past.length-j)+' · '+x.why,x.my||'空白观点')).join('')||'<p>暂无旧版本</p>'))
 if(a==='markdown'){
  const md='# '+p.title+'\n\n## 我的观点\n'+p.my+'\n\n## 原文摘录\n'+quoted(p.ids.map(usable).filter(Boolean))
  return show('Markdown · 作者观点与摘录','<textarea readonly rows="12" id="mdPreview">'+esc(md)+'</textarea>'+primary('ds-copy','复制文本'))
 }
 if(a==='follow'){
  panel('watch')
  $('#interest').value=p.title
  return
 }
 if(a==='copy'){const field=$('#mdPreview');field.select();$('#drawer h2').textContent=document.execCommand('copy')?'已复制 Markdown':'已选中，请手动复制';return}
 if(a==='keep')p.conflict=false
 if(a==='citeWiki'){
  u.picks=[...new Set([...u.picks,...p.ids.filter(usable)])]
  leaveDesk();refresh();$('#input').focus();return
 }
 if(a==='research'){
  if(!d||lib.source==='off')return
  if(lib.updated)return note('无新增变化 · 未重复提醒')
  invalidate(d)
  d.text='更正公告：本季样本门店相机销量同比增长 2%。原来的 12% 已作废。'
  lib.updated=true;lib.alert=true
  for(const page of lib.pages.filter(x=>x.ids.includes(ext))){
   page.past.unshift({my:page.my,why:'来源更正前的作者段落'})
   page.conflict=!!page.my
  }
  note('模拟更正已同步 · 受影响版本需重新核对')
 }
 if(a==='revoke'){lib.alert=false;invalidate(d);lib.source='off'}
 if(a==='resume')lib.source='read'
 if(a==='connect'){
  u.docs.push({id:ext,external:true,topic:'行业观察',title:'相机市场季报',origin:'外部目录 · 演示',text:reportText})
  lib.source='read'
 }
 if(a==='forget')return show('遗忘摄影报告？','<p>移除本机演示源和相关 Wiki 依据，取消未发送的选材。保留 '+affectedWorks().length+' 份关联作品及手写观点，其中可能仍含引文。无法恢复本次移除。不会删除外部文件。</p><div class="actions">'+soft('dismiss','取消')+primary('ds-purge','遗忘并保留作品')+'</div>')
 if(a==='purge'){
  invalidate(d)
  lib.source='gone';delete lib.updated;lib.alert=false
  u.docs=u.docs.filter(x=>x.id!==ext)
  lib.pages.forEach(page=>{if(page.ids.includes(ext)){page.ids=page.ids.filter(id=>id!==ext);page.conflict=false}})
 }
 dlg.close();refresh();paintDesk()
}
