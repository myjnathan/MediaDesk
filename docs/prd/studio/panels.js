function panel(a){
 const u=me(),w=cur(),l=lang(),v=w?.v[l],p=u.page
 const jobs=pending().map(({j,i,v,w,k})=>k?row('textReview:'+j+':'+k,wordNames[k]+' · '+w.topic,'待审核　/　v'+v.version,icon('article')):row('review:'+j+':'+i,channel[i]+' · '+v.title,'待审核　/　v'+v.version,image(w,0,i))).join('')||'<p>当前没有待审核作品。</p>'
 const info='<div class="row"><span class="avatar">'+esc(u.label[0])+'</span><span>'+esc(u.label)+'<small>当前创作身份 · 仅本机演示</small></span></div>'
 const profileActions=row('knowledge','它了解的我','写作偏好与开篇规则',icon('knowledge'))+row('profile','管理身份','修改名称或切换独立空间',icon('settings'))
 switch(a){
 case 'guide':
  show('体验 MediaDesk','<p>这是离线交互原型。图文使用山水摄影模板，模型、联网、外部工具、后台与平台回执均为模拟。不会登录、扣费或对外发布。</p>'+row('onboard','01　首次使用','建立身份与偏好')+row('idea','02　查看主动建议','接续摄影主题，试做新作品')+row('scenario','03　练习异常恢复','模拟 X 回执丢失、对账与防重')+row('return','04　模拟重新打开','后台候选与上次现场')+'<p>数字 1 / 2 / 3 切换模式，方向键翻页，Esc 返回。浏览器本地保存演示资料，请勿输入真实密钥或私人内容。</p>'+soft('reset','重置全部演示数据'));break
 case 'onboard':
  show('认识你的创作伙伴','<div class="welcome">'+pet()+'</div><h3>你好，我是 '+esc(db.name)+'。</h3><p>我可以帮你整理选题、制作图文和短片。先用演示模型体验，不需要 API 密钥。</p>'+label('创作身份',input('label',u.label,16))+label('平时关注什么？',input('interest',u.focus,35))+label('希望我记住什么？（可跳过）',input('pref','',80))+'<div class="actions">'+soft('skip','直接看示例')+primary('start','开始体验','arrow')+'</div>');break
 case 'inbox':show('个人信息',info+profileActions+'<h3>待我处理 · '+pending().length+'</h3>'+jobs,true);break
 case 'profile':show('个人信息与身份',label('当前身份名称',input('label',u.label,16))+soft('rename','保存名称')+'<h3>切换身份</h3>'+db.profiles.map((x,i)=>row('switch:'+i,x.label,i===db.id?'当前使用':'独立的作品、记忆与任务',icon(i===db.id?'check':'knowledge'))).join('')+'<p>切换时保留当前稿件。原型会暂停未完成的生成，请切回来继续。</p>',true);break
 case 'library':
  worksPage();break
 case 'projects':show('项目',label('新作品默认项目',options('project',u.projects,u.project))+(w?label('当前作品归属',options('move',u.projects,w.project)):'')+label('新增项目（可选）',input('projectName','',20))+'<p>新建后可在作品库筛选。项目不会改变账号或授权。</p>'+primary('setproject','保存项目'));break
 case 'knowledge':
  show('它了解的我',btn('inbox','个人信息','left')+'<p>'+esc(u.label)+' · 仅用于这个身份。修改记忆不会重写旧稿。</p>'+
   '<h3>下次怎么写</h3><p>同一篇山水摄影稿，看看小红书开头的变化。</p>'+
   '<div class="memorySample"><small>默认写法</small><p>'+esc(plainLead)+'</p><small>场景开篇</small><p>'+esc(sceneLead)+'</p>'+
   '<label><input type="checkbox" id="scene" '+(u.scene?'checked':'')+'> 新稿自动用场景开篇</label></div>'+
   '<h3>写作偏好</h3><p>来自你主动保存的偏好。演示版只自动执行上面的开篇规则。</p>'+
   u.facts.map((t,i)=>row('fact:'+i,t,'更正或遗忘',icon('craft'))).join('')+soft('fact:new','新增偏好','plus'),true)
  $('#scene').onchange=e=>{u.scene=e.target.checked;save()};break
 case 'reference':show('资料 · 构图手记','<div class="source">'+image(w||work(),2)+'<h3>怎样用雾气拉开层次？</h3><p>先找两道有重叠的山脊。雾气让远山的反差变低，近山仍然清晰。把边界最清楚的山放在前景，给远山留一点空间。</p></div><p>演示侧栏 · 原创资料，不访问外网</p>'+primary('quote','引用到对话','plus'),true);break
 case 'tasks':
  collectionPage('tasks','任务',activeTasks()+(u.shelf.alert?row('ds-notice','相机季报更正','查看受影响的专题和作品',icon('info')):'')+row('watch',u.focus+' · 长期委托',u.watch?u.frequency+'检查 · 已开启':'已暂停',icon('clock'))+(u.idea?row('idea','一份新选题','等待查看',icon('spark')):'')+(u.done?row('work:0','候选稿已完成',u.works[0].topic,image(u.works[0])):'')+(!u.offlineX&&!u.job&&!u.done&&!u.idea?'<p>暂无运行中的任务。</p>':''),true);break
 case 'watch':
  show('长期委托',label('关注方向',input('interest',u.focus,35))+label('检查频率',options('frequency',['每天','每周','每月'],['每天','每周','每月'].indexOf(u.frequency)))+label('文本预算参考（元 / 月）','<input id="cost" type="number" min="0" max="9999" value="'+u.cost+'">')+'<p>仅在模拟返回时准备选题，不发送消息或执行公开发布。图片和视频按任务另计。</p><div class="actions">'+soft('togglewatch',u.watch?'暂停委托':'恢复委托')+primary('setwatch','保存')+'</div>');break
 case 'idea':
  show('为你准备的选题','<div class="source">'+image(w||work(),3)+'</div><h3>'+esc(u.focus)+' · 给画面留一个出口</h3><p>从船头前的水面开始讲方向感。读者可以用同一张照片比较两种裁切，再试着为画面里的运动留出空间。</p><p>依据 · 已授权的演示构图手记<br>建议 · 五页图文，可再转短片</p><div class="actions">'+soft('ignore','忽略')+primary('adopt','生成候选稿','spark')+'</div>');break
 case 'settings':
  show('设置',row('look','个人 Agent 与工作区',db.name+' · 外观和分区',icon('spark'))+row('tools','模型、Skills 与连接器',u.model+' · 已启用 '+u.access.filter(Boolean).length+' 项能力',icon('settings')),true);break
 case 'look':
  show('伙伴与界面',label('伙伴名称',input('partner',db.name,12))+label('形象',options('skin',['小熊猫','抽象光球','极简头像'],db.pet))+label('形象大小','<input id="scale" type="range" min=".7" max="1.25" step=".05" value="'+db.size+'">')+'<label><input type="checkbox" id="adapt" '+(db.adapt?'checked':'')+'> 根据模式调整分区</label><div class="actions">'+primary('setlook','应用')+'</div>');break
 case 'tools':
  show('模型与工具',label('模拟模型',options('model',['自动选择','轻量模型','深度模型'],['自动选择','轻量模型','深度模型'].indexOf(u.model)))+'<p>切换授权演练工具不可用与恢复。所有外部能力均为模拟。</p>'+tools.map((t,i)=>'<label class="row">'+icon(['globe','craft','folder','globe','video','expand'][i])+t+'<span class="fill"></span><input type="checkbox" class="access" '+(u.access[i]?'checked':'')+'></label>').join('')+'<p>当前身份 · '+esc(u.label)+'<br>仅模拟工作区读写，不授予公开发布权限。</p><div class="actions">'+soft('dismiss','取消')+primary('settools','保存配置')+'</div>',true);break
 default:return false
 }
 return true
}

function collectionPage(area,title,content){
 const box=$('#collection'),same=area===currentArea
 const filter=same?$('#filter')?.value:null
 const y=same?box.scrollTop:0
 if(!same)dlg.close()
 changeArea(area)
 box.innerHTML='<div class="pageBody"><h1>'+title+'</h1>'+content+'</div>'
 if(filter)$('#filter').value=filter
 box.scrollTop=y
}
