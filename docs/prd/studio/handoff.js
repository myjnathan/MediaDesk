'use strict'
// Offline fixtures exercise routing, not general-purpose writing or publishing.
const wordNames={post:'X 英文单帖',thread:'X 英文串帖',article:'公众号文章'}
const wordTab=k=>k==='article'?4:3
function isInquiry(q){
 const instruction=q.split(/(?:标题|这句|文案|正文|短帖|配文)改[为成]/)[0]
 return /先别|别改|(?:不要|不必|不用|暂不|先不|无需|禁止|别)(?:再|直接|帮我|实际|做任何)?(?:动|改|修改|精简|缩短|执行|保存|发布|生成|调整|重写|删)|只问|仅咨询|只说|只建议|只分析|只解释|只讨论|可否|能否|如何|为什么|怎么|什么|是否|会不会|能不能|[?？]|吗[。！]?$/.test(instruction)
}
function requested(q){
 const x=/(?:(?:^|[^a-z])x(?![a-z])|推特|twitter)/i.test(q)
 const red=/小红书/.test(q),wx=/公众号/.test(q)
 const text=x&&(!/图文|多图|配图/.test(q)||/纯文|短帖|串帖|无图|不要配图|不配图/.test(q))
 return {single:red&&!x&&!wx,red,keys:[...(text?[/串帖|thread/i.test(q)?'thread':'post']:[]),...(wx?['article']:[])]}
}
function scopedWork(j){
 const {red,keys}=j.scope
 const walk=/步行|散步|walk|徒步/i.test(j.q)
 const topic=walk?'周末散步':j.q.match(/关于(.{1,30}?)(?:的|[，。])/u)?.[1]||j.q.slice(0,28)
 const w=red?work(topic,j.q,j.project):{topic,prompt:j.q,project:j.project,v:[],log:[],duration:3}
 if(red)w.v.length=1
 w.recent=Date.now()
 w.formats=[...(red?[0]:[]),...keys.map(wordTab)]
 const post=walk?'I went for a walk this weekend without checking the map. Two streets from home, I found a tiny bakery I had passed a hundred times on the bus.':'A little space changes the story. Leave room in front of a boat and suddenly you can picture where it might go.'
 const article=walk?'周末出门，我刻意没开地图。\n\n离家两条街，面包香把我领进一家小店。平时坐车从门口经过，我从没注意过它。':'我把同一张照片裁了两次。船头前多留一点水面，就能想象船还要走多远。'
 w.words={x:keys[0],wx:'article',title:topic,summary:article.split('\n')[0],article,post,
  thread:[post,walk?'On Monday I took the same route on foot. This time I brought home bread.':'Crop the other side. Now the same boat seems to be leaving somewhere.']}
 w.requested=keys
 for(const k of keys)wordRecord(w,k)
 if(!walk)w.log.push(['','离线示例仅演示摄影文案与周末散步，其他主题请替换示例正文。'])
 if(j.citations?.length)w.log.push(['','本地文字演示未自动采用资料，请手动核对。'])
 return w
}
function wordRecord(w,k){
 w.reviews??={}
 return w.reviews[k]??={version:1,approved:false}
}
const mainKey=k=>k==='share'?'article':k
function wordText(w,k){
 const d=w.words
 return k==='thread'?d.thread.join('\n\n'):k==='article'?[d.title,d.article].join('\n\n'):d.post
}
function saveWords(w,k,patch){
 if(Object.keys(patch).every(key=>JSON.stringify(w.words[key])===JSON.stringify(patch[key])))return false
 const r=wordRecord(w,mainKey(k))
 Object.assign(w.words,patch)
 r.version++;r.approved=false;w.recent=Date.now()
 return true
}
function textCommand(w,q){
 const d=w.words,k=wordKey(d)
 if(/^(修改|编辑|改稿)$/.test(q)){me().input='';refresh();return wordAction('wordEdit')}
 const replace=q.match(/^(?:请|现在)?(?:把)?(?:文案|正文|短帖|配文)改[为成](.+)$/s)
 if(k==='thread'||(!replace&&!/^(?:请|现在|帮我|直接)*(?:精简|缩短)/.test(q))){
  return note('请点「编辑文字」修改。输入已保留，原稿未变。')
 }
 const field=k==='share'?'summary':k
 const shorter=d[field].split(/(?<=[.!?。！？])\s*|\n/)[0]
 const next=replace?replace[1].trim():shorter
 if(!next)return note('请保留正文')
 const changed=saveWords(w,k,{[field]:next})
 me().input=''
 message(q,changed?'已更新当前文字版，请核对后交接。':'没有可进一步缩短的句子，已保留原文。')
 refresh()
}
function wordPending(w,j){
 return Object.entries(w.reviews||{}).flatMap(([k,v])=>v.approved?[]:[{j,k,v,w}])
}
function workSummary(w){
 return [...w.v.map((v,l)=>channel[l]+' '+(v.approved?v.status:'待审核')),
  ...Object.entries(w.reviews||{}).map(([k,r])=>wordNames[k]+' v'+r.version+(r.approved?' 待手动发布':' 待审核'))].join(' / ')
}
function wordTools(w,k){
 const key=mainKey(k),r=w.reviews?.[key]||{version:1},id=me().current+':'+key
 return '<small>本地 · v'+r.version+(r.approved?' · 已核对':'')+'</small><span class="fill"></span>'+
  btn('wordEdit',k==='share'?'编辑摘要':'编辑文字','craft')+
  primary((r.approved?'textHandoff:':'textReview:')+id,r.approved?'手动交接':'审核文字',r.approved?'arrow':'eye')
}
let textTarget
function textFlow(a,i,k){
 if(a==='textReview'||a==='textHandoff'){
  const w=me().works[i],r=wordRecord(w,k)
  textTarget={w,k,version:r.version,text:wordText(w,k)}
 }
 const t=textTarget,w=t.w,r=w.reviews[t.k],j=me().works.indexOf(w)
 if(j<0||t.version!==r.version||t.text!==wordText(w,t.k)){
  dlg.close();refresh();return note('当前稿已变更，请重新核对')
 }
 const info='<p>'+esc(me().label)+'　/　'+wordNames[t.k]+'　/　v'+r.version+'</p>'
 if(a==='textEdit'){
  leaveDesk();if(j!==me().current)openWork(j)
  openTab(wordTab(t.k));w.words[t.k==='article'?'wx':'x']=t.k
  dlg.close();refresh();return wordAction('wordEdit')
 }
 if(a==='textApprove'){
  r.approved=true;dlg.close();refresh();return note('已核对此版，未发布')
 }
 if(a==='copyTransfer'){
  const status=$('#copyStatus'),field=$('#transfer')
  const fallback=()=>{field.focus();field.select();status.textContent='请按 ⌘ C 或 Ctrl C 手动复制。'}
  if(!navigator.clipboard)return fallback()
  return navigator.clipboard.writeText(t.text).then(()=>status.textContent='已复制，请在目标平台核对账号并粘贴。').catch(fallback)
 }
 const summary=t.k==='article'?'<p>分享摘要 · '+esc(w.words.summary)+'</p>':''
 if(a==='textHandoff'&&r.approved){
  return show('手动交接 · 未发布',info+summary+'<textarea id="transfer" readonly rows="8" aria-label="已核对的正文">'+esc(t.text)+'</textarea>'+
   '<p id="copyStatus" role="status">仅本地保存。请复制后前往'+(t.k==='article'?'公众号后台另填摘要':'X')+'，核对账号'+(t.k==='thread'?'并按空行分帖，逐条检查回复关系':'')+'，由你发布。</p>'+
   '<div class="actions">'+soft('dismiss','返回作品')+primary('copyTransfer','复制文字','copy')+'</div>')
 }
 show('审核文字',info+summary+'<div class="textProof">'+esc(t.text)+'</div><p>仅确认当前版本，不会对外发送。</p><div class="actions">'+soft('textEdit','返回修改')+btn('dismiss','稍后')+primary('textApprove','确认此版','check')+'</div>')
}
