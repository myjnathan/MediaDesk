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
