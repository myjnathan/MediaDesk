// Video blobs are browser-local. The project keeps the source revision in localStorage.
function mediaStore(action, id, blob) {
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('md-studio-54',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('films')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>{
   const db=req.result,tx=db.transaction('films',action==='get'?'readonly':'readwrite')
   const store=tx.objectStore('films')
   const q=action==='put'?store.put(blob,id):action==='clear'?store.clear():store[action](id)
   tx.oncomplete=()=>{db.close();resolve(q.result)}
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}
function viewMovie(blob,title,tip){
 const url=URL.createObjectURL(blob)
 show(title,'<video controls playsinline style="max-height:55vh;width:100%" src="'+url+'"></video><p>'+tip+'</p>'+primary('dismiss','完成'))
 dlg.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true})
}
async function keepMovie(clip,blob){
 let tip='当前浏览器未能保存视频，关闭后仅保留分镜。'
 try {
  const id=clip.media||crypto.randomUUID()
  await mediaStore('put',id,blob)
  clip.media=id;save()
  if(storageOK)tip='已保存到当前浏览器。重开作品，选择「代码短片」查看上次生成结果。'
 }catch{}
 if(dlg.open&&$('#encoding'))viewMovie(blob,'已生成 · 本地短片',tip)
}
async function replay(clip){
 try{
  const blob=await mediaStore('get',clip.media)
  if(blob&&cur()?.clip===clip)return viewMovie(blob,'已保存的短片','源稿 v'+clip.version+' · '+clip.seconds*clip.images.length+' 秒 · 仅本机')
 }catch{}
 note('没有找到视频文件，请从分镜重新生成')
}
