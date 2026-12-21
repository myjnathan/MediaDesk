import {smokeDisplay,showWorkspace} from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import { mkdtemp, mkdir, realpath, readdir, readFile, writeFile } from "node:fs/promises";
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
let [app,p]=await launch();
try{
  assert.deepEqual(await p.locator("#workspace-tabs .liquid-glass-tab .tab-label").allTextContents(),["创作","资料","作品","任务"]);
  const prompt=p.locator("#chat-form textarea");
  await prompt.fill("跨标签保留的草稿");
  await p.click("#tab-sources");await p.waitForSelector("#panel-sources");
  assert.equal(await prompt.isVisible(),true);
  assert.equal(await prompt.inputValue(),"跨标签保留的草稿");
  await p.click("#tab-today");await p.waitForSelector("#panel-today");
  assert.equal(await prompt.inputValue(),"跨标签保留的草稿");
  await p.click("#tab-schedule");await p.waitForSelector("#panel-schedule");
  assert.equal(await prompt.inputValue(),"跨标签保留的草稿");
  await p.click("#tab-workshop");
  assert.equal(await prompt.inputValue(),"跨标签保留的草稿");
  await prompt.fill("");
  await p.screenshot({path:join(home,"start.png")});
  const action=async label=>p.locator(".story-desk button").filter({hasText:label}).first().click();
  const wait=async label=>p.locator(".story-log [role=status]").filter({hasText:label}).waitFor({timeout:30000});
  await action("三分构图");await wait("逐张回读");
  await prompt.fill("你好");await prompt.press("Enter");await wait("你好，我是 Muse");
  await prompt.fill("怎么发布小红书？");await prompt.press("Enter");await wait("手动上传");
  await p.waitForSelector('[alt="图文第1页"]');
  const names=await readdir(shelf);
  assert.equal(names.length,1);
  const dir=join(shelf,names[0]);
  const files=(await readdir(dir)).filter(n=>n.endsWith(".png")).sort();
  assert.equal(files.length,4);
  for (const f of files){
    const bytes=await readFile(join(dir,f));
    assert.equal(bytes.readUInt32BE(16),1080);assert.equal(bytes.readUInt32BE(20),1440);
  }
  await action("保存作品");await wait("未创建副本");
  await p.keyboard.press("Meta+s");await wait("未创建副本");
  assert.equal((await readdir(shelf)).length,1);
  const invoke=(op,format)=>p.evaluate(({id,op,format})=>window.creatorhub.invoke("studio:works",{op,id,format}),{id:names[0],op,format});
  const handoff=await invoke("prepare","images");
  assert.ok(handoff.ok&&!handoff.data.reused,JSON.stringify(handoff));
  const target=join(dir,"小红书图文");
  for(const name of files)assert.deepEqual(await readFile(join(target,name)),await readFile(join(dir,name)));
  assert.ok((await invoke("prepare","images")).data.reused);
  if((await invoke("video-ready")).data){
    const mp4=await invoke("prepare","video");
    assert.ok(mp4.ok,JSON.stringify(mp4));
    const output=join(dir,"小红书视频");
    assert.match(await readFile(join(output,"字幕.srt"),"utf8"),/00:00:09,000 --> 00:00:12,000/);
    assert.equal((await readFile(join(output,"视频.mp4"))).toString("ascii",4,8),"ftyp");
    assert.ok((await invoke("prepare","video")).data.reused);
    await p.click("#tab-today");await p.locator(".work-row").first().click();
    await p.getByText("播放短片",{exact:true}).last().click();
    await p.waitForFunction(()=>document.querySelector(".saved-page")?.videoWidth===1080);
    await p.click("#tab-workshop");
    console.log("Verified MP4 playback, SRT and delivery reuse");
  }
  await writeFile(join(target,"发布文案.txt"),"外部修改");
  assert.equal((await invoke("prepare","images")).ok,false);
  assert.equal(await readFile(join(target,"发布文案.txt"),"utf8"),"外部修改");
  await action("改稿");
  await p.fill('[aria-label="页标题"]',"字");
  await action("保存修改");await wait("标题至少");
  assert.ok(await p.locator('[aria-label="下一页"]').isDisabled());
  await action("取消");
  await action("改稿");
  assert.notEqual(await p.inputValue('[aria-label="页标题"]'),"字");
  await p.fill('[aria-label="页标题"]',"画面里的三分线");
  await action("保存");await wait("逐张回读");
  await action("转视频");await p.waitForSelector(".story-board video",{timeout:30000});
  const video=await p.locator(".story-board video").evaluate(async el=>{await el.play();await new Promise(r=>setTimeout(r,900));return [el.videoWidth,el.videoHeight,el.currentTime]});
  assert.ok(video[0]>0&&video[2]>0);
  console.log("PNG, edit and video playback",video);
  await p.waitForSelector('[aria-label="查看第4页"][aria-pressed=true]',{timeout:16000});
  await p.screenshot({path:join(home,"toolbar.png")});
  await action("图文");await p.waitForSelector('[alt="图文第4页"]');
  await action("保存作品");await wait("未创建副本");
  await app.close();[app,p]=await launch();
  await p.locator(".md-switch button").last().click();
  await p.waitForFunction(()=>document.querySelector(".story-board video")?.videoWidth>0);
  await action("雨天摄影");await wait("还缺 3");
  async function addPhotos(names){
    const [chooser]=await Promise.all([p.waitForEvent("filechooser"),action("补照片")]);
    await chooser.setFiles(await Promise.all(names.map(async name=>({
      name,mimeType:"image/png",buffer:await readFile(join(dir,name)),
    }))));
    console.log("Selected saved PNG files",names.length);
  }
  await addPhotos(files.slice(0,1));
  await wait("还缺 2");
  assert.equal((await readdir(shelf)).length,3);
  await app.close();
  [app,p]=await launch();
  await wait("还缺 2");
  await p.locator(".story-strip button").nth(2).click();
  await addPhotos(files.slice(1,3));
  await wait("逐张回读");
  assert.equal((await readdir(shelf)).length,4);
  await p.screenshot({path:join(home,"recovered.png")});
  await p.click("#tab-today");
  await p.locator(".work-row").filter({hasText:"雨天手机摄影"}).first().click();
  await p.waitForSelector(".saved-page");
  assert.equal(await p.locator("#tab-accounts").count(),0);
  assert.equal(await p.locator("#tab-today").getAttribute("aria-selected"),"true");
  await p.click('button[aria-label="设置"]');
  await p.getByText("平台账号",{exact:true}).first().waitFor();
  await p.getByText("API 与密钥",{exact:true}).first().click();
  await p.waitForSelector(".accounts-ai-grid");
  await p.screenshot({path:join(home,"settings.png")});
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog.md-settings",{state:"hidden"});
  assert.equal(await p.locator("#tab-today").getAttribute("aria-selected"),"true");
  await p.waitForSelector(".saved-page");
  await p.click("#tab-schedule");
  await p.waitForSelector("#panel-schedule");
  await p.click("#tab-workshop");
  await p.click('[aria-label="扩展"]');
  await p.waitForSelector("#extension-tabs");
  await p.waitForSelector(".md-connect");
  await p.getByText("FFmpeg",{exact:true}).waitFor();
  await p.screenshot({path:join(home,"connections.png")});
  const local=p.locator('input[aria-label="选择本地文稿"]');
  await local.setInputFiles({name:"empty.txt",mimeType:"text/plain",buffer:Buffer.from("")});
  await p.waitForSelector(".md-connect [role=alert]");
  await local.setInputFiles({name:"test.md",mimeType:"text/markdown",buffer:Buffer.from("本地素材")});
  await p.getByText("test.md · 本次发送到模型",{exact:false}).click();
  await p.click('[aria-label="扩展"]');
  await p.fill('[aria-label="搜索应用"]',"Notion");
  assert.equal(await p.locator(".md-catalog button").count(),1);
  await p.locator(".md-catalog button").first().click();
  await p.waitForSelector("#mcp-preset-field-url");
  await p.click("#btn-ext-tab-skills");
  await p.waitForSelector("#ext-panel-skills");
  const list=await p.evaluate(()=>window.creatorhub.invoke("studio:works",{op:"list"}));
  assert.ok(list.ok&&list.data.some(row=>row.video));
  assert.ok(list.data.some(row=>row.title==="雨天手机摄影"&&row.count===4));
  assert.deepEqual(errors,[]);
  await writeFile(join(home,"verified.json"),JSON.stringify({files,video,works:list.data.length,errors}));
  console.log("Restart recovery, imported fixtures, library readback passed");
}finally{
  if(!p.isClosed()){
    console.log((await p.locator(".story-log").textContent({timeout:800}).catch(()=>""))?.slice(-180),errors);
    await p.screenshot({path:join(home,"end.png")}).catch(()=>undefined);
  }
  await app.close();
}
