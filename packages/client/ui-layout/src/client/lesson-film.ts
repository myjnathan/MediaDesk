export function subtitles(lines:[string,string]){
  return '1\n00:00:00,000 --> 00:00:03,000\n'+lines[0]+'\n\n2\n00:00:03,000 --> 00:00:06,000\n'+lines[1]+'\n'
}

function shape(c:CanvasRenderingContext2D,points:number[][],color:string){
  c.fillStyle=color
  c.beginPath()
  for(const [x=0,y=0] of points)c.lineTo(x,y)
  c.closePath()
  c.fill()
}

function print(c:CanvasRenderingContext2D,value:string,y:number,size:number,limit:number){
  const letters=Array.from(value)
  c.font='600 '+String(size)+'px system-ui'
  c.fillStyle='#fff9e9'
  for(let i=0;i<letters.length;i+=limit)c.fillText(letters.slice(i,i+limit).join(''),82,y+Math.floor(i/limit)*size*1.32,915)
}

export function paintLesson(canvas:HTMLCanvasElement,frame:number,title:string,lines:[string,string],reverse:boolean){
  const c=canvas.getContext('2d')
  if(!c)throw Error()
  const t=frame/24,pass=t%3
  c.save()
  c.scale(canvas.width/1080,canvas.height/1920)
  const sky=c.createLinearGradient(0,0,0,1920)
  sky.addColorStop(0,'#102c3d');sky.addColorStop(.38,'#8daebb');sky.addColorStop(.54,'#ffd29b')
  sky.addColorStop(.541,'#81b4b0');sky.addColorStop(.85,'#16475a');sky.addColorStop(1,'#0c293c')
  c.fillStyle=sky;c.fillRect(0,0,1080,1920)
  c.fillStyle='#ffdf9c';c.beginPath();c.arc(753-t*10,790-t*22,127,0,Math.PI*2);c.fill()
  for(let j=0;j<3;j++){
    const ridge=[[0,1040]]
    for(let x=0;x<=1080;x+=9){
      const d=x+(j+1)*t*10
      ridge.push([x,875+j*57+Math.sin(d/113+j)*52+Math.sin(d/33)*13+Math.sin(d/7)*4])
    }
    shape(c,[...ridge,[1080,1040]],['#758f9a','#466d78','#235162'][j]??'#235162')
  }
  for(let k=0;k<110;k++){
    const offset=Math.sin(t*2+k*55)*32
    c.fillStyle=k%2?'#e3f5e832':'#ffe5ad79'
    c.fillRect((k*107%1100)+offset,1050+(k*167%450),22+k%67,3)
  }
  c.save()
  if(reverse){c.translate(1080,0);c.scale(-1,1)}
  c.strokeStyle='#fff9e988';c.lineWidth=3;c.setLineDash([10,14])
  c.beginPath();c.moveTo(360,490);c.lineTo(360,1480);c.moveTo(720,490);c.lineTo(720,1480);c.stroke()
  c.setLineDash([])
  const x=(t<3?647:153)+pass*85
  c.translate(x,1260+Math.sin(t*4)*7)
  c.rotate(.025*Math.sin(t*5))
  shape(c,[[-140,-13],[152,-26],[92,20],[-99,20]],'#102639')
  shape(c,[[-15,-208],[-14,-34],[-110,-34]],'#fff6d6')
  shape(c,[[-5,-172],[102,-38],[-5,-34]],'#fc8153')
  c.fillStyle='#183849';c.fillRect(-16,-214,7,205)
  c.fillStyle='#fff8d6';c.fillRect(-215,24,287+Math.sin(t*6)*40,4)
  c.restore()
  c.fillStyle='#ffca89';c.font='500 33px monospace';c.fillText('ALCA    /    FIELD NOTES      0'+(t<3?'1':'2'),82,134)
  print(c,title,263,73,12)
  print(c,lines[t<3?0:1],1590,50,18)
  c.fillStyle='#ffcf91';c.fillRect(82,1825,(frame+1)/144*915,7)
  c.restore()
  return frame%72===0
}
