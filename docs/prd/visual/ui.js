let origin=null
let mode='ABC'.includes(location.hash.slice(1))&&location.hash.length===2?location.hash[1]:'A',page=0,lang=0,pet=0,size=1,auto=false,split=32,blank=false,saved=false,closed=[],fixed=[],msgs=[],selected=false,review=[false,false],rev=[1,1],timer
const names=['小红书图文','X 英文版'],titles=['A　并排审阅','B　沉浸看稿','C　读者视角'],dlg=$('dialog')
const petHtml=()=>pet===0?'<img class="pet" src="../../../apps/desktop/src/renderer-react/public/muse/skins/red-panda/idle.webp" alt="小熊猫">':pet===1?'<span class="orb"></span>':'<span class="mini">M</span>'
function note(t){clearTimeout(timer);$('#toast').textContent=t;timer=setTimeout(()=>$('#toast').textContent='',2400)}
function updateRatio(){document.documentElement.style.setProperty('--p',(auto?(mode==='B'?26:mode==='C'?30:32):split)+'%')}
function draw(){
 document.body.dataset.mode=mode;document.body.dataset.lang=lang;updateRatio()
 $('header .avatar').classList.toggle('dot',review.includes(false))
 $('#modes').innerHTML=titles.map(t=>btn(t[0],t,'','',mode===t[0]?'on':'')).join('')
 $('#nav').innerHTML=['创作','作品','知识','任务'].map((t,i)=>btn(['home','library','knowledge','tasks'][i],t,['craft','library','knowledge','tasks'][i],'',i?'':'on')).join('')
 $('.mate .mascot').innerHTML=petHtml();$('.mate .mascot').style.transform='scale('+size+')'
 $('#tabs').innerHTML=names.map((t,i)=>closed.includes(i)?'':'<div class="tab '+(i===lang?'on':'')+'">'+btn('tab'+i,t,fixed.includes(i)?'pin':i?'x':'image')+(fixed.includes(i)?'':btn('close'+i,'','close','关闭 '+t))+'</div>').join('')+btn('tabs','','plus','打开视图')+'<span class="fill"></span>'+btn('pin','','pin',fixed.includes(lang)?'取消固定':'固定当前标签',fixed.includes(lang)?'pill on':'')+btn('full','','expand','放大预览')
 const t=texts[lang],gallery='<div class="gallery"><div class="frame">'+btn('prev','','left','上一页')+'<div class="paper"><img data-do="full" src="'+art(page,lang)+'" alt="'+esc((lang?english:headings)[page].join(' '))+'"></div>'+btn('next','','right','下一页')+'</div><div class="thumbs">'+headings.map((_,i)=>'<button data-do="p'+i+'" class="'+(page===i?'sel':'')+'" title="第 '+(i+1)+' 页"><img alt="" src="'+art(i,lang)+'"></button>').join('')+'</div></div>'
 const copy='<div class="copy">'+(mode==='C'?'<div class="identity"><span class="avatar">林</span><b>'+(lang?'Field Notes':'山野手记')+'</b><span class="fill"></span><small>'+(lang?'@fieldnotes':'小红书预览')+'</small></div>':'<div class="flex">发布文案<span class="fill"></span>'+btn('copy','','copy','复制文案')+'</div>')+'<h2>'+esc(t[0])+'</h2><p>'+esc(t[1])+'</p><div class="tags">'+esc(t[2])+'</div>'+(mode==='C'?'<div class="flex">'+icon('heart',21)+icon('bookmark',21)+icon('comment',21)+'</div>':btn('edit','编辑文案','craft','','soft'))+'</div>'
 $('#stage').innerHTML=mode==='C'?'<div class="reader">'+gallery+copy+'</div>':gallery+copy
 $('#tools').innerHTML='<small>'+(page+1)+' / 5　·　'+(saved?'已存本机':'草稿')+' v'+rev[lang]+'</small><span class="fill"></span>'+btn('edit',mode==='B'?'文案':'编辑','craft')+btn('save','保存','save')+btn('review',review[lang]?'已审核':'审核成品',review[lang]?'check':'eye','','primary')
 $('#chips').innerHTML=blank?'':btn('select',selected?'取消选区':'修改这一页','spark')+btn('polish','精简文案')
}
function chat(){
 $('#chat').innerHTML=(blank?'<div class="idle"><button class="mascot" data-do="settings">'+petHtml()+'</button><h2>今天想分享什么？</h2><small>可以先聊一个想法，也可以继续修改右侧作品。</small></div>':'<div class="user">用山水摄影讲讲留白，做一组小红书图文，再给 X 的读者写一版英文。</div><div class="reply"><details><summary>'+icon('check',16)+'已完成 4 步工作'+icon('right',13)+'</summary><div class="trace">01　梳理主题与受众<br>02　绘制 5 幅山水插画<br>03　编排中文卡片和英文版本<br>04　整理文案，等待审核<br>演示资料 · 原创插画 · 无模型调用</div></details><p>我用<strong>一叶小舟</strong>串起了这组图。先看远山间的雾，再看船头前的水，让读者自己发现留白的作用。</p><p>两版都准备好了。英文版换了一个开头，从按下快门前的选择讲起。</p><button class="result" data-do="tab0"><img src="'+art(0)+'" alt=""><span>山水之间，留白的艺术<small>5 张图　·　2 个平台版本</small></span><span class="fill"></span>'+icon('right',15)+'</button></div>')+msgs.join('')
}
function show(title,html,side=false){
 dlg.className=side?'side':''
 $('#drawer').innerHTML='<div class="flex"><h2>'+title+'</h2><span class="fill"></span>'+btn('dismiss','','close','关闭')+'</div>'+html
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=0
}
const row=(a,t,d,img='')=>'<button class="row" data-do="'+a+'">'+img+'<span>'+t+'<small>'+d+'</small></span><span class="fill"></span>'+icon('right',15)+'</button>'
function openTab(i){lang=i;closed=closed.filter(n=>n!==i);selected=false;draw()}
function changed(){review[lang]=false;rev[lang]++;saved=false;draw()}
function say(q,a){msgs.push('<div class="user">'+esc(q)+'</div><div class="reply">'+esc(a)+'</div>');chat();$('#chat').scrollTop=$('#chat').scrollHeight}
function restore(){
 if(!origin)return
 const old=origin;origin=null;page=old.page;lang=old.lang;closed=old.closed;draw()
}
dlg.addEventListener('cancel',restore)
function act(a){
 if(a==='dismiss'){dlg.close();return restore()}
 if(a==='back'){return restore()}
 if(dlg.open&&!['apply','pet0','pet1','pet2'].includes(a))dlg.close()
 if(['A','B','C'].includes(a)){mode=a;location.hash=a;draw();return}
 if(/^p\d$/.test(a)||a==='next'||a==='prev'){page=a[0]==='p'&&a!=='prev'?Number(a[1]):(page+(a==='next'?1:4))%5;selected=false;draw();return}
 if(a.startsWith('close')){const i=Number(a[5]);if(fixed.includes(1-i)===false&&closed.includes(1-i))return note('保留最后一个视图');closed.push(i);return openTab(1-i)}
 if(/^tab\d/.test(a))return openTab(Number(a[3]))
 if(a==='pin'){fixed=fixed.includes(lang)?fixed.filter(x=>x!==lang):[...fixed,lang];return draw()}
 const t=texts[lang],h=(lang?english:headings)[page]
 const versions=names.map((n,i)=>row('tab'+i,n,(review[i]?'已审核':'待审核')+' · v'+rev[i],'<img src="'+art(0,i)+'" alt="">')).join('')
 if(a==='tabs'||a==='library')return show(a==='tabs'?'打开视图':'作品 · 山水摄影','<h3>一个主题 · 两个平台版本</h3>'+versions+'<p>作品保存在当前浏览器，关闭视图不会删除作品。</p>',true)
 if(a==='tasks'||a==='inbox'){
 const inbox=a==='inbox'
 return show(inbox?'个人信息':'任务', (inbox?'<div class="row"><span class="avatar">林</span><span>山野手记<small>个人创作者 · 摄影项目</small></span></div>':'')+'<h3>待我处理 · '+review.filter(v=>!v).length+'</h3>'+names.map((n,i)=>review[i]?'':row('audit'+i,'审核 · '+n,'版本 '+rev[i]+'　仅确认内容','<img src="'+art(0,i)+'" alt="">')).join('')+(review.every(Boolean)?'<p>已全部处理。</p>':'')+(inbox?row('knowledge','它了解的我','查看个人资料与偏好')+row('settings','伙伴与界面设置','修改形象与工作区'):'<h3>执行记录</h3>'+row('history','山水摄影 · 留白','图文制作已完成，未发布')),true)
 }
 if(a.startsWith('audit')){origin={lang,page,closed:[...closed]};openTab(Number(a[5]));return act('review')}
 if(a==='review')return show('审核成品', '<p>山野手记　/　'+names[lang]+'　/　v'+rev[lang]+'</p><div style="display:flex;gap:5px">'+headings.map((_,i)=>'<img style="width:18.5%;border-radius:5px" src="'+art(i,lang)+'">').join('')+'</div><h3>'+esc(t[0])+'</h3><p>'+esc(t[1])+'</p><p>'+esc(t[2])+'</p><p>仅确认此版本内容，不会向平台发送。后续改稿需重新核对。</p><div class="flex">'+btn('edit','返回修改','craft')+'<span class="fill"></span>'+btn('approve',review[lang]?'完成':'确认此版','check','','primary')+'</div>')
 if(a==='approve'){review[lang]=true;restore();draw();return note('当前版本已审核 · 未发布')}
 if(a==='edit'||a==='select'){
 origin=null;
 if(a==='select'&&selected){selected=false;draw();return}
 return show('编辑 · '+names[lang],'<h3>第 '+(page+1)+' 页 · 图片标题</h3><div class="flex"><input style="width:47%" id="one" maxlength="14" value="'+esc(h[0])+'"><input style="width:47%" id="two" maxlength="14" value="'+esc(h[1])+'"></div><h3>发布标题与正文</h3><input style="width:100%" id="title" value="'+esc(t[0])+'"><textarea id="body" rows="8">'+esc(t[1])+'</textarea><div class="flex">'+btn('dismiss','取消')+'<span class="fill"></span>'+btn('apply','应用修改','','','primary')+'</div>')
 }
 if(a==='apply'){
 const v=['one','two','title','body'].map(i=>$('#'+i).value.trim())
 if(v.some(x=>!x))return $('#drawer h2').textContent='请补充空白内容'
 dlg.close();if(v.join('|')===[...h,t[0],t[1]].join('|'))return
 ;[h[0],h[1],t[0],t[1]]=v;changed();chat();return note('已修改当前版本 · 可保存到本机')
 }
 if(a==='polish'){
 let short=lang?'Wait for mist between ridges. Give a boat room to drift. Leave the edges quiet.':'山间留雾，船前留水。按下快门之前，再看看四个角。'
 if(t[1]!==short){t[1]=short;changed()}
 return say('精简文案','已精简当前平台的配文，保留了雾、小舟和边缘三个观察点。')
 }
 if(a==='knowledge')return show('知识 · 它了解的我','<h3>摄影与自然</h3><p>偏爱山水摄影，用画面讲清楚构图和光线。</p><h3>表达习惯</h3><p>从具体场景开始，少用抽象概念。英文版面向摄影初学者重新编排。</p><h3>视觉偏好</h3><p>安静的蓝灰色，充足的留白，清楚的视觉重心。</p><small>以上都是本次设计使用的虚构资料。</small>',true)
 if(a==='settings'){
 show('伙伴与工作区','<h3>伙伴形象</h3><div class="flex">'+['小熊猫','抽象光球','极简头像'].map((t,i)=>btn('pet'+i,t,'','',i===pet?'pill on':'pill')).join('')+'</div><h3>形象大小</h3><input aria-label="形象大小" type="range" id="scaler" min=".7" max="1.25" step=".05" value="'+size+'"><h3>左右分区</h3><label><input id="adapt" type="checkbox" '+(auto?'checked':'')+'> 按审阅场景自动调整</label><p>默认左侧 32%。拖动分隔线可手动调整，双击恢复默认。</p>'+row('intro','设计预览说明','当前为离线样稿'),true)
 $('#scaler').oninput=e=>{size=Number(e.target.value);draw()}
 $('#adapt').onchange=e=>{auto=e.target.checked;updateRatio()};return
 }
 if(a.startsWith('pet')){pet=Number(a[3]);draw();chat();return act('settings')}
 if(a==='new'||a==='home'){blank=a==='new';msgs=[];$('#chat').scrollTop=0;chat();draw();$('#input').focus();return}
 if(a==='history')return show('历史会话',row('home','山水之间，留白的艺术','继续之前的创作')+row('new','新对话','保留右侧成品'),true)
 if(a==='copy'&&!navigator.clipboard)return act('edit')
 if(a==='copy')return navigator.clipboard.writeText(t.join('\n\n')).then(()=>note('已复制文案')).catch(()=>act('edit'))
 if(a==='save'){
 try{localStorage.setItem('md-design-53',JSON.stringify({texts,english,headings,rev,review}));saved=true;draw();note('已保存至当前浏览器')}catch{note('当前浏览器未允许本地保存')}return
 }
 if(a==='full'){document.body.classList.toggle('fullscreen');if(document.body.classList.contains('fullscreen'))note('点击图片或按 Esc 退出');return}
 if(a==='attach')return $('#file').click()
 if(a==='intro')return show('MediaDesk · 设计预览','<p>选择底部 A、B、C 或按数字 1、2、3。三个方案共用同一份稿件。</p><p>A　同时核对卡片和文案。<br>B　大图配竖排缩略图，点「文案」改稿。<br>C　模拟读者视角，左右切换卡片。</p><p>拖动左右分隔线、点击头像审核、点图片放大，试试修改第二页标题。可在设置里切换伙伴形象。</p><p>演示仅含当前主题。对话是本地预设，保存仅写入当前浏览器。不会调用模型、连接账号或发布。</p>'+btn('reset','重置演示稿','history'))
 if(a==='reset'){localStorage.removeItem('md-design-53');location.reload()}
}
document.addEventListener('click',e=>{let b=e.target.closest('[data-do]');if(b)act(b.dataset.do);if(e.target===dlg&&e.target.getBoundingClientRect().left>e.clientX)act('dismiss')})
document.addEventListener('keydown',e=>{
 if(dlg.open||/INPUT|TEXTAREA/.test(e.target.tagName))return
 if(/^[123]$/.test(e.key))act('ABC'[Number(e.key)-1])
 if(e.key==='Escape')document.body.classList.remove('fullscreen')
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
 let d=e.key==='ArrowLeft'?-1:1
 if(e.target.id==='drag')resize(split+d);else act(d===1?'next':'prev')
 }})
