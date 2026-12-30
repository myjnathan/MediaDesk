// One bounded LRU per host. IDs come from the session registry, never from a file path.
export function makeCache(limit=24*1024*1024){
 const fragments=new Map()
 let size=0
 const key=(job,shot)=>JSON.stringify([job.id,job.engine,shot.prompt,shot.camera,shot.seed,shot.seconds])
 function remove(k){
  const value=fragments.get(k)
  if(value){size-=value.length;fragments.delete(k)}
  return value
 }
 return {
  get(job,shot){
   const k=key(job,shot),value=remove(k)
   if(value){size+=value.length;fragments.set(k,value)}
   return value
  },
  put(job,shot,bytes){
   if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>limit)return false
   const k=key(job,shot)
   remove(k)
   while(size+bytes.length>limit)remove(fragments.keys().next().value)
   fragments.set(k,bytes)
   size+=bytes.length
   return true
  },
  clear(){fragments.clear();size=0}
 }
}
