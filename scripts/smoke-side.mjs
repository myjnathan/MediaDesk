import {smokeDisplay,showWorkspace} from "./smoke-display.mjs";
import { execFileSync } from "node:child_process";
import { _electron as electron } from "playwright-core";
import { mkdtemp, mkdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const BLOCKED_FOCUS="BLOCKED: native focus unavailable (lockscreen/headless display)";
function nonInteractiveDisplay(){
  if(process.platform==="darwin"){
    try{
      const state=execFileSync("/usr/sbin/ioreg",["-n","Root","-d1"],{encoding:"utf8",stdio:["ignore","pipe","ignore"],maxBuffer:8*1024*1024});
      return /"CGSSessionScreenIsLocked"\s*=\s*Yes|"IOConsoleLocked"\s*=\s*Yes/.test(state);
    }catch{return false}
  }
  if(process.platform==="linux"){
    if(!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY)return true;
    for(const binary of ["/usr/bin/loginctl","/bin/loginctl"]){
      try{
        const locked=execFileSync(binary,["show-session",String(process.env.XDG_SESSION_ID??""),"--property=LockedHint","--value"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]});
        return locked.trim()==="yes";
      }catch{/* try next absolute binary path */}
    }
    return false;
  }
  return false;
}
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
    env:{...smokeDisplay(),HOME:home,PATH:binary?"":process.env.PATH,TMPDIR:home,LANG:"zh_CN.UTF-8",MEDIADESK_DATA_DIR:data,MEDIADESK_E2E:"1",MEDIADESK_COMPANION_PORT:"0",CREATORHUB_VAULT_PASSPHRASE:"temporary-story-fixture"},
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
let [app,p]=await launch();
try{
assert.deepEqual(await p.locator(".liquid-glass-tab .tab-label").allTextContents(),["创作","资料","作品","任务"]);
assert.equal(await p.locator(".studio-conversation").count(),1);
assert.equal(await p.getByRole("button",{name:"网页",exact:true}).count(),1);
const click=name=>p.getByRole("button",{name,exact:true}).click();
await p.locator(".story-examples button").first().click();
await p.waitForSelector(".story-board img");
const title=await p.locator(".story-layout main header strong").innerText();
await click("制作与交付");
await p.getByRole("button",{name:"存小红书草稿"}).waitFor();
assert((await p.locator(".edition").innerText()).includes(title));
await click("文案");
await click("查看第2页");
await p.fill("#chat-form textarea","保留这段输入");
await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(960,640));
await click("网页");
assert(await p.locator(".story-board img").evaluate(img=>{
  const a=img.getBoundingClientRect(), b=document.querySelector(".web-pane").getBoundingClientRect();
  return a.width>140&&a.right<=b.left;
}),"web reference must not cover the current artwork");
await p.getByLabel("网页地址").fill("file:///etc/hosts");
await click("打开");
await p.getByText(/请打开 HTTPS/).waitFor();
await click("作品网页");
await click("读取本页");
const excerpt=p.getByLabel("网页摘录");
await excerpt.waitFor();
assert((await excerpt.inputValue()).includes(title));
const bounds=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children[0].getBounds());
assert(bounds.width>200&&bounds.height>100&&bounds.y>=50);
await click("引用到创作");
await p.getByText(/请先在摘录中选中/).waitFor();
await excerpt.evaluate(el=>el.setSelectionRange(0,Math.min(12,el.value.length)));
await click("引用到创作");
await p.getByText(/本次发送到模型/).click();
assert.equal(await p.inputValue("#chat-form textarea"),"保留这段输入");
assert.equal(await p.locator(".story-board img").getAttribute("alt"),"图文第2页");
await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1280,840));
assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.length),0);
const focusWindow=()=>app.evaluate(({app:electronApp,BrowserWindow})=>{
  electronApp.focus?.({steal:true});
  const w=BrowserWindow.getAllWindows()[0];
  w.show();w.focus();w.webContents.focus();
});
await focusWindow();
const focused=async()=>{
  await focusWindow();
  await app.evaluate(({BrowserWindow})=>{
    const w=BrowserWindow.getAllWindows()[0];
    if(w.isVisible()&&w.isFocused())return;
    return new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>reject(Error("native focus did not settle")),8500);
      const check=()=>{if(w.isVisible()&&w.isFocused()){clearTimeout(deadline);w.removeListener("focus",check);resolve()}};
      w.on("focus",check);
      check();
    });
  });
  await p.waitForFunction(async()=>{
    const state=await window.creatorhub.invoke("studio:works",{op:"focus-token"});
    return state.ok&&Number.isInteger(state.data)&&document.hasFocus()&&!document.hidden;
  });
};
// Arm before the user action. Polling from the test process can miss the last 450 ms.
async function hideDuringCheck(stage){
  await app.evaluate(async({BrowserWindow},stage)=>{
    const w=BrowserWindow.getAllWindows()[0],wc=w.webContents;
    const tag="interrupt-check-"+stage;
    const listener=(event)=>{
      if(event.message!==tag)return;
      wc.removeListener("console-message",listener);
      w.hide();
    };
    wc.on("console-message",listener);
    await wc.executeJavaScript(`(()=>{
      const observer=new MutationObserver(()=>{
        const running=Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="停止检查");
        if(!running||(${stage}===4&&!document.querySelector('[aria-label="查看第4页"][aria-pressed=true]')))return;
        observer.disconnect();
        console.info("${tag}");
      });
      observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["aria-pressed"]});
    })()`);
  },stage);
  await click("逐页检查");
  await app.evaluate(({BrowserWindow})=>{
    const w=BrowserWindow.getAllWindows()[0];
    if(!w.isVisible())return;
    return new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>reject(Error("native hide did not occur during check")),8500);
      w.once("hide",()=>{clearTimeout(deadline);resolve()});
    });
  });
  await p.getByText(/窗口失焦/).waitFor();
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false);
  assert.equal(await p.getByRole("button",{name:"停止检查"}).count(),0);
  if(stage===4)assert.equal(await p.locator('[aria-label="查看第4页"][aria-pressed=true]').count(),1);
}
async function runFocusChecks(){
  await focusWindow();
  await focused();
  assert.equal(await p.getByRole("button",{name:"逐页检查"}).count(),1);
  await click("逐页检查");
  await click("停止检查");
  await p.getByText(/已停止检查/).waitFor();
  await hideDuringCheck(1);
  await focusWindow();
  await focused();
  await hideDuringCheck(4);
  await focusWindow();
  await focused();
  await click("逐页检查");
  await p.getByText(/已核对 4 张图/).waitFor();
}
if(!nonInteractiveDisplay()){
  try{
    await runFocusChecks();
  }catch(error){
    const message=error instanceof Error?error.message:String(error);
    if(!nonInteractiveDisplay()||!(/native focus did not settle|native hide did not occur|Timeout \d+ms exceeded/.test(message)))throw error;
    console.log(BLOCKED_FOCUS);
  }
}else{
  console.log(BLOCKED_FOCUS);
}
await app.close();
[app,p]=await launch();
await p.waitForSelector(".story-board img");
await p.context().setOffline(true);
await click("网页");
await click("作品网页");
await click("读取本页");
const reopened=p.getByLabel("网页摘录");
assert((await reopened.inputValue()).includes(title));
const layout=await app.evaluate(async({BrowserWindow})=>{
  const view=BrowserWindow.getAllWindows()[0].contentView.children[0];
  return view.webContents.executeJavaScript('Array.from(document.querySelectorAll(".path-step")).map(el=>el.textContent)');
});
assert.equal(layout.length,4);
assert(layout[0].includes(title));
assert.deepEqual(errors,[]);
console.log("Verified local page, restricted navigation, excerpt, citation and disposal");
}catch(e){console.log(await p.locator(".story-log").innerText(),(await p.locator(".web-pane").innerText({timeout:300}).catch(()=>"-")),errors);throw e}
finally{await app.close()}
