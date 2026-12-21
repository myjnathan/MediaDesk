const steps=['整理选题与资料','绘制山水插画','制作双端版本','核对图文与页序']
const taskSteps=j=>j.scope?.keys.length?['识别目标平台','整理示例主题','编排文字稿','保存本地版本']:j.scope?.single?['整理主题','绘制示例插画','编排小红书图文','检查页序']:steps
function jobControls(){
 const j=me().job
 return '<div class="progress"><b>'+esc(j.error||(j.paused?'已暂停':taskSteps(j)[j.step]))+'</b><progress max="4" value="'+(j.step+.5)+'"></progress><div class="flex">'+soft(j.error?'tools':'pause',j.error?'查看权限':j.paused?'继续':'暂停')+btn('canceljob','取消任务')+'</div></div>'
}
function chat(){
 const u=me(),w=cur()
 $('.mate .mascot').innerHTML=pet();$('.mate .mascot').style.transform='scale('+db.size+')'
 $('#mateName').textContent=db.name
 const apiNames=['','OpenAI 兼容','Anthropic','Gemini','本地 Ollama']
 const modelLabel=u.api?.provider?(apiNames[u.api.provider]+(u.api.modelId?' · '+u.api.modelId:'')):u.model
 $('.model').innerHTML=esc(modelLabel)+icon('down',13)
 $('.model').dataset.do='quicktools'
 $('.mate').classList.toggle('empty',!w)
 const logs=w?w.log.map(([q,a])=>(q?'<div class="user">'+esc(q)+'</div>':'')+'<div class="reply">'+esc(a)+'</div>').join(''):''
 const suggestion=u.shelf.alert?btn('ds-notice','相机季报已更正 · 查看影响','spark'):u.idea?'<button class="suggestion" data-do="idea">'+icon('spark',16)+'新选题 · 给画面留一个出口'+icon('right',14)+'</button>':''
 $('#chat').innerHTML=(w?.formats?'<div class="user">'+esc(w.prompt)+'</div><div class="reply"><p>本地演示稿已保存。你可以先问修改建议，或直接改稿。</p><button class="result" data-do="tab:'+w.formats[0]+'">'+image(w)+'<span>'+esc(w.topic)+'<small>'+esc(workSummary(w))+'</small></span></button></div>'+logs:w?'<div class="user">'+esc(w.prompt)+'</div><div class="reply"><details><summary>'+icon('check',16)+'已完成 4 步工作'+icon('right',13)+'</summary><div class="trace">'+steps.join('<br>')+'<br>本地示例 · 无真实模型费用<br>'+btn('reference','示例构图手记','knowledge')+sourceTrail(w)+'</div></details><p>我用<strong>一叶小舟</strong>串起了这组图。先看远山间的雾，再看船头前的水，让读者自己发现留白的作用。</p><p>小红书可以逐张看。X 可读单帖或串帖，公众号可以直接读全文。</p><button class="result" data-do="tab:0">'+image(w)+'<span>'+esc(w.topic)+'<small>图文 '+w.v[0].cards.length+' 张　·　另有 X 与公众号校样</small></span><span class="fill"></span>'+icon('right',15)+'</button></div>'+logs:'<div class="idle"><button data-do="look" class="mascot">'+pet()+'</button><h2>今天想分享什么？</h2><small>从一个想法开始，我来整理成作品。</small></div>')+(u.job?btn('tasks',u.job.error||(u.job.paused?'已暂停 · 继续任务':taskSteps(u.job)[u.job.step])||'查看任务','tasks'):'')
 $('#chips').innerHTML=w?btn('local','改第 '+(u.page+1)+' 页','spark')+btn('video','转短片','video'):btn('sample','试试山水摄影','spark')
 chips();$('#input').value=u.input
 $('#input').placeholder=w?'和 '+db.name+' 聊聊，输入 @ 引用资料…':'输入主题，按 @ 引用资料…'
 $('#alert').innerHTML=u.done?btn('work:0','打开后台完成的候选稿','check'):suggestion
 if(u.job||logs)$('#chat').scrollTop=$('#chat').scrollHeight
}
function refresh(){
 const u=me(),w=cur(),l=lang(),v=w?.v[l]
 if(v)u.page=Math.min(u.page,v.cards.length-1)
 const p=u.page
 save()
 document.body.dataset.mode=u.mode
 document.body.classList.toggle('reading',!!w&&u.tab>=3)
 document.body.dataset.lang=l;ratio()
 $('#nav').innerHTML=['创作','资料','作品','任务'].map((t,i)=>btn(['home','sources','library','tasks'][i],t,['craft','knowledge','library','tasks'][i],'',i===['home','sources','library','tasks'].indexOf(currentArea)?'on':'')).join('')
 const avatar=$('header .avatar');avatar.textContent=u.label[0];avatar.classList.toggle('dot',!!pending().length||!!u.job?.error)
 $('#modes').innerHTML=w?modes.map((m,i)=>btn('mode:'+i,m,['craft','expand','eye'][i],'',u.mode==='ABC'[i]?'on':'')).join(''):''
 chat()
 if(['tasks','library'].includes(currentArea)){panel(currentArea);if($('#filter'))$('#filter').dispatchEvent(new Event('change'))}
 if(!w){
  $('#tabs').innerHTML='<small>新对话</small><span class="fill"></span>'+btn('projects',esc(u.projects[u.project]),'folder','项目')
  $('#stage').innerHTML='<div class="emptyWork">'+icon('image',36)+'<h2>先从一份作品开始</h2><p>输入一个想法，或选择一条建议生成演示稿。</p></div>'
  $('#tools').innerHTML='<small>当前身份　'+esc(u.label)+'</small><span class="fill"></span>'
  return
 }
 const t=u.tab
 $('#tabs').innerHTML=u.tabs.map(i=>'<div class="tab '+(t===i?'on':'')+'">'+btn('tab:'+i,['小红书','X 图文','代码短片','X 英文','公众号'][i],u.pinned.includes(i)?'pin':['image','x','video','x','article'][i])+(u.pinned.includes(i)?'':btn('close:'+i,'','close','关闭标签'))+'</div>').join('')+btn('tabs','','plus','打开视图')+'<span class="fill"></span>'+btn('pin','','pin',u.pinned.includes(t)?'取消固定':'固定标签',u.pinned.includes(t)?'on pill':'')+btn('full','','expand','全屏')
 if(w.formats){
  $('#tabs').innerHTML=u.tabs.map(i=>btn('tab:'+i,['小红书','X 图文','代码短片','X 英文','公众号'][i],['image','x','video','x','article'][i],'',i===t?'tab on':'tab')).join('')+'<span class="fill"></span><small>本地演示</small>'
 }
 if(t>=3)return readingView()
 if(t===2){videoStage();return}
 const thumbs=v.cards.map((x,i)=>'<button title="第 '+(i+1)+' 页" class="'+(p===i?'sel':'')+'" data-do="page:'+i+'">'+image(w,i,l)+'</button>').join('')
 const gallery='<div class="gallery"><div class="frame">'+btn('prev','','left','上一页')+'<div class="paper"><img data-do="full" src="'+pic(w,p,l)+'" alt="'+esc(v.cards[p].slice(0,2).join(' '))+'"></div>'+btn('next','','right','下一页')+'</div><div class="thumbs">'+thumbs+'</div></div>'
 const preview=u.mode==='C'
 const copy='<div class="copy">'+(preview?'<div class="identity"><span class="avatar">'+esc(u.label[0])+'</span><b>'+esc(u.label)+'</b><span class="fill"></span><small>'+channel[l]+' 预览</small></div>':'<div class="flex">发布文案<span class="fill"></span>'+btn('copy','','copy','复制文案')+'</div>')+'<h2>'+esc(v.title)+'</h2><p>'+esc(v.body)+'</p><div class="tags">'+esc(v.tags)+'</div>'+(preview?'<div class="flex">'+icon('heart',21)+icon('bookmark',21)+icon('comment',21)+'</div>':soft('edit','编辑文案','craft'))+'</div>'
 const focusTools='<div class="focusTools">'+btn('shift:-1','','left','页面前移')+btn('edit','编辑第 '+(p+1)+' 页','craft')+btn('shift:1','','right','页面后移')+btn('protect',protectedTitle(v,p)?'已锁定':'锁定标题',protectedTitle(v,p)?'locked':'unlocked','锁定或解锁本页标题，限制对话改写')+'</div>'
 $('#stage').innerHTML=preview?'<div class="reader">'+gallery+copy+'</div>':(u.mode==='B'?focusTools:'')+gallery+copy
 $('#tools').innerHTML='<small>'+(p+1)+' / '+v.cards.length+'　·　'+(storageOK?'已保存':'仅当前窗口')+' v'+v.version+'</small>'+btn('versions','','history','历史版本')+'<span class="fill"></span>'+btn('edit','编辑','craft')+btn('save','保存','save')+btn('audit','审核','eye')+primary('delivery','分发作品','arrow')
}
function edit(){
 const w=cur(),u=me(),v=w.v[lang()],p=u.page
 show('编辑 · '+channel[lang()]+' v'+v.version,'<div class="editTop">'+image(w,p,lang())+'<div>'+label('第 '+(p+1)+' 页 · 标题上行',input('one',v.cards[p][0],14))+label('标题下行',input('two',v.cards[p][1],14))+'</div></div>'+label('发布标题',input('title',v.title,60))+label('正文','<textarea id="body" rows="6">'+esc(v.body)+'</textarea>')+label('话题',input('tags',v.tags,90))+'<div class="actions">'+btn('dismiss','取消')+'<span class="fill"></span>'+primary('apply','保存修改')+'</div>')
}
function audit(j,l){
 const w=me().works[j],v=w.v[l]
 reviewTarget={j,l,version:v.version}
 show('审核成品','<p>'+esc(me().label)+'　/　'+channel[l]+'　/　v'+v.version+'</p><div class="strip">'+v.cards.map((_,i)=>image(w,i,l)).join('')+'</div><h3>'+esc(v.title)+'</h3><p>'+esc(v.body)+'</p><p>'+esc(v.tags)+'</p><p>仅确认此版本。不会发布，改稿后需重新审核。</p><div class="actions">'+soft('correct','返回修改')+btn('dismiss','稍后')+'<span class="fill"></span>'+primary('approve','确认此版','check')+'</div>')
}
function delivery(){
 const w=cur(),u=me()
 if(!w)return show('请先选择一份作品',primary('library','打开作品库'))
 const acc=id=>u.accounts.find(x=>x.id===id)||{connected:false,handle:'未配置',cap:'本地复制'}
 const cardRows=w.v.map((v,l)=>{
  const aid=l===0?'xhs':'x',a=acc(aid),offline=l===1&&u.offlineX&&v.status!=='已回读'
  const ready=a.connected&&!offline&&v.approved&&!risk(v)&&v.status==='未交接'
  const state=!a.connected?'未登录':offline?'连接中断':!v.approved?'待审核':risk(v)?'引用失效':v.status
  const action=routeButton(v,l)||(!a.connected?soft('accounts','去登录'):!v.approved?soft('review:'+u.current+':'+l,'审核'):soft('handoff:'+l,v.status==='未交接'?'单独暂存':v.status==='结果未知'?'仅查询':'重开核对'))
  return '<label class="row"><input type="checkbox" class="dist-pick" data-lang="'+l+'" '+(ready?'checked':'')+' '+(ready?'':'disabled')+'>'+image(w,0,l)+'<span>'+channel[l]+' · '+esc(a.handle)+' · v'+v.version+'<small>'+esc(v.title)+'<br>'+esc(a.cap)+' · '+state+'</small></span><span class="fill"></span>'+action+'</label>'
 }).join('')
 const wechatAcc=acc('wechat')
 const wordKeys=['post','thread','article'].filter(k=>w.reviews?.[k])
 const wordRows=wordKeys.map(k=>{
  const r=w.reviews[k],a=acc(k==='article'?'wechat':'x'),ready=a.connected&&r.approved&&r.status!=='已回读'
  const st=!a.connected?'未登录':!r.approved?'待审核':r.status==='已回读'?'已回读':r.status==='已发布'?'已发布':'待分发'
  return '<label class="row"><input type="checkbox" class="dist-word" data-word="'+k+'" '+(ready?'checked':'')+' '+(ready?'':'disabled')+'>'+icon('article')+'<span>'+wordNames[k]+' · '+esc(a.handle)+' · v'+r.version+'<small>'+esc(a.cap)+' · '+st+'</small></span><span class="fill"></span>'+soft(!a.connected?'accounts':'tab:'+(k==='article'?4:3),!a.connected?'去登录':'查看校样')+'</label>'
 }).join('')||'<div class="row"><input type="checkbox" disabled>'+icon('article')+'<span>公众号长文 · '+esc(wechatAcc.handle)+'<small>二期规划 · '+(wechatAcc.connected?'已登录（仅本地复制预览）':'未登录（需本地复制）')+'</small></span><span class="fill"></span>'+soft(wechatAcc.connected?'tab:4':'accounts',wechatAcc.connected?'查看校样':'去登录')+'</div>'
 const cardCount=w.v.filter((v,l)=>{const a=acc(l===0?'xhs':'x');return a.connected&&!(l===1&&u.offlineX)&&v.approved&&!risk(v)&&v.status==='未交接'}).length
 const wordCount=wordKeys.filter(k=>{const r=w.reviews[k],a=acc(k==='article'?'wechat':'x');return a.connected&&r.approved&&r.status!=='已回读'}).length
 const selectedCount=cardCount+wordCount
 show('多平台分发 · 模拟',
  '<p>'+esc(u.label)+' · 勾选已登录且已审核的平台，一次核对并分发为草稿（不会自动公开发布）。</p>'+
  cardRows+wordRows+
  '<div class="flex" style="margin-top:12px">'+soft('accounts','管理平台账号')+(w.v[1]?btn('scenario','演练回执丢失','history'):'')+'<span class="fill"></span>'+primary('distbatch',selectedCount?'一键分发已选 '+selectedCount+' 端':'请先登录并审核','arrow')+'</div>')
}
function videoStage(){
 const w=cur(),clip=w.clip,v=w.v[clip.lang],stale=v.version!==clip.version
 $('#stage').innerHTML='<div class="theatre"><canvas id="screen" width="540" height="720"></canvas><div class="player">'+btn('play','','play','播放或暂停')+'<input type="range" id="seek" min="0" max="'+clip.seconds*clip.images.length+'" value="0" step=".05" aria-label="播放位置"><small id="time"></small></div><div class="strip">'+clip.images.map((_,i)=>'<button data-do="seek:'+i+'">'+image({v:[{cards:clip.images},{cards:clip.images}]},i,clip.lang)+'</button>').join('')+'</div></div>'
 $('#tools').innerHTML='<small>'+channel[clip.lang]+' v'+clip.version+(stale?' · 源稿已更新':' · 本地预览')+(clip.muted?' · 静音':'')+(clip.mask?' · 遮罩开':'')+'</small><span class="fill"></span>'+btn('videomute',clip.muted?'取消静音':'静音预览','eye')+btn('videomask',clip.mask?'隐藏遮罩':'平台遮罩','crop')+(clip.media?btn('movie','重播','play'):'')+btn('video','调整短片','craft')+primary('render','生成视频','video')
 const frames=clip.images.map((_,i)=>{let im=new Image();im.src=pic({v:[{cards:clip.images},{cards:clip.images}]},i,clip.lang);return im})
 const screen=$('#screen'),seek=$('#seek'),c=screen.getContext('2d'),button=$('[data-do=play]'),len=clip.seconds*clip.images.length
 let playing=false,base=0,loaded=false
 function paint(t){
  if(!loaded)return
  let i=Math.min(frames.length-1,Math.floor(t/clip.seconds)),z=1+.045*(t/clip.seconds-i)
  c.drawImage(frames[i],270*(1-z),360*(1-z),540*z,720*z)
  if(clip.mask){
   c.save();c.strokeStyle='rgba(255,255,255,.85)';c.lineWidth=2;c.setLineDash([8,6]);c.strokeRect(24,80,440,510)
   c.fillStyle='rgba(0,0,0,.38)';c.fillRect(0,600,540,120);c.fillRect(468,260,72,340)
   c.fillStyle='#fff';c.font='14px sans-serif';c.fillText('安全区 · 底部/右侧为平台 UI 遮挡区',36,640);c.restore()
  }
  seek.value=t;$('#time').textContent=Math.floor(t)+'s / '+len+'s'
 }
 function pause(){playing=false;button.innerHTML=icon('play')}
 function tick(){
  if(!playing||!screen.isConnected)return
  const t=Math.min(len,(performance.now()-base)/1000)
  paint(t);if(t>=len){pause();return}requestAnimationFrame(tick)
 }
 function play(){if(!loaded)return;if(playing)return pause();playing=true;button.innerHTML=icon('pause');base=performance.now()-(+seek.value>=len?0:+seek.value)*1000;tick()}
 Promise.all(frames.map(im=>im.decode())).then(()=>{if(screen.isConnected){loaded=true;paint(0)}})
 button.onclick=play;seek.oninput=()=>{pause();paint(+seek.value)}
 screen.playFrom=i=>{pause();paint(i*clip.seconds)}
 screen.record=()=>{
  if(!loaded||!window.MediaRecorder||!screen.captureStream)return note('当前浏览器无法录制，请使用 Chrome')
  const stream=screen.captureStream(24),rec=new MediaRecorder(stream),parts=[]
  rec.ondataavailable=e=>parts.push(e.data)
  rec.onstop=()=>{
   stream.getTracks().forEach(t=>t.stop());pause();rendering=false
   if(!parts.length){dlg.close();return note('没有生成视频，请重试')}
   keepMovie(clip,new Blob(parts,{type:rec.mimeType}))
  }
  pause();paint(0);rendering=true;rec.start()
  show('正在生成短片','<p>请保持当前页面可见，预计 '+len+' 秒。原稿不会改变。</p><progress id="encoding" value="0" max="'+len+'"></progress>')
  dlg.addEventListener('close',()=>{if(rec.state==='recording'){rec.onstop=()=>stream.getTracks().forEach(t=>t.stop());rec.stop();rendering=false}},{once:true})
  const begin=performance.now()
  function frame(){
   if(rec.state!=='recording')return
   const t=Math.min(len,(performance.now()-begin)/1000)
   paint(t);$('#encoding').value=t
   if(t>=len)rec.stop();else requestAnimationFrame(frame)
  }
  frame()
 }
}
function act(action){
 const [a,arg,k]=action.split(':'),i=Number(arg),u=me(),w=cur(),l=lang(),v=w?.v[l]
 const val=id=>$('#'+id).value.trim()
 const done=(msg='')=>{dlg.close();refresh();if(msg)note(msg)}
 if(['textReview','textApprove','textHandoff','copyTransfer','textEdit'].includes(a))return textFlow(a,i,k)
 if(['reading','wordEdit','wordSave','wordCopy'].includes(a))return wordAction(a,arg)
 if(journeyActions.has(a))return journey(a,i,k)
 if(a==='sources')return enterDesk()
 if(a==='ds-notice')return wikiAction('notice')
 if(a.startsWith('ds-'))return deskAction(a.slice(3),i,k)
 if(currentArea!=='home'&&['tab','local','video','sample','work','switch','home','new','adopt','correct','return','reset'].includes(a))leaveDesk()
 if(inDesk()&&!dlg.open&&['addDoc','starDoc','trashDoc','useDoc','insertDoc'].includes(a))return deskAction(a,i)
 if(['pickGroup','pickWiki','pickPage'].includes(a))return sourceAction(a,i)
 if(a==='dismiss'){dlg.close();return}
 if(a==='home'){dlg.close();$('#input').focus();return}
 if(a==='play')return
 if(a==='movie')return replay(w.clip)
 if(a==='render'){
  if(!u.access[4])return panel('tools')
  return $('#screen').record()
 }
 if(a==='seek')return $('#screen').playFrom(i)
 if(a==='reset')return show('重置本地演示？','<p>清除 P5.7.6 原型的本地修改，恢复示例。不会触碰正式软件。</p>'+soft('dismiss','取消')+primary('confirmreset','重置'))
 if(a==='confirmreset'){clearTimeout(run);localStorage.removeItem(key);mediaStore('clear').catch(()=>{}).finally(()=>location.reload());return}
 if(a==='skip'||a==='start'){
  if(a==='start'){u.label=val('label')||u.label;u.focus=val('interest')||u.focus;if(val('pref'))u.facts.push(val('pref'))}
  db.started=true;return done('欢迎使用 '+db.name)
 }
 if(a==='rename'){u.label=val('label')||u.label;return done()}
 if(a==='switch'){
  if(i!==db.id){clearTimeout(run);if(u.job)u.job.paused=true;db.id=i;reviewTarget=null;focusPage=false;$('#file').value=''}
  return done('已切换至 '+me().label)
 }
 if(a==='setproject'){
  const add=val('projectName')
  if(add&&!u.projects.includes(add))u.projects.push(add)
  u.project=add?u.projects.indexOf(add):+val('project')
  if(w)w.project=add?u.project:+val('move')
  return done('项目已更新')
 }
 if(a==='fact'){
  return show('创作偏好','<textarea id="entry" rows="6" maxlength="800">'+esc(u.facts[i]||'')+'</textarea><div class="actions">'+(arg==='new'?'':btn('forget:'+arg+':fact','忘记此条'))+'<span class="fill"></span>'+primary('entry:'+arg+':fact','保存')+'</div>')
 }
 if(a==='entry'||a==='forget'){
  if(a==='forget')u.facts.splice(i,1)
  else if(!val('entry'))return $('#entry').focus()
  else if(arg==='new')u.facts.push(val('entry'))
  else u.facts[i]=val('entry')
  done();return panel('knowledge')
 }
 if(a==='quote'){if(records().some(d=>d.id===0&&d.art===2&&!d.trash)){openSources(true);libraryState.id=0;return sourceAction('useDoc')}return openSources(true)}
 if(a==='togglewatch'){u.watch=!u.watch;return done(u.watch?'委托已恢复':'委托已暂停')}
 if(a==='setwatch'){
  if(inDesk())u.watch=true
  u.frequency=['每天','每周','每月'][+val('frequency')];u.cost=Math.max(0,Math.min(9999,+val('cost')));u.focus=val('interest')||u.focus
  return done('已保存长期委托')
 }
 if(a==='settools'){
  u.access=Array.from(document.querySelectorAll('.access'),e=>e.checked)
  u.model=['自动选择','轻量模型','深度模型'][+val('model')]
  if(u.job?.error&&u.access[1]&&u.access[4])delete u.job.error
  return done(u.job?.paused?'已更新，可继续原任务':'配置已保存')
 }
 if(a==='saveapi'||a==='testapi'){
  const provider=+val('apiProvider'),base=val('apiBase'),modelId=val('apiModel'),rawKey=val('apiKey')
  u.api={provider,baseUrl:base,modelId,keyMask:rawKey?'••••'+rawKey.slice(-4):u.api.keyMask,status:provider===0?'演示模式':'已配置（模拟）'}
  save()
  if(a==='testapi'){
   const ok=provider===0||!!(base||u.api.keyMask||provider===4)
   u.api.status=ok?(provider===0?'演示模式可用':'模拟连通成功（未发真实请求）'):'请填写 Base URL 或 Key'
   save();$('#apiStatus').textContent='当前状态：'+u.api.status;return
  }
  return done('API 配置已保存（演示脱敏）')
 }
 if(a==='acctoggle'){
  const acc=u.accounts.find(x=>x.id===arg)
  if(acc){acc.connected=!acc.connected;if(arg==='x')u.offlineX=!acc.connected;save()}
  panel('accounts');return note(acc?(acc.name+(acc.connected?' 已模拟登录':' 已退出登录')):'未找到平台')
 }
 if(a==='distbatch'){
  const picks=Array.from(document.querySelectorAll('.dist-pick:checked'),e=>Number(e.dataset.lang))
  const wordPicks=Array.from(document.querySelectorAll('.dist-word:checked'),e=>e.dataset.word)
  if(!picks.length&&!wordPicks.length)return note('请先登录并审核至少一个待分发平台')
  const sent=[]
  for(const idx of picks){
   const target=w.v[idx]
   if(target&&target.approved&&!risk(target)&&target.status==='未交接'){target.status='已回读';sent.push(channel[idx])}
  }
  for(const wk of wordPicks){
   const r=w.reviews?.[wk]
   if(r&&r.approved&&r.status!=='已回读'){r.status='已回读';sent.push(wordNames[wk])}
  }
  done();delivery();return note(sent.length?'已模拟分发并回读：'+sent.join('、'):'所选平台无可分发内容')
 }
 if(a==='savewebq'){
  const segs=Array.from(document.querySelectorAll('.web-seg:checked'),e=>e.value)
  if(!segs.length)return note('请至少勾选一段文字')
  for(const t of segs)if(!u.webQuotes.some(x=>x.text===t))u.webQuotes.push({url:'https://example.com/landscape-notes',text:t})
  save();chips();panel('reference');return note('已保存 '+segs.length+' 条网页选段快照')
 }
 if(a==='dropwebq'){
  u.webQuotes.splice(i,1);save();chips();if(dlg.open&&$('#drawer h2')?.textContent?.includes('网页侧栏'))panel('reference');return note('已移除该选段，下次请求不再附带')
 }
 if(a==='bgmode'){
  u.bg.state=arg==='hidden'?'关窗后台运行中（模拟）':arg==='stopped'?'已完全退出（任务已停止）':'运行中'
  save();panel('background');return note(u.bg.state)
 }
 if(a==='cuact'){
  const target=document.querySelector('#cuTarget')
  if(target)u.cu.target=['测试浏览器 · X 草稿页','测试桌面 · 剪映测试工程'][+target.value]
  if(arg==='start'){
   if(!u.access[5])return note('请先在工具中心启用 Computer Use 授权')
   u.cu.state='执行中';u.cu.step='已确认目标窗口，等待下一步核验'
  }else if(arg==='blur'){
   u.cu.state='已暂停（失焦）';u.cu.step='检测到窗口失焦，已立即交还控制'
  }else if(arg==='recheck'){
   u.cu.state='待确认';u.cu.step='已重新观察目标窗口，控件位置一致'
  }else{
   u.cu.state='空闲';u.cu.step='已结束操作并交还控制权'
  }
  save();panel('cu');return note(u.cu.state)
 }
 if(a==='testtool'){
  const st=document.querySelector('#toolStatus')
  const ok=!!u.access[i]
  u.toolMeta[i].state=ok?'试调通过':'已停用'
  save();if(st)st.textContent=tools[i]+'：'+(ok?'模拟试调成功（未发起真实请求）':'当前已停用，请先授权')
  return
 }
 if(a==='videomask'||a==='videomute'){
  if(!w?.clip)return
  if(a==='videomask')w.clip.mask=!w.clip.mask
  else w.clip.muted=!w.clip.muted
  save();videoStage();return note(a==='videomask'?(w.clip.mask?'已显示竖屏安全遮罩':'已隐藏安全遮罩'):(w.clip.muted?'已开启静音预览':'已取消静音'))
 }
 if(a==='setlook'){
  db.pet=+val('skin');db.size=+val('scale');db.name=val('partner')||db.name;db.adapt=$('#adapt').checked
  return done()
 }
 if(a==='return'){
  if(u.watch)u.idea=1
  refresh()
  return show('欢迎回来','<p>关窗后经过一个检查周期（演示）。上次的工作现场已保留。</p>'+(u.watch?row('idea','一份候选 · 给画面留一个出口','来自长期委托 / '+u.focus,image(w||work(),3)):'<p>委托已暂停，本轮没有执行。</p>')+row('dismiss','继续上次工作',w?.topic||'新对话'))
 }
 if(a==='ignore'){u.idea=0;return done('已忽略当前建议')}
 if(a==='adopt'||a==='sample'){
  if(u.job)return panel('tasks')
  if(a==='adopt')u.idea=0
  openWork(-1);if(a==='adopt')u.picks=[];dlg.close();return create(a==='adopt'?'给画面留一个出口':'山水之间，留白的艺术',a!=='adopt')
 }
 if(a==='new'){openWork(-1);u.picks=[];u.input='';done();$('#input').focus();return}
 if(a==='work'){if(i!==u.current)openWork(i);else w.recent=Date.now();if(i===0)u.done=false;return done()}
 if(a==='pause'&&u.job){u.job.paused=!u.job.paused;done();return advance()}
 if(a==='canceljob'){clearTimeout(run);u.job=null;return done('任务已取消，现有作品保留')}
 if(a==='mode'&&w){
  if(u.tab>=3&&i===1)return wordAction('wordEdit')
  if(u.tab===2&&i!==1)openTab(l)
  u.mode='ABC'[i];return done()
 }
 if(a==='tabs'&&w)return show('打开视图',row('tab:0','小红书图文',w.v[0].title,image(w))+row('tab:3','X 英文','单帖与串帖')+row('tab:4','公众号','文章与分享摘要')+row('tab:1','X 图文',w.v[1].title,image(w,0,1))+row(w.clip?'tab:2':'video','代码短片',w.clip?'预览已保存分镜':'从图文创建',icon('video')))
 if(a==='tab'){openTab(i);if(i===2)u.mode='B';return done()}
 if(a==='close'){
  if(u.tabs.length===1)return note('请至少保留一个视图')
  u.tabs=u.tabs.filter(n=>n!==i);if(u.tab===i)openTab(u.tabs[0]);return done()
 }
 if(a==='pin'){u.pinned=u.pinned.includes(u.tab)?u.pinned.filter(n=>n!==u.tab):[...u.pinned,u.tab];return done()}
 if(a==='full'){document.body.classList.toggle('fullscreen');if(document.body.classList.contains('fullscreen'))note('按 Esc 或点击图片退出');return}
 if(a==='page'||a==='prev'||a==='next'){u.page=a==='page'?i:(u.page+(a==='next'?1:v.cards.length-1))%v.cards.length;return done()}
 if(a==='protect'){
  const id=v.cards[u.page][2]??u.page
  v.locks??=[]
  if(v.locks.includes(id)){v.locks=v.locks.filter(n=>n!==id);return done('已解除标题锁定')}
  v.locks.push(id);return done('对话不会改写本页标题，仍可手动编辑')
 }
 if(a==='edit')return edit()
 if(a==='local'){openTab(l);u.mode='B';done();$('#input').focus();return edit()}
 if(a==='shift'){
  const cards=clone(v.cards),to=u.page+i
  if(to<0||to>=cards.length)return note("已在边界页")
  cards.forEach((c,n)=>c[2]??=n);[cards[u.page],cards[to]]=[cards[to],cards[u.page]]
  change(v,{cards});u.page=to;return done('已调整页面顺序')
 }
 if(a==='apply'){
  const cards=clone(v.cards);cards[u.page]=[val('one'),val('two'),cards[u.page][2]??u.page]
  if(!cards[u.page].slice(0,2).every(Boolean)||!val('title')||!val('body'))return $('#drawer h2').textContent='标题与正文不能为空'
  const patch={cards,title:val('title'),body:val('body'),tags:val('tags')}
  if(Object.entries(patch).some(([k,x])=>JSON.stringify(v[k])!==JSON.stringify(x)))change(v,patch)
  if($('#body').dataset.quoted){u.picks=[];u.input=''}
  return done('当前稿件已更新')
 }
 if(a==='versions')return show('版本记录','<p>当前 v'+v.version+' · '+esc(v.title)+'</p>'+(v.past.map((x,j)=>row('restore:'+j,'恢复 v'+x.version+' · '+x.title,x.body.slice(0,45))).join('')||'<p>首次修改后可在这里恢复旧稿。</p>'),true)
 if(a==='restore'){const {title,body,tags,cards}=v.past[i];change(v,{title,body,tags,cards:clone(cards)});return done('旧稿已恢复为新版本，需重新审核')}
 if(a==='save'){save();if(storageOK)note('已保存到本机浏览器 · v'+v.version);return}
 if(a==='copy')return navigator.clipboard?navigator.clipboard.writeText([v.title,v.body,v.tags].join('\n\n')).then(()=>note('已复制文案')).catch(edit):edit()
 if(a==='video'){
  if(!u.access[4])return show('需要沙箱编程','<p>可在工具设置中开启沙箱模拟，或取消并保留原稿。</p>'+soft('dismiss','取消')+primary('tools','工具设置'))
  return show('图文转代码短片','<div class="strip">'+v.cards.map((_,j)=>image(w,j,l)).join('')+'</div><p>'+channel[l]+' v'+v.version+' · '+v.cards.length+' 个镜头 · 竖向 3:4 · 无声<br>按当前版本重新生成分镜，覆盖本主题已有短片及其缓存，原图文不变。</p>'+label('单镜头时长',options('duration',['2 秒','3 秒','4 秒','5 秒'],w.duration-2))+primary('make','生成分镜','video'))
 }
 if(a==='make'){if(w.clip?.media)mediaStore('delete',w.clip.media).catch(()=>{});w.duration=+val('duration')+2;w.clip={lang:l,images:clone(v.cards),seconds:w.duration,version:v.version};openTab(2);u.mode='B';return done()}
 if(a==='audit')return audit(u.current,l)
 if(a==='review')return audit(i,+k)
 if(a==='approve'||a==='correct'){
  const r=reviewTarget,target=u.works[r.j].v[r.l]
  if(a==='approve'&&risk(target))return show('引用已失效','<p>请移除或替换失效的引文，再审核该版本。</p>'+primary('correct','返回修改'))
  if(target.version!==r.version)return done('稿件已更新，请重新核对')
  if(a==='correct'){if(u.current!==r.j)openWork(r.j,r.l);else openTab(r.l);u.mode='A';done();return edit()}
  target.approved=true;return done('已确认该版本 · 未发布')
 }
 if(a==='delivery'){if(Number.isFinite(i)&&u.works[i]&&i!==u.current)openWork(i);return delivery()}
 if(a==='scenario'){
  if(!w)return show('请先选择一份作品',primary('library','打开作品库'))
  if(!w.v[1])return show('当前没有 X 图文稿',soft('dismiss','返回'))
  if(!w.v[1].approved)return show('请先审核 X 版本','<p>先核对稿件再演练回执丢失。完成后可再次从体验说明进入。</p>'+primary('review:'+u.current+':1','审核 X 英文版'))
  if(w.v[1].status!=='未交接'||u.offlineX)return note('仅可在已连接且尚未交接时演练')
  w.v[1].status='结果未知';done();return delivery()
 }
 if(a==='handoff'){
  if(i===1&&u.offlineX&&w.v[i].status!=='已回读')return journey('repair',u.current)
  const x=w.v[i]
  if(risk(x))return audit(u.current,i)
  if(!x.approved)return audit(u.current,i)
  if(x.status==='已回读')return show('模拟草稿 · 回读成功','<p>'+channel[i]+' / '+esc(u.label)+' / v'+x.version+'</p><div class="strip">'+x.cards.map((_,j)=>image(w,j,i)).join('')+'</div><h3>'+esc(x.title)+'</h3><p>'+esc(x.body)+'</p><p>正式流程中由作者在平台点击发布。本次未连接平台，没有外部草稿。</p>'+primary('delivery','返回交接'))
  x.status='已回读';done();return delivery()
 }
 if(['origin','sources','attach','facet','readDoc','starDoc','addDoc','storeDoc','backDocs','trashDoc','useDoc','dropDoc','insertDoc','askDocs'].includes(a))return sourceAction(a,i)
 if(a==='file'){dlg.close();return $('#file').click()}
 panel(a)
}
function ratio(){document.documentElement.style.setProperty('--p',(db.adapt?({A:32,B:25,C:30})[me().mode]:db.ratio)+'%')}
function resize(n){db.adapt=false;db.ratio=Math.min(48,Math.max(24,n));ratio()}
$('#drag').onpointerdown=e=>{$('#drag').setPointerCapture(e.pointerId);$('#drag').onpointermove=m=>resize(m.clientX/innerWidth*100)}
$('#drag').onlostpointercapture=()=>{$('#drag').onpointermove=null;save()}
$('#drag').ondblclick=()=>{resize(32);save()}
document.onclick=e=>{
 const b=e.target.closest('[data-do]')
 if(b)act(b.dataset.do)
 else if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()}
}
document.onkeydown=e=>{
 if(!dlg.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();return finder()}
 if(dlg.open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.metaKey||e.ctrlKey||e.altKey)return
 if(e.key==='Escape')document.body.classList.remove('fullscreen')
 if(currentArea!=='home'){if(e.key==='Escape')act('home');return}
 if(!cur())return
 if(/^[123]$/.test(e.key))act('mode:'+Number(e.key-1))
 if(['ArrowLeft','ArrowRight'].includes(e.key)){
  const d=e.key==='ArrowLeft'?-1:1
  if(e.target.id==='drag'){resize(db.ratio+d);save()}
  else if(me().tab<2)act(d===1?'next':'prev')
 }
}
$('#input').oninput=e=>{
 const t=e.target,pos=t.selectionStart
 const trigger=!e.isComposing&&/[@＠]$/.test(t.value.slice(0,pos))&&!/[a-z0-9._+-][@＠]$/i.test(t.value.slice(0,pos))
 if(trigger)t.setRangeText('',pos-1,pos,'end')
 me().input=t.value;save()
 if(trigger)openSources(true)
}
$('#input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}}
$('form').onsubmit=e=>{
 e.preventDefault()
 const u=me(),w=cur(),q=u.input.trim()
 if(currentArea!=='home'&&(q||selectedDocs().length)&&!u.job)leaveDesk()
 const brief=requested(q)
 const newRequest=/^(新建|另做|另写)/.test(q)||((brief.keys.length||brief.single)&&/写一|做一|创作一|生成一|给.{1,10}写|帮我写/.test(q))
 if(isInquiry(q)){
  if(!w)return note('当前只讨论，未创建作品。请输入明确的创作要求。')
  u.input=''
  message(q,/精简|缩短/.test(q)?'建议先删去重复的背景说明，保留核心观点和具体例子。原稿和审核状态未变。':'仅讨论，不执行修改。原稿和审核状态未变。')
  return refresh()
 }
 if(w&&u.tab>=3&&!newRequest){
  return textCommand(w,q)
 }
 if(selectedDocs().length&&w&&!u.job&&!newRequest){
  if(me().tab===2)return note('请先选择图文版本')
  quoteDraft(selectedDocs())
  $('#body').dataset.quoted='1'
  return
 }
 if(!q)return $('#input').focus()
 if(u.job)return panel('tasks')
 u.input=''
 if(!w||newRequest){
  const picks=u.picks;u.picks=[];openWork(-1);u.picks=picks;return create(q)
 }
 const l=lang(),v=w.v[l],match=q.match(/第([一二三四五1-5])页/)
 if(match){u.page=Number(match[1])?Number(match[1])-1:'一二三四五'.indexOf(match[1]);if(u.page>=v.cards.length){u.input=q;u.page=v.cards.length-1;refresh();return note('当前版本仅有 '+v.cards.length+' 页')}openTab(l)}
 const replace=q.match(/(?:标题|这句|文案)改[为成](.+)/)
 if(replace){
  if(match&&protectedTitle(v,u.page)){
   message(q,'这张卡片的标题已锁定。可在专注编辑中解锁，或直接手动修改。')
   return refresh()
  }
  const content=replace[1].trim().replace(/^[“「]|[”」]$/g,'')
  if(match){let cards=clone(v.cards);cards[u.page]=[content.slice(0,10),content.slice(10,24)||cards[u.page][1],cards[u.page][2]??u.page];change(v,{cards})}
  else change(v,/文案改/.test(q)?{body:content}:{title:content})
  message(q,'已更新当前版本，可在历史版本中撤回。')
 }
 else if(/^记住/.test(q)){u.facts.push(q.slice(2).trim()||q);message(q,'已加入当前身份的创作偏好，可点右上角头像，进入「它了解的我」更正或遗忘。')}
 else if(/视频|短片/.test(q)){refresh();return act('video')}
 else if(/精简|缩短/.test(q)){const body=l?'Mist separates the ridges. Give a boat room to drift.':'山间留雾，船前留水。按下快门之前，再看看四个角。';if(body!==v.body)change(v,{body});message(q,'已精简当前配文。图片和另一个平台版本保持原样。')}
 else if(/英文|英语|公众号/.test(q)){openTab(q.includes('公众号')?4:3);message(q,'右侧已打开文字校样。')}
 else if(match||/修改|编辑/.test(q)){refresh();return edit()}
 else if(/资料|搜索/.test(q)){refresh();return panel(u.access[0]&&u.access[3]?'reference':'tools')}
 else{message(q,'当前为摄影样稿演示。试试「精简文案」「修改第二页」「转成视频」或「记住：喜欢简短标题」。如要更换主题，点击左上角新对话。')}
 refresh()
}
$('#file').onchange=e=>{
 const f=e.target.files[0];if(!f||!['image/jpeg','image/png','image/webp'].includes(f.type))return
 const url=URL.createObjectURL(f)
 show('本地参考图','<img style="width:100%" src="'+url+'"><p>仅临时查看，未上传。</p>')
 dlg.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});e.target.value=''
}
document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon,19)))
if(me().job)me().job.paused=true
if(cur()&&!cur().formats&&['#x','#wechat'].includes(location.hash)){
 db.started=true;openTab(location.hash==='#x'?3:4)
 history.replaceState(null,'',location.href.split('#')[0])
}
refresh()
if(location.hash==='#sources'){db.started=true;enterDesk();save()}
else if(location.hash==='#api'){db.started=true;panel('api');save()}
else if(location.hash==='#accounts'){db.started=true;panel('accounts');save()}
else if(location.hash==='#delivery'){db.started=true;delivery();save()}
else if(location.hash==='#library'){db.started=true;panel('library');save()}
else if(location.hash==='#work0'){db.started=true;panel('library');workDetail(0);save()}
else if(location.hash==='#cu'){db.started=true;panel('cu');save()}
else if(location.hash==='#background'){db.started=true;panel('background');save()}
else if(location.hash==='#reference'){db.started=true;panel('reference');save()}
else if(location.hash==='#tools'){db.started=true;panel('tools');save()}
else if(!db.started)panel('onboard')
