import {historyStore,projectHome} from './history.mjs'
import {fingerprint} from './montage.mjs'
import {realpath,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {makeCache} from './shots.mjs'
import {randomUUID} from 'node:crypto'
import {resolve,basename,dirname} from 'node:path'
import {generate,ready,shotSize} from './render.mjs'

const engines=['wan','orbit3d','code','hybrid']
const refusal=new Set(['conflict','denied','declined','cancelled','rejected','closed','storage'])
const lookup=/(?:视频|成片|动画|影片|短片|片子).{0,12}(?:在哪|去哪里|去哪儿|找不到|没看到|怎么找)|(?:在哪|哪里|哪儿|怎么找|找不到|没看到).{0,12}(?:视频|成片|动画|影片|短片|片子)/u
const shotFields={
 prompt:{type:'string',required:true,description:'Wan 用英文写主体、动作、场景和光线。orbit3d、code、hybrid 仅传 16 字内的短标题，可用中文。'},
 seconds:{type:'integer',required:true,description:'1 到 5 秒。'},
 camera:{type:'string',required:true,enum:['chase','orbit','flyby','portal']},
 seed:{type:'integer',required:true,description:'0 到 2147483647。重做时保留其他镜头种子。'}
}
const shot={type:'object',properties:shotFields,additionalProperties:false}
const parameters={
 action:{type:'string',required:true,enum:['list','plan','assemble','splice','trim','proof','revise','render','status','cancel','show']},
 engine:{type:'string',enum:engines},sourceJob:{type:'string',description:'仅 hybrid。作者选中的本会话动态原片 job，不能是路径。'},title:{type:'string'},
 clips:{type:'array',items:{type:'object',additionalProperties:false,properties:{
  job:{type:'string',required:true},position:{type:'integer',required:true},label:{type:'string'},inFrame:{type:'integer'},outFrame:{type:'integer'}
 }}},
 shots:{type:'array',items:shot},id:{type:'string'},version:{type:'integer'},inFrame:{type:'integer'},outFrame:{type:'integer'},
 position:{type:'integer',description:'第几个镜头，从 1 开始。'},shot
}
export function registerDirector(ctx,{defineTool,ToolArgsError,mediaInput,textOf,requestStudio,home}){
 const deny=message=>{throw new ToolArgsError([message])}
 home=projectHome(home)
 const cache=makeCache()
 const sessions=new Map(),saved=historyStore(home)
 let busy,closed=false
 ctx.on('dispose',()=>{closed=true;busy?.controller.abort();cache.clear();if(!busy)saved.close()})
 function exact(row,keys){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).sort().join('|')!==keys.split(' ').sort().join('|')||
   !keys.split(' ').every(k=>Object.hasOwn(row,k)))deny('只提交当前操作的必要字段。')
 }
 function plain(v,max){
  if(typeof v!=='string'||!v.trim()||[...v].length>max||/[\x00-\x1f<>]|:\/\/|^[-/]|[\\/]{2}/u.test(v))deny('请用简短文字描述镜头，不提供指令、路径或链接。')
  return v.trim()
 }
 function clean(s,engine){
  exact(s,'prompt camera seed seconds')
  if(!shotFields.camera.enum.includes(s.camera)||!Number.isInteger(s.seconds)||s.seconds<1||s.seconds>5||
    !Number.isInteger(s.seed)||s.seed<0||s.seed>0x7fffffff)deny('请检查镜头机位、时长和随机种子。')
  return {prompt:plain(s.prompt,engine==='wan'?400:16),seconds:s.seconds,camera:s.camera,seed:s.seed}
 }
 const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
 const validFile=v=>/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mp4$/u.test(v.file)&&/^[a-f0-9]{64}$/u.test(v.hash)
 function validate(v){
  if(!v||!uuid.test(v.id)||!Number.isSafeInteger(v.version)||v.version<=0||
    (v.engine!=='cut'&&!engines.includes(v.engine))||(v.engine==='hybrid'&&!uuid.test(v.sourceJob))||!['planned','ready','running','failed','cancelled','interrupted'].includes(v.state)||
    !Array.isArray(v.shots)||!v.shots.length||v.shots.length>(v.engine==='wan'?3:6))deny('无效的分镜记录。')
  if(v.proof&&(!uuid.test(v.proof.id)||v.engine!=='wan'||v.shots.length!==1||v.shots[0].seconds>2||
     !Number.isInteger(v.proof.position)||v.proof.position<1||v.proof.position>3||!Number.isSafeInteger(v.proof.version)||v.proof.version<=0))deny('无效试拍。')
  if(v.ranges&&(v.engine!=='cut'||!Array.isArray(v.ranges)||v.ranges.length!==v.shots.length||
    v.ranges.some((r,i)=>!uuid.test(r.job)||!Number.isInteger(r.position)||r.position<1||r.position>6||
     !Number.isInteger(r.inFrame)||r.inFrame<0||!Number.isInteger(r.outFrame)||r.outFrame>(v.excerpt?720:120)||
     r.outFrame-r.inFrame<12||r.outFrame-r.inFrame!==v.shots[i].frames||v.shots[i].seconds!==v.shots[i].frames/24)||
    v.shots.reduce((n,s)=>n+s.frames,0)>576))deny('无效的时间范围。')
  plain(v.title,v.engine==='cut'?18:64)
  if(v.state==='ready'&&(!uuid.test(v.job)||!validFile(v)))deny('无效成片。')
  for(const s of v.shots){
   if(v.engine!=='cut'){clean(s,v.engine);continue}
   if(!validFile(s)||(!v.ranges&&(!Number.isInteger(s.seconds)||s.seconds<1||s.seconds>5))||!Number.isInteger(s.first)||s.first<0||s.first>720)deny('无效镜头。')
   plain(s.prompt,9)
  }
 }
 async function intact(v){
  try{
   const path=join(dirname(resolve(home)),'Studio','Exports',v.file)
   if(!validFile(v)||await realpath(path)!==path)return false
   const info=await lstat(path)
   return info.isFile()&&info.size<=33554432&&await fingerprint(path)===v.hash
  }catch{return false}
 }
 const shotOf=v=>Math.min(v.shots.length,1+Math.floor((v.progress??0)*v.shots.length/95))
 function summary(v){
  const frames=v.shots.reduce((n,s)=>n+Math.round(s.seconds*24),0)
  return {id:v.id,version:v.version,state:v.state,proof:v.proof,engine:v.engine,sourceJob:v.sourceJob,available:ready(v.engine,v.ranges),
   ...(v.ranges?{ranges:v.ranges,style:v.excerpt?'excerpt':'clean'}:{}),title:v.title,frames,duration:frames/24,job:v.job,
   shots:v.engine==='cut'?v.shots.map(({prompt,seconds})=>({prompt,seconds})):v.shots,
   sourceSizes:v.engine==='wan'?v.shots.map(s=>shotSize(s.seconds,v.proof)):undefined,motion:v.motion,
   currentShot:shotOf(v),reused:v.reused,delivery:v.delivery,file:v.file,error:v.error,progress:v.progress}
 }
 function followup(event){
  if(event.type!=='user/message'||event.data.source?.kind!=='user')return false
  const text=textOf(event.data.content).trim().replace(/\s+/gu,'')
  return /^(?:请问|请|帮我|让我|给我)?(?:打开|看下|看看|查看|预览|播放|显示)?(?:刚才|刚刚|之前|这条|那个|这个)?(?:生成|渲染|制作)?的?(?:视频|片子|动画|短片|成片)?(?:进度|进度如何|进度怎么样|到哪了|到哪一步了|怎么样了|好了吗|完成了吗|生成好了吗|在哪里|在哪儿|在哪|在哪看|预览|给我看)?[。？！?!]*$/u.test(text)&&
   /进度|到哪|怎么样了|好了吗|完成了吗|在哪|预览|播放|查看|打开|看看|给我看/u.test(text)
 }
 async function bridge(sid,args,signal,refuse){
  try{
   const reply=JSON.parse(await requestStudio(sid,args,AbortSignal.any([signal,AbortSignal.timeout(2000)])))
   if(reply?.ok)return reply
   if(reply?.ok===false&&refusal.has(reply.code))refuse?.()
  }catch(error){
   // Transport errors are transient. A foreground conflict explicitly retires this ticket.
   if(refusal.has(/^\[(\w+)\]/u.exec(error?.message)?.[1]))refuse?.()
  }
 }
 async function bind(sid,signal){
  const data=(await bridge(sid,{area:'media',action:'get'},signal))?.data
  if(data?.id&&data.draftKey)return {id:data.id,revision:data.draftKey}
 }
 async function present(v,sid,ticket,signal,auto=false){
  if(!ticket||!await intact(v)||closed||signal.aborted)return 'project'
  const dark=v.motion?.filter(r=>r.dark).map(r=>r.position).join(',')
  const bright=v.motion?.filter(r=>r.bright).map(r=>r.position).join(',')
  const weak=v.motion?.filter(r=>r.weak).map(r=>r.position).join(',')
  const reply=await bridge(sid,{area:'media',action:'motion',...ticket,title:v.title,mediaId:v.file,...(auto&&!v.proof?{auto:true,job:v.job}:{}),...(v.proof?{sample:v.proof.position}:{}),...(weak?{weak}:{}),...(bright?{bright}:{}),...(dark?{dark}:{})},signal)
  return reply?'offered':'project'
 }
 async function act(a,{agent,signal}){
  const history=agent?.session
  if(closed||signal?.aborted||!history?.id||!history.snapshotEvents||!home||basename(home)!=='harness')deny('需要当前项目的本地对话。')
  if(!a||typeof a!=='object'||JSON.stringify(a).length>12288)deny('请精简分镜。')
  const start=history.firstLifecycleSeq??0
  const last=mediaInput(history.snapshotEvents(start),start)
  const author=last?.type==='user/message'&&last.data.source?.kind==='user'?textOf(last.data.content).trim():''
  const sid=history.id
  if(typeof sid!=='string'||!sid.trim())deny('请先进入创作会话。')
  let current=sessions.get(sid)
  try{
   const epoch=saved.epoch()
   // A live local render holds object references for progress and cancellation.
   if(!current||(busy?.sid!==sid&&(current.epoch!==epoch||[...current.plans.values()].some(p=>p.state==='running')))){
    current={...saved.restore(sid,validate),epoch}
   }
   sessions.delete(sid)
   sessions.set(sid,current)
   if(sessions.size>16){
    const victim=[...sessions.keys()].find(key=>key!==busy?.sid)
    sessions.delete(victim)
   }
  }catch{deny('无法读取视频分镜记录，原文件已保留。请检查本机权限或空间。')}
  const {plans:list,clips:archive}=current
  const markers=[...author.matchAll(/片号\s*([a-f0-9]{8})(?![a-z0-9])/giu)]
  function selectedClip(){
   if(markers.length!==1)return
   const code=markers[0][1].toLowerCase()
   const matches=new Map()
   for(const item of [...archive.values(),...list.values()]){
    if(item.state==='ready'&&!item.proof&&item.file.slice(10,18)===code)matches.set(item.job,item)
   }
   if(matches.size===1)return matches.values().next().value
  }
  const pending=()=>[...list.values()].filter(p=>p.state==='interrupted'||p.state==='failed')
  function remember(row){
   const options=pending()
   current.resume=options.length===1&&(!row||options[0]===row)?{row:options[0],seq:last?.seq}:undefined
  }
  const write=(row,previous)=>{
   try{saved.save(sid,row,previous)}
   catch{sessions.delete(sid);deny('视频任务已变化或暂时无法写入，请重新读取。')}
  }
  if(a.action==='list'){
   exact(a,'action')
   remember()
   return {plans:[...list.values()].map(({id,title,version,engine,state,job,proof,file})=>({id,title,version,engine,state,job,proof,clipCode:state==='ready'&&!proof?file.slice(10,18):undefined})),
    clips:[...archive.values()].map(({id,job,title,version,shots,engine,file})=>({id,job,title,version,engine,clipCode:file.slice(10,18),count:shots.length,frames:shots.map(s=>Math.round(s.seconds*24))}))}
  }
  if(a.action==='assemble'||a.action==='splice'){
   const cleanCut=a.action==='splice'
   exact(a,'action title clips')
   if(!author||!Array.isArray(a.clips)||a.clips.length<(cleanCut?1:2)||a.clips.length>6)deny('请核对本会话选镜数量。')
   const title=plain(a.title,18)
   const shots=a.clips.map(c=>{
    exact(c,cleanCut?'job position inFrame outFrame':'job position label')
    const source=archive.get(c.job)
    if(!source||source.engine==='cut'||!Number.isInteger(c.position)||c.position<1||c.position>source.shots.length)deny('请核对任务与镜头编号，只能从本会话已生成的原片剪辑。')
    const first=source.shots.slice(0,c.position-1).reduce((n,s)=>n+s.seconds*24,0)
    if(cleanCut){
     const frames=c.outFrame-c.inFrame
     if(!Number.isInteger(c.inFrame)||c.inFrame<0||!Number.isInteger(c.outFrame)||frames<12||
       c.outFrame>source.shots[c.position-1].seconds*24)deny('请按每秒 24 帧选择片段，至少保留 12 帧，不可超出原镜头。')
     return {file:source.file,hash:source.hash,first:first+c.inFrame,frames,seconds:frames/24,prompt:'原片'}
    }
    return {file:source.file,hash:source.hash,first,seconds:source.shots[c.position-1].seconds,prompt:plain(c.label,9)}
   })
   if(shots.reduce((n,s)=>n+Math.round(s.seconds*24),0)>576)deny('本次剪辑最多 24 秒。')
   for(const old of list.values())if(old.engine==='cut'&&old.title===title&&(!cleanCut||JSON.stringify(old.ranges)===JSON.stringify(a.clips))&&JSON.stringify(old.shots)===JSON.stringify(shots))return summary(old)
   if(list.size>=48)deny('本次会话的分镜数量已到上限。')
   const v={engine:'cut',shots,title,...(cleanCut?{ranges:a.clips.map(({job,position,inFrame,outFrame})=>({job,position,inFrame,outFrame}))}:{}),id:randomUUID(),version:1,state:'planned'}
   write(v)
   list.set(v.id,v)
   return summary(v)
  }
  // Resolve the author selection against the session catalog, never a path in model input.
  async function selectedSource(job,existing=false){
   const row=archive.get(job)
   if(!row||row.proof||row.state!=='ready'||row.shots.reduce((n,s)=>n+s.seconds,0)<8)
    deny('请选本会话中已生成、时长至少 8 秒的动态原片。')
   if(/:\/\/|[\/\\][^\s，。]*\.mp4/iu.test(author))deny('请从本会话按片号选原片，不能指定路径。')
   const clips=[...archive.values()]
   if(author.includes('片号')){
    if(selectedClip()?.job!==row.job)deny('片号与所选原片不符，请核对本会话原片。')
   }else if(!existing){
    const wan=/\bwan\b/iu.test(author)
    const choices=clips.filter(c=>!wan||c.engine==='wan')
    const titled=choices.filter(c=>author.includes(c.title)&&c.title.length>2)
    if(!author.includes(job)&&!(titled.length===1&&titled[0]===row)&&
       !(choices.length===1&&choices[0]===row&&/(?:用|选|基于|加入|混合|合成|结合).{0,36}(?:原片|素材|wan|已有视频|刚才的视频)/iu.test(author)))
     deny('请按片号选定本会话的动态原片。')
   }
   if(/(?:别|不要|不再|不用|取消)(?:再|继续)?(?:使用|用|混合|合成|选用|复用)/u.test(author)||!await intact(row))
    deny('未授权使用或原片已变化，请重新选择原片。')
   return row
  }
  if(a.action==='plan'){
   exact(a,a.engine==='hybrid'?'action engine title shots sourceJob':'action engine title shots')
   if(!author||!engines.includes(a.engine)||!Array.isArray(a.shots)||!a.shots.length||a.shots.length>(a.engine==='wan'?3:6))deny('请核对引擎和分镜数量。')
   const title=plain(a.title,64),shots=a.shots.map(s=>clean(s,a.engine))
   if(a.engine==='hybrid')await selectedSource(a.sourceJob)
   for(const old of list.values())if(!old.proof&&old.sourceJob===a.sourceJob&&old.title===title&&old.engine===a.engine&&JSON.stringify(old.shots)===JSON.stringify(shots))return summary(old)
   if(list.size>=48)deny('本次会话的分镜数量已到上限。')
   const v={id:randomUUID(),engine:a.engine,sourceJob:a.sourceJob,version:1,state:'planned',title,shots}
   write(v)
   list.set(v.id,v)
   return summary(v)
  }
  exact(a,a.action==='trim'?'action id version inFrame outFrame':a.action==='proof'?'action id version position':a.action==='revise'?'action id version position shot':'action id version')
  const currentPlan=list.get(a.id)
  const archived=currentPlan?.version!==a.version&&['show','status','trim'].includes(a.action)
  const v=archived?[...archive.values()].find(c=>c.id===a.id&&c.version===a.version):currentPlan
  const unchanged=()=>archived?archive.get(v.job)===v:list.get(v.id)===v
  if(!v||v.version!==a.version)deny('分镜已变化或不在当前会话中，请使用最新回执。')
  if(v.state==='ready'&&!await intact(v)){
   if(a.action==='status')return {...summary(v),file:undefined,state:'unavailable',delivery:undefined,error:'成片缺失或已变更，请检查项目文件。'}
   if(!['revise','proof'].includes(a.action))deny('成片缺失或已变更。原分镜仍可修改。')
  }
  if(!unchanged())deny('分镜已有新版本，请重新读取。')
  if(a.action==='status'){remember(v);return summary(v)}
  if(!author||!Number.isSafeInteger(last.seq)||!Number.isFinite(last.time)||Date.now()-last.time>600000||last.time>Date.now()+5000)deny('请依据当前作者的最新消息操作。')
  // The author's selection binds both planning and execution, including replays.
  if(a.action==='trim'||a.action==='render'&&v.engine!=='hybrid'&&(author.includes('片号')||v.excerpt)){
   if(/(?:先不|不要|别|暂停|取消|停止|仅讨论|只讨论|怎么|如何|[?？])/u.test(author))
    deny('已停止截取。')
   const intervals=[...author.matchAll(/第\s*(\d+)\s*帧\s*(?:到|至|[-—])\s*第?\s*(\d+)\s*帧/gu)]
   const range=a.action==='trim'?a:v.excerpt?v.ranges?.[0]:undefined
   if(author.includes('片号')){
    if(intervals.length!==1||!range)deny('无法核对片号和帧范围，请重新选段。')
    const match=selectedClip()
    if(!match||(a.action==='trim'?match.job!==v.job:match.job!==range.job||match.hash!==v.shots[0].hash))
     deny('请重新打开目标视频并选段。')
   }
   if(intervals.length&&(intervals.length!==1||!range||Number(intervals[0][1])!==range.inFrame||Number(intervals[0][2])!==range.outFrame))
    deny('帧范围与选段不符，请按原区间重试。')
  }
  if(a.action==='trim'){
   const {inFrame,outFrame}=a,frames=outFrame-inFrame
   const total=v.shots.reduce((n,s)=>n+Math.round(s.seconds*24),0)
   if(v.state!=='ready'||v.proof||!Number.isInteger(inFrame)||inFrame<0||!Number.isInteger(outFrame)||
      outFrame>total||frames<12||frames>576)deny('请从成片中选择半秒到 24 秒的片段。')
   for(const old of list.values()){
    const r=old.excerpt&&old.ranges?.[0]
    if(r&&r.job===v.job&&r.inFrame===inFrame&&r.outFrame===outFrame)return summary(old)
   }
   if(list.size>=48)deny('本次会话的分镜数量已到上限。')
   const row={id:randomUUID(),engine:'cut',excerpt:true,state:'planned',version:1,
    title:[...v.title].slice(0,13).join('')+' · 片段',
    shots:[{file:v.file,hash:v.hash,first:inFrame,seconds:frames/24,frames,prompt:'片段'}],
    ranges:[{job:v.job,position:1,inFrame,outFrame}]}
   write(row)
   list.set(row.id,row)
   return summary(row)
  }
  if(a.action==='show'){
   // A separate "do not regenerate" clause limits writes, not a requested preview.
   const display=author.split(/[，,。；;、！!\n]/u).map(s=>s.trim())
    .filter(s=>!/^(?:也|请)?(?:不要|不用|不需(?:要)?|不|先不|别)(?:再|重新|重复|再次)?(?:生成|渲染|制作|另存|修改|发布|上传|导出|重做|新建|建稿|暂存|入稿|写入|保存)(?:视频稿|新稿|草稿|作品|视频|原稿|原片|片段|短片)?$/u.test(s))
    .join('，')
   if(v.state!=='ready'||(!lookup.test(display)&&!/打开|预览|查看|播放|显示|给我看|只看|仅看/u.test(display))||
      /不要|不用|不需|取消|别|先不|暂不|停止|暂停|不(?:再|要)?(?:打开|预览|查看|播放|显示|看)/u.test(display))
    deny('请在视频生成后提出预览请求。')
   if(author.includes('片号')&&selectedClip()?.job!==v.job)deny('预览片号与作者选择不一致。')
   const ticket=await bind(sid,signal)
   if(!unchanged())deny('分镜已变化。')
   if(history.id!==sid||mediaInput(history.snapshotEvents(start),start)?.seq!==last.seq)deny('当前会话或预览请求已变化。')
   v.delivery=await present(v,sid,ticket,signal)
   return summary(v)
  }
  if(a.action==='proof'){
   if(v.proof||v.engine!=='wan'||!Number.isInteger(a.position)||a.position<1||a.position>v.shots.length)deny('请选择原文生视频分镜中的一个镜头。')
   const proof={id:v.id,version:v.version,position:a.position}
   for(const old of list.values()){
    if(old.proof?.id===v.id&&old.proof.version===v.version&&old.proof.position===a.position)return summary(old)
   }
   if(list.size>=48)deny('本次会话的分镜数量已到上限。')
   const shot=v.shots[a.position-1]
   const row={id:randomUUID(),title:v.title,engine:'wan',state:'planned',version:1,proof,shots:[{...shot,seconds:Math.min(2,shot.seconds)}]}
   write(row)
   list.set(row.id,row)
   return summary(row)
  }
  if(a.action==='revise'){
   if(v.proof)deny('请修改原分镜后重新试拍。')
   if(v.engine==='cut')deny('请按原来的 assemble 或 splice 操作重新选镜。')
   if(v.state==='running'||!Number.isInteger(a.position)||a.position<1||a.position>v.shots.length)deny('请先停止本次渲染，或核对镜头编号。')
   const next=v.shots.slice()
   next[a.position-1]=clean(a.shot,v.engine)
   const changed={id:v.id,title:v.title,engine:v.engine,sourceJob:v.sourceJob,state:'planned',version:v.version+1,shots:next}
   write(changed,v)
   list.set(v.id,changed)
   return summary(changed)
  }
  if(a.action==='cancel'){
   if(busy?.v===v&&/停止|取消|停下|别做了/u.test(author))busy.controller.abort()
   else deny('当前没有匹配的停止请求。')
   return summary(v)
  }
  const resume=current.resume?.row===v&&current.resume.seq===last.seq&&pending().length===1&&pending()[0]===v&&
   /^(?:继续|继续生成|继续渲染|接着做|重试)[。！!]?$/u.test(author)
  if(lookup.test(author)||!resume&&/(?:只|仅)(?:看|查看|打开|播放|预览)|(?:不要|不用|不需(?:要)?|别|先不)(?:重新|再|重复|再次)?(?:生成|制作|渲染|重做|截取|剪辑|导出)/u.test(author))
   deny('只查看已有视频时请用 show，保留原片。')
  const finalRequest=/(?:生成|制作|做成|渲染)(?:正式版|正式视频|完整视频)/u.test(author)
  const wantsProof=!finalRequest&&/(?:试拍|打样|先试镜|(?:做|生成|先看).{0,8}样片)/u.test(author)
  if(!resume&&Boolean(v.proof)!==wantsProof)deny('试拍和正式生成要按本次请求分别进行。')
  const tryShot=v.proof&&wantsProof
  if(tryShot&&/不|别|取消|停止|仅讨论|只讨论|只要分镜|[?？]|请先向我了解主题|我的修改是[:：]$|介绍下|怎么|如何/u.test(author.replace('暂不做整条','')))deny('未收到试拍请求。')
  if(a.action!=='render'||(!tryShot&&!resume&&(author.includes('请先向我了解主题')||/不(?:要|用|想|需要)?(?:再|直接|现在|马上)?(?:做|制作|生成|渲染|剪辑|混剪|截取|导出)|别(?:截取|剪辑)|暂停|怎么|如何|先别|仅讨论|只讨论|只做分镜|只要分镜|别生成|先不|停止|取消|[?？]/u.test(author)
   ||!/(视频|动画|影片|短片|镜头|出片|渲染|正式版)/u.test(author)
   ||!/(生成|制作|渲染|做一|开拍|出片|做成|重做|重新做|开始做|剪辑|混剪|剪成|截取|导出)/u.test(author))))deny('未收到创作视频的请求。')
  if(v.state==='running'||v.state==='ready'||v.turn===last.seq)return summary(v)
  const source=v.engine==='hybrid'?await selectedSource(v.sourceJob,resume||v.version>1):undefined
  if(list.get(v.id)!==v||closed||signal.aborted)deny('分镜已变化，请重新读取。')
  const auto=!/(?:不要|不需(?:要)?|不用|不|别|先不)(?:再|自动)?(?:暂存|入稿|保存|新建|写入|建稿|转为)/u.test(author)
  const preview=!/(?:不要|不需(?:要)?|不用|不|别|先不)(?:再|自动)?(?:打开|预览|播放|显示|展示)/u.test(author)
  if(!ready(v.engine,v.ranges))deny('本地视频引擎或权重尚未就绪。分镜已保留，不会用图文轮播替代。')
  if(busy)deny('同一项目一次渲染一条，其他会话仍可编辑分镜。')
  const controller=new AbortController()
  Object.assign(v,{state:'running',job:randomUUID(),error:undefined,progress:0,reused:[],turn:last.seq})
  write(v)
  busy={v,controller,sid}
  let target,chain=Promise.resolve()
  const inform=(stage='running')=>{
   if(!target||closed)return
   const note={area:'media',action:'motionProgress',...target,stage,job:v.job,progress:v.progress,shot:shotOf(v),total:v.shots.length}
   chain=chain.then(async()=>{
    if(closed||!target)return
    if(stage==='running'&&note.progress!==v.progress)return
    await bridge(sid,note,AbortSignal.timeout(2500),()=>{target=undefined})
   })
  }
  const update=n=>{
   if(controller.signal.aborted)return
   const progress=Math.min(99,Math.max(v.progress,Math.floor(n)))
   if(progress!==v.progress){v.progress=progress;inform()}
  }
  void bind(sid,controller.signal).then(async ticket=>{
    controller.signal.throwIfAborted()
    target=ticket
    inform()
    v.file=await generate(v,dirname(resolve(home)),controller.signal,update,saved.cached(cache,sid),source)
    write({...v,state:'ready',progress:100,delivery:'project'},v)
    inform('ready')
    await chain
    if(!v.proof&&v.engine!=='cut')archive.set(v.job,v)
    v.delivery='project'
    try{
     // A status question does not revoke delivery. A later question cannot undo a refusal.
     const later=history.snapshotEvents(start).filter(e=>e.seq>v.turn)
     const superseded=later.some(e=>mediaInput([e],start)&&!followup(e))
     if(preview&&history.id===sid&&!superseded)
      v.delivery=await present(v,sid,target,controller.signal,auto)
    }catch{}
    Object.assign(v,{state:'ready',progress:100})
  }).catch(e=>{
    v.state=controller.signal.aborted?'cancelled':'failed'
    inform(v.state)
    v.error=v.state==='failed'?(e?.code==='MOTION_PRESSURE'
      ?'内存紧张，已停止渲染并保留分镜。稍后可继续，不会自动重启。'
      :'本次渲染未完成，未写入作品。请检查本地引擎和存储空间。'):undefined
    try{write(v)}catch{}
  }).finally(()=>{if(busy?.v===v)busy=undefined;if(closed)saved.close()})
  return summary(v)
 }
 ctx.tools.register(defineTool({
  name:'alca_director',parameters,timeoutMs:15000,
  description:'在本地生成有真实动作的动态视频。会话重启后只传 action=list 查本会话分镜和已生成原片，status 核实文件。作者简短说继续，先 list，只有唯一中断或失败任务时接续。interrupted 表示中断，作者要求继续生成时用原 id/version 重新 render，复用可用镜头。plan 传 engine/title/shots。code 为机械臂、控制台、信号和协作网络的概念演示代码动画。hybrid 组合代码动画与作者选定的本会话动态原片，先 list 核对片号 clipCode 或唯一指定原片，plan 必须额外传原片 sourceJob（即 clips 的 job）。这两个引擎均 1–6 镜，每镜 1–5 秒，30 秒用 6 镜各 5 秒，prompt 为 16 字内中文短标题。要求试拍或打样时先 plan 原分镜，再 proof 传原 id/version 和 position，render 返回的试拍 id/version。试拍是 192×336、最多 2 秒的动作参考，不可混剪，不保证正式版一致。要求生成正式版时 render 原分镜，不能把试拍当成片。wan 返回 sourceSizes 为各镜头的生成尺寸，超过 2 秒会降低源分辨率以减少内存占用，按需要说明。wan 从文字生成原创运动（1–3 镜），orbit3d 专用于星舰穿越星门的程序化三维动画（1–6 镜），不可冒充其他题材。动画、文生视频不调用图集轮播。右侧按片号截取成片时先 list 匹配唯一 clipCode，按该成片 id、version、inFrame、outFrame 调 trim，再用返回的新片段 id 和 version 调 render。保留原字幕和原片，帧号从 0 起算，结束帧不含在内。原镜头无字混剪用 splice，传 title 和 clips 1–6 段，每段只传 job、镜头 position（从 1 开始）、inFrame（从 0 开始）、outFrame（不含该帧）。按 24 帧每秒，每段至少 12 帧，总长不超过 24 秒，status 返回 ranges。先查原镜头时长，排好后 render。需要标题字幕时混剪本会话已生成的不同版本，用 assemble 传 title(18字内)、clips(2至6镜，含原片 job、从1开始的 position、9字内的 label)，再 render。作者明确要求制作后直接 render，不重复审批。render/status/cancel/show 只传 action/id/version，revise 额外传 position 和完整 shot。running 只代表后台生成，勿频繁轮询，ready + file 表示已编码。若 motion 中 weak 为真，报告对应镜头动作偏弱，可用 revise 单镜换动作或种子。bright 表示大面积高亮，dark 表示暗部占比高，请核对主体清晰度。变化率只做提示，不代表内容验收通过。offered 已送到右侧，project 仅保存在本地，正式成片会自动向原工作区提交独立暂存。作者问刚才生成的视频在哪里，或找不到时，直接 list 后对最近匹配的 ready 项调用 show，不重复确认，不重新生成。show 只看不建稿。改镜前的成片可用 clips 中的 id 和旧 version 调 show、status 或 trim。不会发布或替换原稿。',
  output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
  async execute(args,exec){return JSON.stringify(await act(args,exec))}
 }))
}
