function panel(a){
 const u=me(),w=cur(),l=lang(),v=w?.v[l],p=u.page
 const jobs=pending().map(({j,i,v,w,k})=>k?row('textReview:'+j+':'+k,wordNames[k]+' · '+w.topic,'待审核　/　v'+v.version,icon('article')):row('review:'+j+':'+i,channel[i]+' · '+v.title,'待审核　/　v'+v.version,image(w,0,i))).join('')||'<p>当前没有待审核作品。</p>'
 const info='<div class="row"><span class="avatar">'+esc(u.label[0])+'</span><span>'+esc(u.label)+'<small>当前创作身份 · 仅本机演示</small></span></div>'
 const profileActions=row('knowledge','它了解的我','写作偏好与开篇规则',icon('knowledge'))+row('profile','管理身份','修改名称或切换独立空间',icon('settings'))
 switch(a){
 case 'guide':
  show('体验 MediaDesk','<p>这是离线交互原型。图文使用山水摄影模板，模型、联网、外部工具、后台与平台回执均为模拟。不会登录、扣费或对外发布。</p>'+row('onboard','01　首次使用','建立身份与偏好')+row('idea','02　查看主动建议','接续摄影主题，试做新作品')+row('scenario','03　练习异常恢复','模拟 X 回执丢失、对账与防重')+row('return','04　模拟重新打开','后台候选与上次现场')+'<p>数字 1 / 2 / 3 切换模式，方向键翻页，Esc 返回。浏览器本地保存演示资料，请勿输入真实密钥或私人内容。</p>'+soft('reset','重置全部演示数据'));break
 case 'onboard':
  show('认识你的创作伙伴','<div class="welcome">'+pet()+'</div><h3>你好，我是 '+esc(db.name)+'。</h3><p>我可以帮你整理选题、制作图文和短片。默认使用演示模型，也可随时接入自己的 API。</p>'+label('创作身份',input('label',u.label,16))+label('平时关注什么？',input('interest',u.focus,35))+label('希望我记住什么？（可跳过）',input('pref','',80))+'<div class="actions">'+soft('api','配置模型 API')+soft('skip','直接看示例')+primary('start','开始体验','arrow')+'</div>');break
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
 case 'reference':
  show('网页侧栏 · 选段引用',
   '<div class="source">'+image(w||work(),2)+'<small>来源 · https://example.com/landscape-notes（演示快照，不联网）</small><h3>怎样用雾气拉开层次？</h3>'+
   '<label class="row"><input type="checkbox" class="web-seg" value="先找两道有重叠的山脊。雾气让远山的反差变低，近山仍然清晰。" checked><span>第 1 段：先找两道有重叠的山脊。雾气让远山的反差变低，近山仍然清晰。</span></label>'+
   '<label class="row"><input type="checkbox" class="web-seg" value="把边界最清楚的山放在前景，给远山留一点空间。"><span>第 2 段：把边界最清楚的山放在前景，给远山留一点空间。</span></label></div>'+
   '<p>仅把勾选段落加入本次输入，浏览不会自动上传整页。原页变化时保留保存快照。</p>'+
   (u.webQuotes.length?'<h3>已选引用快照（'+u.webQuotes.length+'）</h3>'+u.webQuotes.map((q,qi)=>'<div class="row"><span>'+esc(q.text)+'<small>快照 · 可移除</small></span><span class="fill"></span>'+soft('dropwebq:'+qi,'移除')+'</div>').join(''):'')+
   '<div class="actions">'+soft('dismiss','关闭')+primary('savewebq','仅引用选中段','plus')+'</div>',true);break
 case 'tasks':
  collectionPage('tasks','任务',activeTasks()+(u.shelf.alert?row('ds-notice','相机季报更正','查看受影响的专题和作品',icon('info')):'')+row('watch',u.focus+' · 长期委托',u.watch?u.frequency+'检查 · 已开启':'已暂停',icon('clock'))+(u.idea?row('idea','一份新选题','等待查看',icon('spark')):'')+(u.done?row('work:0','候选稿已完成',u.works[0].topic,image(u.works[0])):'')+(!u.offlineX&&!u.job&&!u.done&&!u.idea?'<p>暂无运行中的任务。</p>':''),true);break
 case 'watch':
  show('长期委托',label('关注方向',input('interest',u.focus,35))+label('检查频率',options('frequency',['每天','每周','每月'],['每天','每周','每月'].indexOf(u.frequency)))+label('文本预算参考（元 / 月）','<input id="cost" type="number" min="0" max="9999" value="'+u.cost+'">')+'<p>仅在模拟返回时准备选题，不发送消息或执行公开发布。图片和视频按任务另计。</p><div class="actions">'+soft('togglewatch',u.watch?'暂停委托':'恢复委托')+primary('setwatch','保存')+'</div>');break
 case 'idea':
  show('为你准备的选题','<div class="source">'+image(w||work(),3)+'</div><h3>'+esc(u.focus)+' · 给画面留一个出口</h3><p>从船头前的水面开始讲方向感。读者可以用同一张照片比较两种裁切，再试着为画面里的运动留出空间。</p><p>依据 · 已授权的演示构图手记<br>建议 · 五页图文，可再转短片</p><div class="actions">'+soft('ignore','忽略')+primary('adopt','生成候选稿','spark')+'</div>');break
 case 'settings':
  show('设置',
   row('look','个人 Agent 与工作区',db.name+' · 外观和分区',icon('spark'))+
   row('api','模型 API 接入',['演示模式','OpenAI 兼容','Anthropic','Gemini','本地 Ollama'][u.api.provider]+' · '+u.api.status,icon('knowledge'))+
   row('accounts','自媒体平台账号与登录','已登录 '+u.accounts.filter(x=>x.connected).length+' / '+u.accounts.length+' 个平台',icon('globe'))+
   row('background','后台运行与主动性',u.bg.state+' · 主动制稿'+(u.bg.autoDraft?'开':'关'),icon('clock'))+
   row('cu','Computer Use 受控操作',u.cu.state+' · '+u.cu.target,icon('expand'))+
   row('tools','工具中心（Skills / MCP）',u.model+' · 已启用 '+u.access.filter(Boolean).length+' 项能力',icon('settings')),true);break
 case 'background':
  show('后台运行与主动性',
   '<p>区分「关闭主窗口（后台继续）」与「完全退出应用（立即停止）」。暂停或退出后不再发起新调用。</p>'+
   '<label class="row">'+icon('spark')+'<span>全局主动制稿<small>默认关闭；开启后仅在高价值时准备本地候选，不自动发布</small></span><span class="fill"></span><input type="checkbox" id="bgAuto" '+(u.bg.autoDraft?'checked':'')+'></label>'+
   '<label class="row">'+icon('clock')+'<span>免打扰模式<small>仅保留 P0 风险阻断提醒，普通候选合并到任务中心</small></span><span class="fill"></span><input type="checkbox" id="bgDnd" '+(u.bg.dnd?'checked':'')+'></label>'+
   '<p id="bgStatus" role="status">当前运行状态：<strong>'+esc(u.bg.state)+'</strong></p>'+
   '<div class="flex" style="margin-top:12px">'+soft('bgmode:hidden','模拟关窗（后台继续）')+soft('bgmode:stopped','模拟完全退出（停止）')+primary('bgmode:running','恢复运行')+'</div>',true)
  $('#bgAuto').onchange=e=>{u.bg.autoDraft=e.target.checked;save();note(u.bg.autoDraft?'已开启主动制稿（仅本地候选）':'已关闭主动制稿')}
  $('#bgDnd').onchange=e=>{u.bg.dnd=e.target.checked;save();note(u.bg.dnd?'已开启免打扰（仅 P0 提醒）':'已关闭免打扰')}
  break
 case 'cu':
  show('Computer Use 受控操作',
   '<p>目标窗口与动作范围须经确认。发生失焦、人工介入、目标变化或撤权时立即停止并交还控制。</p>'+
   label('目标窗口（模拟）',options('cuTarget',['测试浏览器 · X 草稿页','测试桌面 · 剪映测试工程'],['测试浏览器 · X 草稿页','测试桌面 · 剪映测试工程'].indexOf(u.cu.target)))+
   '<p role="status">当前状态：<strong>'+esc(u.cu.state)+'</strong> · '+esc(u.cu.step)+'</p>'+
   '<p>保护规则：失焦立即停手 · 不误点相似发布按钮 · 验证码交回本人</p>'+
   '<div class="flex" style="margin-top:12px">'+primary('cuact:start','开始模拟操作')+soft('cuact:blur','模拟失焦交还')+soft('cuact:recheck','重新观察并继续')+soft('cuact:stop','结束并交还')+'</div>',true);break
 case 'quicktools':
  show('快捷切换 · 模型与工具',
   row('api','模型 API 接入',['演示模式','OpenAI 兼容','Anthropic','Gemini','本地 Ollama'][u.api.provider]+' · '+u.api.status,icon('knowledge'))+
   row('tools','工具中心与权限','已启用 '+u.access.filter(Boolean).length+' / '+tools.length+' 项',icon('settings'))+
   row('cu','Computer Use 受控操作',u.cu.state,icon('expand'))+
   row('accounts','自媒体平台账号','已登录 '+u.accounts.filter(x=>x.connected).length+' / '+u.accounts.length+' 个平台',icon('globe')),true);break
 case 'api':
  show('模型 API 接入',
   '<p>仅在离线原型中演示配置流程，不会保存真实密钥，也不会向外部发起请求。</p>'+
   label('服务商',options('apiProvider',['演示模式（无需密钥）','OpenAI 兼容自定义地址','Anthropic','Gemini','本地 Ollama'],u.api.provider))+
   label('Base URL（可选）',input('apiBase',u.api.baseUrl,120))+
   label('模型 ID（可选）',input('apiModel',u.api.modelId,60))+
   label('API Key（演示脱敏）','<input id="apiKey" type="password" maxlength="120" placeholder="'+(u.api.keyMask?'已保存脱敏 '+esc(u.api.keyMask):'仅演示，勿输入真实密钥')+'">')+
   '<p id="apiStatus" role="status">当前状态：'+esc(u.api.status)+'</p>'+
   '<div class="actions">'+soft('testapi','测试连接')+'<span class="fill"></span>'+soft('settings','返回')+primary('saveapi','保存 API 配置')+'</div>',true);break
 case 'accounts':
  show('自媒体平台账号与登录',
   '<p>账号登录与授权仅在原型内模拟，不会读取真实 Cookie 或公开发布。切换创作身份后账号独立。</p>'+
   u.accounts.map(x=>'<div class="row">'+icon('globe')+'<span>'+esc(x.name)+' · '+esc(x.handle)+'<small>'+esc(x.cap)+'　·　'+(x.connected?'已登录':'未登录')+'</small></span><span class="fill"></span>'+soft('acctoggle:'+x.id,x.connected?'退出':'模拟登录')+'</div>').join('')+
   '<div class="actions">'+soft('settings','返回设置')+'<span class="fill"></span>'+primary('delivery','前往平台分发','arrow')+'</div>',true);break
 case 'look':
  show('伙伴与界面',label('伙伴名称',input('partner',db.name,12))+label('形象',options('skin',['小熊猫','抽象光球','极简头像'],db.pet))+label('形象大小','<input id="scale" type="range" min=".7" max="1.25" step=".05" value="'+db.size+'">')+'<label><input type="checkbox" id="adapt" '+(db.adapt?'checked':'')+'> 根据模式调整分区</label><div class="actions">'+primary('setlook','应用')+'</div>');break
 case 'tools':
  show('工具中心 · 权限与试调',label('模拟模型',options('model',['自动选择','轻量模型','深度模型'],['自动选择','轻量模型','深度模型'].indexOf(u.model)))+'<p>当前 API：<strong>'+esc(['演示模式','OpenAI 兼容','Anthropic','Gemini','本地 Ollama'][u.api.provider]+(u.api.modelId?' · '+u.api.modelId:''))+'</strong>（'+soft('api','配置 API')+'）</p><p>状态与权限范围按当前身份隔离。撤权立即停止后续调用，不影响已保存作品。</p>'+tools.map((t,i)=>{
   const meta=u.toolMeta[i]||{scope:'本地演示',state:'可用'}
   const status=u.access[i]?meta.state:'已停用'
   return '<div class="row">'+icon(['globe','craft','folder','globe','video','expand'][i])+'<span>'+esc(t)+'<small>'+esc(meta.scope)+' · '+esc(status)+'</small></span><span class="fill"></span>'+soft('testtool:'+i,'试调')+(i===5?soft('cu','配置'):'')+'<input type="checkbox" class="access" '+(u.access[i]?'checked':'')+'></div>'
  }).join('')+'<p id="toolStatus" role="status">当前身份 · '+esc(u.label)+'（仅模拟权限，不授予公开发布权）</p><div class="actions">'+soft('dismiss','取消')+primary('settools','保存配置')+'</div>',true);break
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