function resize(n){auto=false;split=Math.min(48,Math.max(24,n));updateRatio()}
$('#drag').onpointerdown=e=>{$('#drag').setPointerCapture(e.pointerId);$('#drag').onpointermove=m=>resize(m.clientX/innerWidth*100)}
$('#drag').onlostpointercapture=()=>$('#drag').onpointermove=null
$('#drag').ondblclick=()=>resize(32)
$('form').onsubmit=e=>{
 e.preventDefault();let q=$('#input').value.trim();if(!q)return $('#input').focus()
 $('#input').value=''
 if(/精简|缩短/.test(q))return act('polish')
 if(/英文|English/i.test(q)){openTab(1);return say(q,'已切换到 X 英文版。')}
 if(/第[一二三四五1-5]页/.test(q)){const n=q.match(/第(.)页/)[1];page=Number(n)-1||0;if(isNaN(Number(n)))page='一二三四五'.indexOf(n);draw();say(q,'已定位到第 '+(page+1)+' 页，你可以在编辑器中直接修改。');return act('edit')}
 say(q,'这是离线设计预览。可以试试「精简文案」「修改第二页」或「查看英文版」。')
}
$('#input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}}
$('#file').onchange=e=>{let f=e.target.files[0];if(!f||!f.type.startsWith('image/'))return;show('本地参考图','<img style="width:100%;margin:16px 0" alt="本地预览"><small>仅本地查看，未上传。</small>');$('#drawer img').src=URL.createObjectURL(f);e.target.value=''}
document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon,b.dataset.icon==='down'?13:19)))
try{let d=JSON.parse(localStorage.getItem('md-design-53'));if(d){[texts,english,headings].forEach((ar,i)=>ar.splice(0,ar.length,...d[['texts','english','headings'][i]]));rev=d.rev;review=d.review;saved=true}}catch{}
draw();chat()
