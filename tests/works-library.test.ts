import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { saveWork, workHandlers } from "../apps/desktop/src/main/works.ts";

test("works are versioned, readable after reopening and cannot reveal arbitrary paths", async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "creator-works-"));
  t.after(() => fs.rm(dataDir, { recursive:true, force:true }));
  const shown: string[] = [];
  const deps = { dataDir, revealPath: (s:string) => shown.push(s) } as unknown as DesktopIpcDependencies;
  const first = await saveWork(dataDir, "../同名", "正文", new Map([["01.png", "first"], ["02.png", "second"]]));
  const second = await saveWork(dataDir, "../同名", "正文", new Map([["文章.html", "<p>内容</p>"]]));
  assert.notEqual(first.directory, second.directory);
  assert.deepEqual((await fs.readdir(first.directory)).sort(), ["01.png","02.png","作品.json","正文.md"]);
  const run = workHandlers(deps)["studio:works"]!;
  const id = path.basename(first.directory);
  const result = await run({ op:"list" });
  assert.ok(result.ok && Array.isArray(result.data) && result.data.length === 2);
  const image = await run({op:"read", id, page:1});
  assert.deepEqual(image, {ok:true, data:{image:"data:image/png;base64," + Buffer.from("second").toString("base64")}});
  assert.equal((await run({op:"reveal", id:"../"})).ok, false);
  assert.equal((await run({op:"reveal", id})).ok, true);
  assert.deepEqual(shown, [first.directory]);
  assert.equal((await run({op:"media", bytes: new Uint8Array([12,23]), title:"bad", video:true})).ok, false);
  await assert.rejects(saveWork(dataDir,"bad","",new Map([["../bad","oops"]])));
  assert.equal((await fs.readdir(path.join(dataDir,"作品"))).length, 2);
});

test("failed staging is discarded and a linked library cannot redirect output",async t=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),"studio-atomic-"));
  t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
  await assert.rejects(saveWork(dataDir,"bad","text",new Map([["01.png","first"],["../outside","invalid"]])));
  assert.deepEqual(await fs.readdir(dataDir),["作品"]);
  const dest=path.join(dataDir,"elsewhere");
  await fs.rename(path.join(dataDir,"作品"),dest);
  await fs.symlink(dest,path.join(dataDir,"作品"),"junction");
  await assert.rejects(saveWork(dataDir,"bad","text",new Map([["01.png","first"]])));
  assert.deepEqual(await fs.readdir(dest),[]);
});

test("handoff blocks source drift, symlinks and stale editor actions, including on restart",async t=>{
  const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),"md-handoff-"));
  t.after(()=>fs.rm(dataDir,{recursive:true,force:true}));
  let opened=0;
  const deps={dataDir,sessions:{openXhsEditor:async()=>{opened++}}} as unknown as DesktopIpcDependencies;
  const run=workHandlers(deps)["studio:works"]!;
  const pages=[1,2,3,4].map(i=>{
    const buf=Buffer.alloc(64,i);Buffer.from("89504e470d0a1a0a","hex").copy(buf);
    buf.writeUInt32BE(1080,16);buf.writeUInt32BE(1440,20);return buf;
  });
  const saved=await run({op:"story-save",title:"交付测试",text:"一\n二\n三\n四",pages});
  assert.ok(saved.ok);
  const id=saved.data,folder=path.join(dataDir,"作品",String(id));
  const handoff=path.join(folder,"小红书图文");
  const request={id,op:"prepare",format:"images"};
  await fs.symlink(dataDir,handoff,"junction");
  assert.equal((await run(request)).ok,false);
  await fs.unlink(handoff);
  const first=await run(request);
  assert.ok(first.ok);
  const open={...request,op:"open-xhs",version:"stale"};
  assert.equal((await run(open)).ok,false);
  assert.equal(opened,0);
  const again=workHandlers(deps)["studio:works"]!;
  open.version=(first.data as {version:string}).version;
  assert.ok((await again(open)).ok);assert.equal(opened,1);
  await fs.writeFile(path.join(folder,"正文.md"),"改\n二\n三\n四");
  assert.equal((await again(open)).ok,false);assert.equal(opened,1);
  assert.equal((await again(request)).ok,false);
});
