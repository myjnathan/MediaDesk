import {mkdir,writeFile,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const here=fileURLToPath(new URL('./',import.meta.url))
export async function compose(dir,shots,width=576,height=1024) {
 await mkdir(dir,{recursive:true})
 const duration=shots.reduce((n,x)=>n+x.seconds,0)
 const data=JSON.stringify({width,height,shots}).replaceAll('<','\\u003c')
 await build({entryPoints:[join(here,'orbit.js')],bundle:true,platform:'browser',format:'iife',minify:true,outfile:join(dir,'flight.js'),target:'chrome125'})
 await copyFile(join(here,'node_modules/hyperframes/dist/vendor/npm/gsap@3.14.2/dist/gsap.min.js'),join(dir,'gsap.min.js'))
 await writeFile(join(dir,'index.html'),`<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>
 *{margin:0;box-sizing:border-box}
 body,#stage{overflow:hidden;background:#040c16;width:`+width+`px;height:`+height+`px;color:white;font-family:"PingFang SC",system-ui,sans-serif}
 #stage{position:relative}
 canvas,#flash{position:absolute;inset:0;width:100%;height:100%}
 #stamp{position:absolute;left:8%;top:8%;font-size:16px;font-weight:750;letter-spacing:4px;display:flex;align-items:center;gap:14px}
 #stamp i{width:8px;height:20px;transform:skew(-26deg);background:#ff7343;box-shadow:12px 0 #a8edec;margin-right:12px}
 #foot{position:absolute;left:8%;bottom:10%;width:84%;text-shadow:0 3px 18px #010815}
 #slate{font-size:42px;font-weight:760;letter-spacing:1px;line-height:1.26;margin-bottom:20px;overflow-wrap:anywhere}
 #rail{height:3px;background:#ffffff35}
 #line{width:100%;height:100%;transform-origin:left;background:#ff7744}
 #flash{background:#c9fbff;opacity:0}
 </style></head>
 <body><div id="stage" data-composition-id="director" data-width="`+width+`" data-height="`+height+`" data-start="0" data-duration="`+duration+`">
 <canvas></canvas><div id="stamp"><i></i><div id="counter"></div></div>
 <div id="foot"><div id="slate"></div><div id="rail"><div id="line"></div></div></div><div id="flash"></div>
 </div><script>window.film=`+data+`</script><script src="./gsap.min.js"></script><script src="./flight.js"></script>
 <script>const tl=gsap.timeline({paused:true});tl.to({t:0},{t:1,duration:`+duration+`,ease:"none"});window.__timelines=window.__timelines||{};window.__timelines.director=tl;</script></body></html>`)
}
