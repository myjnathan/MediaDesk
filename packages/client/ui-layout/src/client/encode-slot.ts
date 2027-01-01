// Custom desktop protocols may lack Web Locks. Keep a per-renderer queue there.
let tail=Promise.resolve()
export async function encodeSlot<T>(signal:AbortSignal,job:()=>Promise<T>):Promise<T>{
  signal.throwIfAborted()
  if(globalThis.navigator?.locks){
    return navigator.locks.request('alca.video.encode',{ signal },async()=>{
      signal.throwIfAborted()
      return job()
    })
  }
  const run=tail.then(()=>{
    signal.throwIfAborted()
    return job()
  })
  tail=run.then(()=>{},()=>{})
  // A queued cancellation must resolve immediately. An active encoder keeps
  // its slot until the job's finally block has closed it.
  let cancel:()=>void
  const aborted=new Promise<never>((_,reject)=>{
    cancel=()=>reject(signal.reason)
    signal.addEventListener('abort',cancel,{ once:true })
  })
  try{return await Promise.race([run,aborted])}
  finally{signal.removeEventListener('abort',cancel!)}
}
