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
