'use strict'
// Each profile owns its own records. Retain old excerpts on first open.
const examples=[
 ['雾气如何拉开山的层次','构图手记','雾气让远山的反差变低，近山仍然清晰。把边界最清楚的山放在前景，给远山留一点空间。',2],
 ['船头前留多少水面？','现场笔记','向右行驶的小舟，右侧要多留一点水面。比较两张不同裁切的照片，看哪一张更有方向感。',3],
 ['山水之间的留白','画面分析','留白让视线有停留的地方。用水面隔开山和小舟，避免轮廓叠在一起。',0],
 ['按快门之前','拍摄清单','先确认主角，再扫一遍四角。注意高光和杂乱的树枝，必要时向前走一步。',4]
]
for(const [n,u] of db.profiles.entries()){
 if(!u.docs){
  u.docs=n?[]:examples.map(([title,origin,text,art],id)=>({id,title,origin,text,art,topic:'山水摄影',star:id===0}))
  for(const text of u.refs||[])u.docs.unshift({id:u.docs.length,title:text.slice(0,24),text,origin:'原有摘录',topic:'未分类'})
  delete u.refs
 }
 u.picks??=[]
}
let libraryState
const records=()=>me().docs.filter(d=>!d.external||me().shelf.source!=='off')
const selectedDocs=()=>me().picks.map(id=>records().find(x=>x.id===id&&!x.trash)).filter(Boolean)
const excerpt=d=>d.text.split(/(?<=[。！？])|\n/).find(t=>t.trim()).slice(0,160)
const attribution=d=>'「'+excerpt(d)+'」\n—— '+d.title+' · '+d.origin
const quoted=docs=>docs.map(attribution).join('\n\n')
function takeSources(){
 const docs=selectedDocs().map(({id,title,origin,text})=>({id,title,origin,text:excerpt({text})}))
 me().picks=[]
 return docs
}
function chips(){
 const web=(me().webQuotes||[]).map((q,i)=>btn('dropwebq:'+i,'网页选段：'+esc(q.text.slice(0,10))+'… ×','','移除网页选段','soft')).join('')
 $('#sources').innerHTML=selectedDocs().map(d=>btn('dropDoc:'+d.id,esc(d.title)+' ×','','移除引用 · '+esc(d.title),'soft')).join('')+web
}
function openSources(pick=false){
 libraryState={pick,filter:0,q:'',topic:'',question:'',id:null}
 sourceView()
}
function sourceView(){
 const s=libraryState
 show(s.pick?'引用资料':'资料库','<div class="flex searchbar">'+input('findDoc',s.q,80)+(s.pick?soft('file','临时看图','image'):primary('addDoc','添加资料','plus'))+'</div><div id="facets"></div><div class="shelves"><div id="matches"></div><div id="reader"></div></div>')
 dlg.classList.add('archive')
 const search=$('#findDoc')
 search.placeholder='搜索标题、原文、来源或专题'
 search.oninput=()=>{s.q=search.value;s.question='';drawSources()}
 drawSources()
 if(s.pick)search.focus()
}
function drawSources(){
 const s=libraryState,topics=[...new Set(records().filter(x=>!x.trash).map(x=>x.topic))]
 $('#facets').innerHTML=['全部','收藏','最近添加','分组','回收站'].map((x,i)=>btn('facet:'+i,x,'','',s.filter===i?'soft':'')).join('')+(s.filter===3?options('topicFilter',topics,Math.max(0,topics.indexOf(s.topic))):'')
 if(s.filter===3){
  s.topic=topics[$('#topicFilter').selectedIndex]
  $('#topicFilter').onchange=e=>{s.topic=topics[e.target.selectedIndex];s.question='';drawSources()}
 }
 let list=records().filter(d=>!!d.trash===(s.filter===4)&&(s.filter!==1||d.star)&&(s.filter!==3||s.topic===d.topic))
 if(s.filter===2)list=list.slice(0,10)
 if(s.pick){
  $('#facets').insertAdjacentHTML('beforeend',soft('pickWiki','Wiki','knowledge')+(s.filter===3?soft('pickGroup','引用分组'):''))
 }
 list=list.filter(d=>[d.title,d.origin,d.topic,d.text].join(' ').toLowerCase().includes(s.q.trim().toLowerCase()))
 const d=list.find(x=>x.id===s.id)||list[0]
 s.id=d?.id
 $('#matches').innerHTML=list.map(x=>'<button class="docRow '+(x.id===s.id?'chosen':'')+'" data-do="readDoc:'+x.id+'">'+(x.art!=null?'<img src="'+art(x.art)+'" alt="">':icon('knowledge'))+'<span>'+esc(x.title)+'<small>'+esc(x.topic)+' · '+esc(x.origin)+'</small></span>'+(x.star?'★':'')+'</button>').join('')||'<p>没有匹配资料</p>'
 const r=$('#reader')
 if(!d){r.innerHTML='<p>试试其他关键词或切换到全部资料。</p>';return}
 r.innerHTML='<div class="flex"><small>'+esc(d.origin)+'　/　'+esc(d.topic)+'</small><span class="fill"></span>'+(!d.trash?soft('starDoc',d.star?'★ 已收藏':'☆ 收藏'):'')+'</div><h2>'+esc(d.title)+'</h2><p>'+esc(d.text)+'</p>'+
 (d.trash?primary('trashDoc','恢复资料'):'<div class="actions">'+primary('useDoc',me().picks.includes(d.id)?'已引用 · 返回创作':'引用到对话','plus')+(cur()&&me().tab<2?soft('insertDoc','插入正文'):'')+(s.pick||d.external?'':btn('trashDoc','移入回收站'))+'</div><div class="research"><strong>问这 '+list.length+' 份资料</strong><p>在当前结果中查找原句，可点出处核对。</p><div class="flex">'+input('pickerAsk',s.question,100)+soft('askDocs','查找','arrow')+'</div><div id="pickerAnswers"></div></div>')
 if(!d.trash){
  const ask=$('#pickerAsk')
  ask.placeholder='例如，雾气有什么作用？'
  ask.onkeydown=e=>{if(e.key==='Enter')answer()}
  function answer(){
   s.question=ask.value.trim()
   const keys=s.question.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g)||[]
   const terms=keys.flatMap(k=>k.length<2||/^\w/.test(k)?[k]:Array.from(k.slice(1),(_,i)=>k.slice(i,i+2))).filter(k=>!['什么','如何','怎么','哪些','为何','可以','作用','有什'].includes(k))
   const hits=list.flatMap(x=>x.text.split(/(?<=[。！？])|\n/).map(line=>({x,line,score:terms.filter(k=>line.toLowerCase().includes(k)).length}))).filter(h=>h.score).sort((a,b)=>b.score-a.score)
   $('#pickerAnswers').innerHTML=!s.question?'':hits.slice(0,4).map(({x,line})=>row('readDoc:'+x.id,line,'来源 · '+x.title)).join('')||'<p>当前资料没有匹配依据。试试更具体的关键词。</p>'
  }
  ask.oninput=answer
  answer()
 }
}
function sourceAction(a,i){
 const u=me(),s=libraryState,d=records().find(x=>x.id===s?.id)
 if(a==='origin'){
  libraryState={pick:false,filter:records().find(x=>x.id===i).trash?4:0,q:'',topic:'',question:'',id:i}
  return sourceView()
 }
 if(a==='pickWiki')return show('选用 Wiki 依据',shelf().pages.map((p,j)=>p.ids.some(usable)?row('pickPage:'+j,p.title,p.ids.filter(usable).length+' 份依据'):'').join('')||'<p>暂无可用专题</p>')
 if(a==='pickPage'||a==='pickGroup'){
  const ids=a==='pickPage'?shelf().pages[i].ids.filter(usable):visibleDocs().filter(x=>x.topic===s.topic).map(x=>x.id)
  u.picks=[...new Set([...u.picks,...ids])]
  save();dlg.close();chips();$('#input').focus();return
 }
 if(a==='dropDoc'){u.picks=u.picks.filter(id=>id!==i);save();chips();return}
 if(a==='sources'||a==='attach')return openSources(a==='attach')
 if(a==='facet'){s.filter=i;s.question='';return drawSources()}
 if(a==='readDoc'){s.id=i;drawSources();$('#reader').scrollIntoView({block:'nearest'});return}
 if(a==='askDocs')return $('#pickerAsk').oninput()
 if(a==='addDoc'){
  show('添加资料',label('标题',input('docTitle','',60))+label('专题',input('docTopic',view?.folder||'',30))+label('来源 · 书名、网址或作者',input('docOrigin','',150))+label('原文或摘录','<textarea rows="6" id="docText" maxlength="10000"></textarea>')+'<input type="file" id="importText" accept=".txt,.md"><p id="hint">可导入 UTF-8 TXT / Markdown，最多一万字。只存当前身份。</p><div class="actions">'+soft('backDocs','返回')+primary('storeDoc','保存资料')+'</div>')
  $('#importText').onchange=async e=>{
   const file=e.target.files[0],field=$('#docText')
   if(!file)return
   if(file.size>40000||!/\.(txt|md)$/i.test(file.name))return $('#hint').textContent='请选择一万字内的文本文件。'
   const text=await file.text()
   if(!field.isConnected)return
   if(text.length>10000)return $('#hint').textContent='内容过长，请选取一万字内的摘录。'
   field.value=text;$('#docTitle').value=file.name.slice(0,60)
   $('#hint').textContent='已读取文件，请核对后保存。'
  }
  return
 }
 if(a==='backDocs')return dlg.close()
 if(a==='storeDoc'){
  const get=id=>$('#doc'+id).value.trim()
  const text=get('Text'),title=get('Title')
  if(!text||!title)return $('#hint').textContent='请填写标题和原文。'
  if(records().some(x=>x.text===text))return $('#hint').textContent='相同内容已存在，请检查资料库和回收站。'
  const lib=shelf()
  if(lib.serial===ext)lib.serial++
  const doc={id:lib.serial++,title,text,topic:get('Topic')||'未分类',origin:get('Origin')||'个人笔记'}
  u.docs.unshift(doc)
  const same=visibleDocs().filter(x=>!x.external&&x.topic===doc.topic)
  const auto=lib.pages.find(p=>p.topic===doc.topic&&p.auto)
  if(auto){
   auto.past.unshift({my:auto.my,why:'新增依据前的观点'})
   auto.ids.push(doc.id)
  }else if(doc.topic!=='未分类'&&same.length>=2&&!lib.pages.some(p=>p.topic===doc.topic)){
   addPage(doc.topic,same);lib.pages[0].auto=true
  }
  save();return enterDesk('all',doc.id)
 }
 if(a==='starDoc')d.star=!d.star
 if(a==='trashDoc'){
  d.trash=!d.trash
  u.picks=u.picks.filter(id=>id!==d.id);chips()
 }
 if(a==='insertDoc')return quoteDraft([d])
 if(a==='useDoc'){
  if(!u.picks.includes(d.id))u.picks.push(d.id)
  save();dlg.close();chips();$('#input').focus();return
 }
 save();drawSources()
}
function quoteDraft(docs){
 if(me().tab>=3)return note("文字校样请用编辑文字，或切换图文后插入")
 edit()
 $('#body').value+='\n\n'+quoted(docs)
 $('#body').focus();$('#body').scrollTop=$('#body').scrollHeight
}

// The demo keeps the citation in the body so restoring a version restores its source too.
function sourceTrail(w){
 const v=w.v[lang()]
 const refs=records().filter(d=>affected(v,d))
 return (risk(v)?'<p>引用已失效，交接暂停。请修改正文。</p>':'')+refs.map(d=>btn('origin:'+d.id,esc(d.title)+(d.trash?' · 已回收':''),'knowledge','核对引用')).join('')
}
