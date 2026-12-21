import {smokeDisplay,showWorkspace} from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import { mkdtemp, mkdir, realpath, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const home=await realpath(await mkdtemp(join(tmpdir(),"md-story-")));
console.log("Isolated run",home);
const data=join(home,"data"), user=join(home,"profile");
await mkdir(data); await mkdir(user);
const binary=process.env.MEDIADESK_PACKAGED_BIN;
const errors=[];
const launch=async()=>{
  const app=await electron.launch({
    ...(binary?{executablePath:binary}:{}),
    args:[...(binary?[]:[resolve(".")]),"--user-data-dir="+user,"--disable-background-networking"],
    env:{...smokeDisplay(),HOME:home,PATH:binary?"":process.env.PATH,TMPDIR:home,LANG:process.platform==="linux"?"C.UTF-8":"zh_CN.UTF-8",MEDIADESK_DATA_DIR:data,MEDIADESK_E2E:"1",MEDIADESK_COMPANION_PORT:"0",CREATORHUB_VAULT_PASSPHRASE:"temporary-story-fixture"},
  });
  const p=await app.firstWindow();
  p.setDefaultTimeout(8500);
  await showWorkspace(app,p);
  p.on("pageerror",err=>errors.push(err.message));
  await p.waitForSelector("#chat-form textarea:enabled");
  assert.equal(await p.locator("#chat-form").count(),1);
  assert.equal(await p.locator(".story-entry,.shell-body,dialog.story-desk").count(),0);
  await p.screenshot({path:join(home,"home.png")});

  return [app,p];
};
const shelf=join(data,"作品");

import {createServer} from "node:http";
const start=Date.now();
const stdout=await readFile("tests/fixtures/factory/holdout/response.txt","utf8");
let calls=0;
const server=createServer(async(req,res)=>{
 let input="";for await(const chunk of req)input+=chunk;
 calls++;
 if(JSON.parse(input).stream){
   const chunk=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"story-live",object:"chat.completion.chunk",created:Math.floor(Date.now()/1000),model:"acceptance",choices:[{index:0,delta,finish_reason}]})+"\n\n";
   res.writeHead(200,{"content-type":"text/event-stream"});
   res.end(chunk({role:"assistant",content:stdout})+chunk({},"stop")+"data: [DONE]\n\n");
 }else res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({choices:[{message:{content:stdout}}]}));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let [app,p]=await launch();
try{
 assert.deepEqual(await p.locator(".liquid-glass-tab .tab-label").allTextContents(),["创作","资料","作品","任务"]);
 assert.equal(await p.locator(".studio-conversation").count(),1);
 const configured=await p.evaluate(payload=>window.creatorhub.invoke("llm:set-config",payload),{model:"acceptance",apiKey:"local-fixture",baseUrl:"http://127.0.0.1:"+server.address().port});
 assert.ok(configured.ok);
 const submit=async text=>{const field=p.locator("#chat-form textarea");await field.fill(text);await field.press("Enter")};
 await submit("只润色这段，不联网：海面  如镜！！");
 await p.locator(".story-log [role=status]").filter({hasText:"海面如镜！"}).waitFor();
 console.log(await p.locator('.story-log').innerText(),calls);assert.equal(calls,0);
 const trap=()=>p.evaluate(()=>{
   const original=HTMLImageElement.prototype.decode;
   let n=0;
   HTMLImageElement.prototype.decode=function(){
     if(this.src.startsWith("data:image/svg+xml")&&++n===3){
       document.title="TRAPPED";return new Promise(()=>{});
     }
     return original.call(this);
   }
 });
 await trap();
 await submit("为街拍初学者做一组留白取景图文，正文180字以内");
 await p.waitForFunction(()=>document.title==="TRAPPED");
 console.log("third page",calls);
 const proc=app.process();const exit=new Promise(r=>proc.once("exit",r));proc.kill("SIGKILL");await exit;
 ;[app,p]=await launch();
 await trap();
 await p.getByText("继续创作（不再调用模型）",{exact:true}).click();
 await p.locator(".story-log").filter({hasText:"逐张回读"}).waitFor();
 assert.equal(calls,1);
 const dirs=await readdir(shelf);assert.equal(dirs.length,1);
 const files=await readdir(join(shelf,dirs[0]));assert.equal(files.filter(f=>f.endsWith(".png")).length,4);
 assert.deepEqual(errors,[]);console.log("Recovered",calls,files,Date.now()-start);
} catch(e){console.log(await p.locator(".story-log").innerText().catch(()=>"-"),errors,calls);throw e}
finally{server.close();await app.close()}
