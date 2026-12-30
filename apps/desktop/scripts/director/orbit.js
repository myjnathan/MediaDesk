// Alca original miniature, animated in world coordinates. Every property is seekable.
import * as T from 'three'
const {shots,width:w,height:h}=window.film
const scene=new T.Scene(),eye=new T.PerspectiveCamera(43,w/h,.08,800)
const canvas=document.querySelector('canvas')
const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
renderer.setSize(w,h,false)
renderer.setClearColor(0x020916)
scene.fog=new T.FogExp2(0x0c1931,.005)
const vec=(...p)=>new T.Vector3(...p)
const group=(p=scene)=>{const g=new T.Group();p.add(g);return g}
const place=(o,x,y,z)=>{o.position.set(x,y,z);return o}
function mesh(parent,geo,material,x=0,y=0,z=0){
 const m=new T.Mesh(geo,material);parent.add(m);return place(m,x,y,z)
}
const matte=(color,metalness=.25,roughness=.43)=>new T.MeshStandardMaterial({color,metalness,roughness})
const glow=color=>new T.MeshBasicMaterial({color})
const ivory=matte(0xf2ead4),red=matte(0xdf3216),blue=matte(0x172536,.65),carbon=matte(0x283643,.36),glass=matte(0x09243b,.72,.12)
const ice=glow(0x64faff),white=glow(0xffffff),orange=glow(0xff7537)
const cube=new T.BoxGeometry(1,1,1)
function box(p,x,y,z,a,b,c,mat){const m=mesh(p,cube,mat,x,y,z);m.scale.set(a,b,c);return m}
function tube(p,x,y,z,front,back,len,mat){
 const m=mesh(p,new T.CylinderGeometry(front,back,len,12),mat,x,y,z)
 m.rotation.x=-Math.PI/2;return m
}
function ring(p,z,r,d,mat){return mesh(p,new T.TorusGeometry(r,d,8,80),mat,0,0,z)}
function halo(p,size,color,alpha){
 const c=document.createElement('canvas');c.width=c.height=128
 const g=c.getContext('2d'),k=g.createRadialGradient(64,64,0,64,64,64)
 k.addColorStop(0,'#fff');k.addColorStop(.14,'#ffffff9c');k.addColorStop(.52,'#ffffff22');k.addColorStop(1,'#ffffff00')
 g.fillStyle=k;g.fillRect(0,0,128,128)
 const s=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),color,transparent:true,opacity:alpha,depthWrite:false,blending:T.AdditiveBlending}))
 s.scale.setScalar(size);p.add(s);return s
}
scene.add(new T.HemisphereLight(0xbddeff,0x364873,1.35))
const light=(c,n,...xyz)=>{const l=new T.DirectionalLight(c,n);scene.add(place(l,...xyz));return l}
light(0xffdec0,3.3,5,8,-3);light(0x64cbff,2,-7,2,1);light(0xff9911,1,1,-3,1)
const ship=group(),jets=[]
tube(ship,0,0,-.92,.085,.32,1.45,ivory)
tube(ship,0,0,.14,.32,.39,.67,ivory)
tube(ship,0,0,.69,.39,.24,.44,blue)
box(ship,0,-.17,.08,.6,.2,1.66,carbon)
const hood=mesh(ship,new T.SphereGeometry(1,24,12),glass,0,.22,-.35)
hood.scale.set(.225,.23,.57)
box(ship,0,.377,-.05,.017,.019,.44,ice)
for(const side of [-1,1]){
 const wing=group(ship);wing.scale.x=side
 const shape=new T.Shape()
 shape.moveTo(.1,-1);shape.lineTo(.53,-.43);shape.lineTo(1.71,1.03);shape.lineTo(1.64,1.36);shape.lineTo(.61,.88);shape.lineTo(.12,.69);shape.closePath()
 const foil=mesh(wing,new T.ExtrudeGeometry(shape,{depth:.058,bevelThickness:.02,bevelSize:.02,bevelSegments:1}),ivory)
 foil.rotation.x=Math.PI/2
 const stripe=box(wing,1.09,.013,.44,.11,.035,1.58,red)
 stripe.rotation.y=.68
 box(wing,1.51,0,1,.13,.118,.62,red)
 box(wing,1.53,.066,1.26,.092,.02,.09,ice)
 const fin=box(wing,.72,.26,.84,.07,.57,.41,red)
 fin.rotation.z=-.39;fin.rotation.x=.54
 tube(wing,.51,.045,.29,.11,.21,1.47,ivory)
 tube(wing,.51,.045,.56,.196,.2,.33,red)
 for(let i=0;i<4;i++)tube(wing,.51,.045,.91+.07*i,.218,.217,.045,i===2?carbon:blue)
 tube(wing,.51,.045,1.17,.18,.156,.13,ice)
 tube(wing,.51,.045,1.24,.126,.12,.04,white)
 const plume=tube(wing,.51,.045,1.65,.115,.001,.92,new T.MeshBasicMaterial({color:0x4cefff,transparent:true,opacity:.8,depthWrite:false,blending:T.AdditiveBlending}))
 const lamp=place(halo(wing,.99,0x19daff,1),.51,.045,1.31)
 jets.push([plume,lamp])
 for(let i=0;i<6;i++)box(wing,.29,.13,.14+i*.072,.06,.11,.04,blue)
}
const planet=mesh(scene,new T.SphereGeometry(30,72,48),new T.ShaderMaterial({
 vertexShader:'varying vec3 v,n;void main(){v=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 v,n;
 void main(){
 vec3 N=normalize(n);float edge=1.-max(0.,dot(N,normalize(cameraPosition-(modelMatrix*vec4(v,1.)).xyz)));
 float l=smoothstep(-.18,.82,dot(N,normalize(vec3(.72,.32,.48))));
 float t=v.y*.46+.52*sin(v.x*.24+v.z*.15)+.17*sin(v.x*.8);
 float stripe=.46+.14*sin(3.*t)+.14*cos(8.*t)+.16*sin(t*29.)*.32+.13*sin(t);
 vec3 base=mix(vec3(.047,.15,.31),vec3(.26,.67,.79),stripe);
 base=mix(base,vec3(.97,.81,.63),smoothstep(.76,1.,stripe));
 vec3 col=mix(vec3(.005,.018,.064),base,l)+pow(edge,4.)*vec3(.39,.81,1.)*(.36+.64*l);
 gl_FragColor=vec4(col,1.); }`.replace('varying vec3 v,n;','varying vec3 v,n;uniform mat4 modelMatrix;')
}),-20,20,-70)
let state=19
const rand=()=>((state=1664525*state+1013904223>>>0)/4294967296)
const stars=[]
for(let i=0;i<3200;i++)stars.push((rand()-.5)*260,(rand()-.5)*330,-85-rand()*140)
const starGeo=new T.BufferGeometry()
starGeo.setAttribute('position',new T.Float32BufferAttribute(stars,3))
scene.add(new T.Points(starGeo,new T.PointsMaterial({color:0xbfdfff,size:1.4,sizeAttenuation:false,transparent:true,opacity:.84})))
const belt=group(),rockmat=matte(0x615659,.12,.98)
const rocks=[]
for(let i=0;i<86;i++){
 const geo=new T.DodecahedronGeometry(1,0),pos=geo.attributes.position
 for(let j=0;j<pos.count;j++){
  const v=vec().fromBufferAttribute(pos,j);v.multiplyScalar(.86+.2*Math.sin(4*v.x-6*v.y+3*v.z))
  pos.setXYZ(j,...v.toArray())
 }
 geo.computeVertexNormals()
 const a=rand()*6.283,r=2.85+rand()*12,k=.08+rand()**2*Math.min(r*.25,1.55)
 const m=mesh(belt,geo,rockmat,r*Math.cos(a),r*Math.sin(a),0)
 m.scale.set(k,k*(.54+rand()),k*.71)
 rocks.push([m,rand()*64,rand()*6])
}
const gate=group()
ring(gate,0,4.8,.26,carbon);ring(gate,0,4.48,.088,ice);ring(gate,.03,5.38,.053,orange);ring(gate,.25,4.88,.065,ivory)
for(let i=0;i<36;i++){
 const seg=group(gate);seg.rotation.z=i*Math.PI/18
 const big=i%3===0
 box(seg,0,4.88,.06,big?.42:.16,big?1.11:.58,big?.67:.31,big?ivory:blue)
 box(seg,0,4.59,.44,big?.27:.11,.18,.16,big?orange:ice)
 if(big)place(halo(seg,1.85,0xff8738,.82),0,4.53,.58)
}
const sun=place(halo(scene,52,0xffc368,1),13,9,-68)
place(halo(scene,12,0xfff9ef,1),13,9,-67)
const overlay=document.querySelector('#slate'),line=document.querySelector('#line'),counter=document.querySelector('#counter'),flash=document.querySelector('#flash')
const clamp=n=>Math.max(0,Math.min(1,n))
const start=shots.map((_,i)=>shots.slice(0,i).reduce((v,s)=>v+s.seconds,0))
function draw(time){
 const i=Math.max(0,start.findLastIndex(s=>s<=time)),shot=shots[i],dt=time-start[i],t=clamp(dt/shot.seconds)
 const angle=shot.seed%17/17,phase=time*2.65+angle,fly=shot.camera==='flyby',orbit=shot.camera==='orbit',port=shot.camera==='portal'
 const speed=12+angle*7
 ship.position.set(.64*Math.sin(phase),.38*Math.cos(phase*1.3)-.1,0)
 ship.rotation.set(.12*Math.sin(phase*1.5),-.17*Math.cos(phase),-.44*Math.cos(phase)+(orbit?6.283*t:0))
 for(const [jet,light]of jets){jet.scale.z=1.04+.17*Math.sin(time*38)+.25*Math.sin(phase);jet.position.z=1.23+.46*jet.scale.z;light.material.opacity=.86+.14*Math.cos(time*37)}
 for(const [m,z,k]of rocks){m.position.z=(z+time*speed)%64-54;m.rotation.set(time*.43+k,k+time*.28,k)}
 gate.position.z=port?-22+t*29:-60+34*t
 gate.rotation.z=time*.42
 gate.visible=!orbit&&!fly
 belt.visible=!port
 if(orbit)eye.position.set(5.7*Math.sin(t*3.4),2.7-3.6*t,6.9*Math.cos(t*3.4))
 else if(fly)eye.position.set(5.2-2*t,.8+2*t,-8+17*t)
 else if(port)eye.position.set(-.92+1.3*t,1.2+Math.cos(t*3)*.48,6.8+3*t)
 else eye.position.set(2.3-3.2*t,2.5-t,10.8-4.35*t)
 eye.lookAt(ship.position.x*.7,ship.position.y*.65,port?-1.2:0)
 eye.rotateZ(Math.sin(phase)*.08+(orbit?.14:0))
 overlay.textContent=shot.prompt
 counter.textContent='ALCA   /   '+String(i+1).padStart(2,'0')
 const intro=clamp(dt*3.6),exit=clamp((shot.seconds-dt)*4)
 overlay.style.opacity=String(intro*exit)
 overlay.style.transform='translateY('+((1-intro)*22)+'px)'
 line.style.transform='scaleX('+t+')'
 flash.style.opacity=String(port?Math.exp(-(((t-.93)*28)**2))*.84:0)
 renderer.render(scene,eye)
}
window.addEventListener('hf-seek',e=>draw(e.detail.time))
window.renderFrame=draw
draw(0)
