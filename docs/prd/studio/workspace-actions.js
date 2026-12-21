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
