const local=/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/
export const available=(files:unknown):files is string[]=>Array.isArray(files)&&files.length>=1&&files.length<=12&&new Set(files).size===files.length&&Array.from(files).every(name=>typeof name==='string'&&local.test(name))
export function plan(files:string[],times:number[]){
  if(!available(files))throw Error('请选择不重复的本地 PNG 图组。')
  if(!Array.isArray(times)||times.length!==files.length||!Array.from(times).every(n=>Number.isSafeInteger(n)&&n>=1&&n<=15))throw Error('每张可停留 1 至 15 秒。')
  let frames=0
  const clips=files.map((file,index)=>{
    const start=frames
    const duration=times[index]
    if(duration===undefined)throw Error('缺少画面时长')
    frames+=duration*24
    return Object.freeze({ start,end:frames,file,index })
  })
  if(frames>1440)throw Error('短片不能超过 60 秒，请缩短每张的停留时间。')
  return Object.freeze({ frames,seconds:frames/24,clips:Object.freeze(clips) })
}
export function seek(cut:ReturnType<typeof plan>,frame:number){
  if(!Number.isSafeInteger(frame)||frame<0||frame>=cut.frames)throw Error('时间位置越界。')
  const match=cut.clips.find(clip=>frame<clip.end)
  if(!match)throw Error('时间位置越界。')
  return match
}
