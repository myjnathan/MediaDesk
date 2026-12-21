'use strict'
paths.article='M5 3h14v18H5zM8 7h8M8 11h8M8 15h5'
paths.repost='M3 9l4-4 4 4M7 5v10a2 2 0 0 0 2 2h3m9-2-4 4-4-4m4 4V9a2 2 0 0 0-2-2h-3'
paths.share='M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6'
function addReaders(u){
 if(u.readers)return
 u.tabs=[...new Set([...(u.tabs.includes(0)?[0]:[]),3,4,...u.tabs])]
 u.readers=true
}
for(const u of db.profiles){
 addReaders(u)
 for(const w of u.works)if(w.place)addReaders(w.place)
}
function readingDraft(w){
 const sample=w.topic===texts[0][0]
 return w.words??={
  x:'post',wx:'article',
  post:sample?'A boat needs somewhere to go.\n\nI took two frames of the same boat. In one, the bow almost touched the edge. In the other, I left open water ahead.\n\nSame boat. Same light. Only the second picture felt like it was moving.':w.v[1].body,
  thread:sample?[
   'I kept the photo with more empty water.\n\nTwo frames, taken seconds apart. In one the boat looked stuck. In the other it was going somewhere. The difference was a few inches of space in front of the bow.',
   'Try it with a photo you already have. Crop right up to the bow, then pull the edge back. Watch where your eyes go after they leave the boat.',
   'Now try the opposite. Leave the space behind the boat. Suddenly the same scene feels like a departure.\n\nWhich story did you want to tell?'
  ]:w.v[1].body.split(/\n\n+/),
  title:sample?'同一条船，为什么我选了更空的那张照片？':w.v[0].title,
  summary:sample?'同一条船，同一片湖。只挪了一下取景框，照片里的时间就变了。':w.v[0].body.slice(0,65),
  article:sample?`那天早上，湖面起了薄雾。我站在岸边等了半小时，终于等来一条小船。它往右走，我跟着它拍了两张。

晚上回家选片，我在这两张之间来回切了十几次。奇怪的是，船更小、水面更多的那张，我总忍不住多看一会儿。

## 船头离画框还有多远？

第一张里，我把船放得很大。船头离右边框只差一点，视线从船尾滑到船头，立刻就撞上了画框。

第二张里，船靠左，前面留了大半幅水面。我看着那片空白，竟然开始猜它会在哪儿靠岸。

> 那片水面，装下了船还没走完的路。

## 留在船尾，会怎么样？

我又把第二张裁了一次。这回，空出来的水面全在船尾。我的目光顺着水纹往回走，开始好奇它刚刚离开的地方。

同一张照片，一次让我想到目的地，一次让我想到来处。

## 下次选片，试着多留一张

找一张有人走路、车在开，或者鸟正飞过的照片。先把空白留在前面，再留在后面。把两张并排放好，隔几分钟再回来。

你先看见的是它要去的地方，还是它刚刚离开的地方？`:w.v[0].body
 }
}
function wordKey(d){return me().tab===3?d.x:d.wx}
function readingView(){
 const w=cur(),u=me(),d=readingDraft(w),x=u.tab===3,k=wordKey(d)
 const tabs=x?[['post','单帖'],['thread','串帖']]:[['article','正文'],['share','分享摘要']]
 const control=w.requested&&x?'<span style="padding:6px 15px">'+wordNames[k]+'</span>':tabs.map(([id,t])=>btn('reading:'+id,t,'','',id===k?'current':'')).join('')
 const author=esc(u.label)
 const body=x?(k==='thread'?d.thread:[d.post]).map((t,i,all)=>
  '<div class="tweet"><div class="portrait">'+(w.formats?'<span class="avatar">F</span>':image(w))+'</div><div class="postBody"><div class="by"><b>Field Notes</b> @fieldnotes <span class="fill"></span>'+(all.length>1?(i+1)+' / '+all.length:'')+'</div><div class="postText">'+esc(t)+'</div><div class="signals" aria-hidden="true">'+['comment','repost','heart','bookmark','share'].map(ic=>icon(ic,17)).join('')+'</div></div></div>'
 ).join(''):k==='share'?'<button class="shareStory" data-do="reading:article"><small>'+author+'</small><strong>'+esc(d.title)+'</strong><span>'+esc(d.summary)+'</span><small>阅读全文　→</small></button>':
 '<article><h1>'+esc(d.title)+'</h1><div class="bylineWX"><span>原创</span> '+author+'　<time>早上 08:30</time></div>'+
 d.article.split(/\n+/).filter(t=>t.trim()).map(t=>t.startsWith('## ')?'<h2>'+esc(t.slice(3))+'</h2>':t.startsWith('> ')?'<blockquote>'+esc(t.slice(2))+'</blockquote>':'<p>'+esc(t)+'</p>').join('')+'<div class="signature">'+author+'　·　全文完</div></article>'
 $('#stage').innerHTML='<div class="wordView"><div class="readSwitch">'+control+'</div><div class="readingPaper '+(x?'feed':k)+'">'+body+'</div></div>'
 $('#stage').scrollTop=0
 $('#modes').innerHTML=btn('wordEdit','编辑文字','craft')+btn('mode:2','阅读预览','eye','','on')
 $('#tools').innerHTML=wordTools(w,k)
 $('#chips').innerHTML=btn('wordEdit','改稿','craft')+btn('reading:'+tabs.find(([id])=>id!==k)[0],tabs.find(([id])=>id!==k)[1],'article')
 if(w.requested&&x)$('#chips').innerHTML=btn('wordEdit','改稿','craft')
 $('#input').placeholder='询问修改建议，或输入「精简当前配文」'
 $('#tabs .on')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function wordAction(a,arg){
 const d=readingDraft(cur()),k=wordKey(d),x=me().tab===3
 if(a==='reading'){d[x?'x':'wx']=arg;return refresh()}
 const key=k==='share'?'summary':k
 const values=k==='thread'?d.thread:[d[key]]
 if(a==='wordCopy'){
  if(!navigator.clipboard)return wordAction('wordEdit')
  return navigator.clipboard.writeText(values.join('\n\n')).then(()=>note('已复制')).catch(()=>wordAction('wordEdit'))
 }
 if(a==='wordEdit'){
  show('编辑'+({post:'英文单帖',thread:'英文串帖',article:'公众号正文',share:'分享摘要'})[k],
   (x?'':label('文章标题',input('wordTitle',d.title,90)))+
   values.map((v,i)=>label(k==='thread'?'第 '+(i+1)+' 帖':k==='share'?'摘要':'正文','<textarea class="wordField" id="wordBody'+(i||'')+'" rows="'+(k==='article'?13:k==='thread'?4:8)+'">'+esc(v)+'</textarea>')).join('')+
   '<p id="wordHint" role="status">'+(k==='article'?'用 ## 开头分节，用 > 开头引用。':'')+'仅修改当前文字稿，不影响图文交接。</p>'+soft('dismiss','取消')+primary('wordSave','保存修改'))
  return
 }
 const edited=Array.from(document.querySelectorAll('.wordField'),e=>e.value.trim())
 const title=$('#wordTitle')?.value.trim()
 if(edited.includes('')||title==='')return $('#wordHint').textContent='请填好标题及正文后保存。'
 saveWords(cur(),k,{...(x?{}:{title}),[key]:k==='thread'?edited:edited[0]})
 dlg.close();refresh()
}
