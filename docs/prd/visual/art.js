// Original procedural landscape, drawn at export resolution.
const headings=[['山水之间','留白的艺术'],['先找主角','再做减法'],['让雾气','分开远近'],['给小舟','留一个去处'],['收起镜头','再看一眼']]
const english=[['The art of','quiet space'],['Start with','one subject'],['Find depth','in the mist'],['Leave room','to drift'],['Look once','more']]
const artCache=new Map()
function art(i,en=false,slot=i){
 const key=[i,slot,en,...(en?english:headings)[i]].join('|')
 if(artCache.has(key))return artCache.get(key)
 const el=document.createElement('canvas');el.width=900;el.height=1200
 const c=el.getContext('2d')
 let seed=8372+i*57
 const r=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 function grad(y,z,...colors){let g=c.createLinearGradient(0,y,0,z);colors.forEach((v,j)=>g.addColorStop(j/(colors.length-1),v));return g}
 function box(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
 function circle(x,y,d,color){c.fillStyle=color;c.beginPath();c.arc(x,y,d,0,Math.PI*2);c.fill()}
 function stroke(points,color,width=1){c.strokeStyle=color;c.lineWidth=width;c.beginPath();for(let p of points)c.lineTo(...p);c.stroke()}
 function poly(points,color){c.fillStyle=color;c.beginPath();for(let p of points)c.lineTo(...p);c.closePath();c.fill()}
 function write(s,x,y,font,space=0,color='#152f43',align='left'){
 c.font=font;c.letterSpacing=space+'px';c.textAlign=align;c.fillStyle=color;c.fillText(s,x,y,740)}
 const ink='#142f43',horizon=[906,940,1000,790,880][i]
 box(0,0,900,1200,grad(0,horizon,'#f6f2e9','#ecebe3','#e2e8e5','#dae4e6'))
 circle([679,679,705,228,580][i],[374,472,300,503,419][i],[86,56,73,80,61][i],'#cd7654')
 function ridge(arr,color,blur,rough,trees){
 let y=0,jitter=0
 let pts=[]
 for(let x=0;x<=900;x++){
 let p=x/900*(arr.length-1),n=p|0
 jitter=jitter*.975+(r()-.5)*rough
 y=arr[n]+((arr[n+1]??arr[n])-arr[n])*(p-n)+jitter+rough*2*Math.sin(x/19+i)+rough*Math.sin(x/7)
 pts.push([x,y])
 }
 poly([...pts,[900,horizon],[0,horizon]],grad(Math.min(...arr),horizon,color,blur))
 for(let x=0;x<900;x++){
 let y=pts[x][1],b=r()
 if(y>horizon-4)continue
 if(trees&&b<.29){
 let size=trees*(.18+Math.pow(r(),4))
 if(y-size>horizon)continue
 stroke([[x,y+1],[x,y-size]],color,.85)
 for(let t=0;t<13;t++){
 let a=y-size+t*size/14,xx=r()*size*(t/14)*.28
 stroke([[x-xx,a+xx*.45],[x,a-1],[x+xx*.9,a+xx*.35]],color,1.3)
 }}
 if(r()<.55)stroke([[x,y],[x-r()*18,y+r()*(horizon-y)]],'#ffffff0b',r()*3)
 }}
 c.save();c.beginPath();c.rect(0,0,900,horizon);c.clip()
 let o=horizon-906
 function m(a,x,y,b,t=0){ridge(a.map((v,j)=>v+o+([0,1,-1,1,-1][i])*90*Math.sin(i*3+j/2)),x,y,b,t)}
 m([560,590,585,649,604,582,548,495,528,460,500],'#9bb0b8','#d9e3e3',3.3)
 m([451,530,572,655,628,661,621,575,610,558,547],'#7895a6','#f7f4ed',3)
 m([622,679,709,735,680,715,648,641,593,592,510],'#50758a','#d9e3e8',2.3,8)
 m([565,645,673,681,737,783,780,728,744,784,673],'#436b80','#c8d7dc',2,10)
 m([790,795,839,832,817,799,783,739,722,639,613],'#27516b','#a9c0c8',1.7,17)
 m([638,701,727,796,816,833,841,882,899,940,980],'#22465c','#628294',1.5,25)
 m([1000,975,960,960,929,926,911,845,839,778,715],'#19384a','#37566a',1.4,36)
 m([770,805,852,873,892,922,940,951,970,983,984],'#112f41','#16384c',1.2,46)
 c.restore()
 box(0,horizon,900,1200-horizon,grad(horizon,1200,'#bdcfd2','#dce6e4','#90abb8'))
 for(let y=0;y<1200-horizon;y++){
 c.globalAlpha=.47*(1-y/390)
 c.drawImage(el,0,horizon-1-y*.8-r()*13,900,1,-r()*30,y+horizon,935,1)
 }
 c.globalAlpha=1
 for(let j=0;j<1700;j++)box(r()*900,horizon+r()*(1200-horizon),r()*58,r()*2.2,r()<.7?'#fdfbf454':'#143f511e')
 for(let j=0;j<5;j++){
 let x=503+j*40+r()*18,y=475+r()*54+(i===3? -64:0),w=7+r()*12
 c.beginPath();c.moveTo(x-w,y-w*.23);c.quadraticCurveTo(x-w*.3,y-w*.22,x,y+w*.25);c.quadraticCurveTo(x+w*.4,y-w*.44,x+w,y-w*.53);c.strokeStyle=ink;c.lineWidth=1.8;c.stroke()}
 c.save();c.translate([568,295,452,244,641][i],horizon+80);c.scale(i===3?1.5:1,i===3?1.5:1)
 poly([[-62,-7],[-19,-3],[57,-7],[42,3],[-41,3]],ink)
 circle(20,-26,4.5,ink);poly([[16,-22],[23,-22],[28,-5],[12,-5]],ink)
 stroke([[21,-19],[3,-12],[-46,9]],ink,2.5)
 poly([[11,-28],[21,-35],[29,-28]],ink)
 for(let j=0;j<19;j++)box(r()*81-49,r()*16+5,r()*29,1,'#12344799')
 c.restore()
 write('FIELD NOTES     /     0'+(slot+1),66,81,'600 19px Arial',3)
 write('LANDSCAPE',835,81,'500 18px Arial',4,ink,'right')
 stroke([[67,112],[834,112]],'#18344866',1)
 let t=(en?english:headings)[i]
 t.forEach((v,j)=>write(v,59,238+113*j,en?'italic 106px Georgia':'600 98px "Songti SC","STSong","Noto Serif CJK SC",serif',en?-3:3))
 write(en?'A field guide to negative space':['山水摄影构图笔记','删掉不必要的细节','用空气拉开层次','为运动预留空间','检查画面的四个角'][i],69,427,en?'24px Georgia':'400 25px "PingFang SC",sans-serif',en?1:7)
 let data=c.getImageData(0,0,900,1200)
 for(let n=0;n<data.data.length;n+=4){let v=(r()+r()-1)*20;for(let d=0;d<3;d++)data.data[n+d]+=v}
 c.putImageData(data,0,0)
 let url=el.toDataURL('image/jpeg',.92);artCache.set(key,url);return url
}
