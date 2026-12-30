// Ignore the upper and lower captions. This is a warning heuristic, not a semantic motion classifier.
export function inspectMotion(bytes,shots){
 const area=64*72
 if(bytes.length!==shots.reduce((n,s)=>n+Math.round(s.seconds*24)*area,0))throw Error('decoded size')
 let pos=0
 return shots.map(({seconds},index)=>{
  const frames=Math.round(seconds*24)
  // Report sustained near-white areas separately from motion. Snow can be intentional.
  let highlights=0,shadows=0
  for(let f=pos;f<pos+frames;f++){
   let white=0,black=0
   for(let i=f*area;i<(f+1)*area;i++){if(bytes[i]>=247)white++;else if(bytes[i]<=9)black++}
   if(black>area*.60)shadows++
   if(white>area*.55)highlights++
  }
  const changes=[]
  for(let i=0;i<frames-6;i++){
   let best=1
   const start=(pos+i)*area
   // Compare the same central columns at each offset. A brightness ramp or
   // simple horizontal pan should not be sufficient evidence of subject motion.
   const n=52*72
   for(const dx of [0,-1,1,-2,2,-3,3,-4,4,-5,5,-6,6]){
    const delta=area*6+dx
    let sum=0,count=0
    for(let y=start;y<start+area;y+=64)for(let j=y+6;j<y+58;j++)sum+=bytes[j]-bytes[j+delta]
    const drift=sum/n
    for(let y=start;y<start+area;y+=64)for(let j=y+6;j<y+58;j++){
     if(Math.abs(bytes[j]-bytes[j+delta]-drift)>16)count++
    }
    best=Math.min(best,count/n)
    if(best===0)break
   }
   changes.push(best)
  }
  changes.sort((a,b)=>a-b)
  const median=changes[Math.floor(changes.length/2)]
  pos+=frames
  return {position:index+1,changeRatio:Math.round(median*10000)/10000,weak:median<.025,bright:highlights>=seconds*12,dark:shadows>=seconds*18}
 })
}
