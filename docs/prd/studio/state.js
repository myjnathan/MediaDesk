'use strict'
Object.assign(paths,{
 play:'M6 4v16l14-8z',pause:'M8 5v14m8-14v14',
 video:'M2 5h13v14H2zM15 10l7-4v12l-7-4',
 arrow:'M4 12h16m-6-6 6 6-6 6',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
 folder:'M2 6h7l2-3h10v17H2zM2 9h20l-1 11',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 crop:'M6 3v15h15M3 6h15v15',undo:'M3 5v7h7M3 12a9 9 0 1 1 3 7'
})
const key='mediadesk-studio-v54',dlg=$('dialog'),channel=['小红书','X 图文'],modes=['创作','专注编辑','发布前预览']
const clone=o=>JSON.parse(JSON.stringify(o)),initial=[clone(headings),clone(english)]
const primary=(a,t,i='')=>btn(a,t,i,'','primary'),soft=(a,t,i='')=>btn(a,t,i,'','soft')
const pic=(w,i=0,l=0)=>{const h=l?english:headings,card=w.v[l].cards[i],j=card[2]??i;h[j]=card.slice(0,2);return art(j,l,i)}
const tools=['联网检索','图文排版 Skill','素材库 MCP','浏览器连接器','沙箱编程','Computer Use']
const projects=['未归类','摄影笔记','个人随笔']
const plainLead='拍风景时，可以用留白突出主体。'
const sceneLead='船头离画框只剩一指宽。往左挪一点，给它留条水路。'
function work(topic='山水之间，留白的艺术',prompt='用山水摄影讲讲留白，做一组小红书图文，再给 X 的读者写一版英文。',project=1){
 let v=texts.map((a,l)=>({title:a[0],body:a[1],tags:a[2],cards:initial[l].map((a,i)=>[...a,i]),version:1,approved:false,status:'未交接',past:[]}))
 v[1].cards.splice(1,1)
 if(topic!==texts[0][0]){
  v[0].title=topic;v[0].cards[0]=[topic.slice(0,5),topic.slice(5,11)||'山野手记']
  v[0].body='从「'+topic+'」出发，试着用一张风景照讲清一个想法。\n\n先确定视线落在哪里，再给它一点空间。山间的雾和船前的水，都能让画面安静下来。'
  v[1].title='A quieter view · '+topic;v[1].cards[0]=['A quieter','view']
 }
 return {topic,prompt,project,v,log:[],clip:null,source:'山水摄影 · 构图手记',duration:3}
}
function profile(label,seed){
 return {label,project:0,projects:[...projects],works:seed?[work()]:[],current:seed?0:-1,
  page:0,tab:0,mode:'A',pinned:[],tabs:[0,3,4,1],input:'',refs:[],scene:false,facts:seed?['图文保持留白，每页只讲一个重点。']:[],
  job:null,watch:seed,idea:seed?1:0,frequency:'每周',focus:'山野摄影',cost:40,model:'自动选择',access:tools.map((_,i)=>i!==5),done:false,
  api:{provider:0,baseUrl:'',modelId:'',keyMask:'',status:'演示模式'},
  accounts:[
   {id:'xhs',name:'小红书',handle:'@'+label,connected:seed,cap:'草稿暂存（模拟）'},
   {id:'x',name:'X',handle:'@fieldnotes',connected:seed,cap:'草稿 / 复制'},
   {id:'wechat',name:'公众号',handle:label,connected:false,cap:'本地复制（二期）'}
  ],
  bg:{autoDraft:false,dnd:false,state:'运行中'},
  cu:{target:'测试浏览器 · X 草稿页',state:'空闲',step:'等待确认目标窗口'},
  toolMeta:[
   {scope:'只读公开网页',state:'可用'},
   {scope:'本地卡片排版',state:'可用'},
   {scope:'仅当前身份目录',state:'可用'},
   {scope:'受控网页侧栏',state:'可用'},
   {scope:'隔离目录临时代码',state:'可用'},
   {scope:'仅授权窗口操作',state:'待授权'}
  ],
  webQuotes:[]}
}
function defaults(){return {id:0,profiles:[profile('山野手记',true),profile('私人空间',false)],name:'Muse',pet:0,size:1,ratio:32,adapt:false,started:false}}
let db=defaults(),storageOK=true
try{db=JSON.parse(localStorage.getItem(key))||db}catch{storageOK=false}
// Fold the original demo preference into its switch, preserving edited notes.
for(const p of db.profiles){
 if(p.scene===undefined){
  p.scene=p.facts[0]==='用具体的场景开篇，少用抽象概念。'
  if(p.scene)p.facts.shift()
 }
 p.api??={provider:0,baseUrl:'',modelId:'',keyMask:'',status:'演示模式'}
 p.accounts??=[
  {id:'xhs',name:'小红书',handle:'@'+p.label,connected:true,cap:'草稿暂存（模拟）'},
  {id:'x',name:'X',handle:'@fieldnotes',connected:true,cap:'草稿 / 复制'},
  {id:'wechat',name:'公众号',handle:p.label,connected:false,cap:'本地复制（二期）'}
 ]
 p.bg??={autoDraft:false,dnd:false,state:'运行中'}
 p.cu??={target:'测试浏览器 · X 草稿页',state:'空闲',step:'等待确认目标窗口'}
 p.toolMeta??=[
  {scope:'只读公开网页',state:'可用'},
  {scope:'本地卡片排版',state:'可用'},
  {scope:'仅当前身份目录',state:'可用'},
  {scope:'受控网页侧栏',state:'可用'},
  {scope:'隔离目录临时代码',state:'可用'},
  {scope:'仅授权窗口操作',state:'待授权'}
 ]
 p.webQuotes??=[]
}
const me=()=>db.profiles[db.id],cur=()=>me().works[me().current],lang=()=>me().tab===1?1:me().tab===2?cur()?.clip?.lang||0:0
function pending(){return me().works.flatMap((w,j)=>[...wordPending(w,j),...w.v.flatMap((v,i)=>v.approved?[]:[{j,i,v,w}])])}
let timer,run,rendering=false,reviewTarget=null,focusPage=false
function save(){
 try{localStorage.setItem(key,JSON.stringify(db));storageOK=true}catch{storageOK=false;note('本机存储不可用，本次修改仅保留在此窗口')}
}
function note(t){clearTimeout(timer);$('#toast').textContent=t;timer=setTimeout(()=>$('#toast').textContent='',2700)}
function show(title,html,side=false){
 dlg.className=side?'side':''
 $('#drawer').innerHTML='<div class="flex heading"><h2>'+esc(title)+'</h2><span class="fill"></span>'+btn('dismiss','','close','关闭')+'</div>'+html
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=0
}
const row=(a,t,d,img='')=>'<button class="row" data-do="'+a+'">'+img+'<span>'+esc(t)+'<small>'+esc(d)+'</small></span><span class="fill"></span>'+icon('right',15)+'</button>'
const image=(w,i=0,l=0)=>!w.v[l]?icon('article'):'<img src="'+pic(w,i,l)+'" alt="">'
const label=(t,x)=>'<label class="field">'+t+x+'</label>'
const input=(id,v,len=50)=>'<input id="'+id+'" maxlength="'+len+'" value="'+esc(v)+'">'
const options=(id,List,selected)=>'<select id="'+id+'">'+List.map((v,i)=>'<option value="'+i+'" '+(selected===i?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'
function pet(){return db.pet===0?'<img class="pet" alt="小熊猫" src="../../../apps/desktop/src/renderer-react/public/muse/skins/red-panda/idle.webp">':db.pet===1?'<span class="orb"></span>':'<span class="mini">'+esc(db.name[0])+'</span>'}
function openWork(i,t=0){
 const u=me(),old=cur()
 if(old)old.place={page:u.page,mode:u.mode,tab:u.tab,tabs:u.tabs,pinned:u.pinned,input:u.input,picks:u.picks}
 u.input='';if(i>=0)u.picks=[]
 u.current=i;u.page=0;u.mode='A';u.tabs=[0,3,4,1,...(cur()?.clip?[2]:[])];u.pinned=[];u.tab=t;focusPage=false
 if(cur()){
  if(cur().formats){u.tabs=[...cur().formats];u.tab=u.tabs[0]}
  cur().recent=Date.now()
  if(cur().place)Object.assign(u,cur().place)
  if(arguments.length>1)openTab(t)
 }
}
function openTab(i){let u=me();if(cur()?.formats&&!cur().formats.includes(i)&&i!==2)return;if(!u.tabs.includes(i))u.tabs.push(i);u.tab=i;focusPage=false}
function change(v,patch){
 let {title,body,cards,tags,version,status}=v
 if(cur()?.v.includes(v))cur().recent=Date.now()
 v.past.unshift(clone({title,body,cards,tags,version,status}));v.past.length=Math.min(8,v.past.length)
 Object.assign(v,patch,{version:version+1,status:'未交接',approved:false})
}
function message(q,a){cur()?.log.push([q,a])}
function create(q,includePicks=true){
 let u=me()
 if(u.job)return note('已有创作任务，可从任务中心继续或取消')
 u.job={q,scope:requested(q),citations:includePicks?takeSources():[],scene:!!u.scene,step:0,paused:false,project:u.project}
 advance()
}
function advance(){
 clearTimeout(run)
 const u=me(),j=u.job
 if(!j||j.paused)return
 j.scope??=requested(j.q)
 if((!j.scope.keys.length||j.scope.red)&&(!u.access[1]||!u.access[4])){j.paused=true;j.error='图文排版与沙箱需要启用';return refresh()}
 delete j.error
 if(j.step>=4){
  let title=j.q.replace(/^(帮我|请|做一组|写一篇|关于)/g,'').trim().slice(0,21)||'新的摄影笔记'
  let w
  if(j.scope.keys.length)w=scopedWork(j)
  else{
  w=work(title,j.q,j.project);w.recent=Date.now()
  if(j.scope.single){w.v.length=1;w.formats=[0]}
  w.v[0].body=(j.scene?sceneLead:plainLead)+'\n\n'+w.v[0].body
  if(j.citations?.length){
   w.citations=j.citations
   w.v[0].body+='\n\n'+quoted(j.citations)
   w.log.push(['','已在小红书正文附上引用及来源。X 英文稿未自动翻译引文。'])
  }
  if(j.scene)w.log.push(['','已采用创作记忆「场景开篇」，只调整了小红书首段。'])
  }
  u.works.unshift(w);u.job=null
  if(u.current>=0)u.current++
  if(reviewTarget)reviewTarget.j++
  if(!dlg.open&&u.current===-1){openWork(0);note('演示稿已生成')}else{u.done=true;note('候选稿已保存，请从任务中心查看')}
  if(dlg.open&&$('#drawer [data-do^="textReview:"], #drawer [data-do^="review:"]'))panel('inbox')
  $('#lookup')?.refreshIndex?.()
  return refresh()
 }
 refresh();run=setTimeout(()=>{j.step++;advance()},1150)
}
