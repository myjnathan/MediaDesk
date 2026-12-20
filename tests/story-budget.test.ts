import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {storyTools} from "../apps/desktop/src/main/story-tools.ts";
import type {DesktopIpcDependencies} from "../apps/desktop/src/main/ipc-types.ts";
import {BriefingUpstreamError} from "../apps/desktop/src/core/briefing-engine.ts";

test("offline request, failed search and exhausted quota cannot trigger hidden retries",async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),"story-budget-"));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  let models=0,searches=0;
  t.mock.method(globalThis,"fetch",async()=>{searches++;throw Error("offline")});
  const run=storyTools({dataDir,
    storage:{readJson:async()=>({disabled:[],custom:[],searchMode:"auto",searchProvider:"brave",memoryEnabled:false})},
    vault:{getSecret:(k:string)=>k==="llm:config"?JSON.stringify({model:"test"}):"fixture"},
    llmClient:{complete:async()=>{models++;throw new BriefingUpstreamError("http",429,{})}}
  } as unknown as DesktopIpcDependencies);
  const create=(goal:string)=>run({op:"story-create",goal,checkpoint:true});
  await create("只润色这段，不联网：海面如镜。");
  assert.deepEqual([searches,models],[0,0]);
  assert.equal((await create("为初中生做一篇关于本月天象的小红书，四张图，正文180字以内")).ok,false);
  assert.deepEqual([searches,models],[1,0]);
  const result=await create("给新手做一组留白取景图文");
  assert.match(JSON.stringify(result),/额度/);
  assert.deepEqual([searches,models],[1,1]);
});

test("offline editing handles punctuation locally and never fabricates missing copy",async()=>{
  const {localReply}=await import("../apps/desktop/src/shared/story-intent.ts");
  assert.match(localReply("只润色这段，不联网：星光  很亮！！"),/星光很亮！/);
  assert.match(localReply("只润色这段，不联网"),/原文/);
  assert.ok(localReply("禁止联网，帮我做一篇小红书"));
  assert.equal(localReply("为初中生做本月天象图文"),"");
});

test("time-bound brief preserves actual query, dates and per-page excerpts",async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),"story-dated-"));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const {readFile}=await import("node:fs/promises");
  const pages=JSON.parse(await readFile(new URL("./fixtures/factory/thirds/response.txt",import.meta.url),"utf8"));
  const now=new Date();
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
  const quote="本月天象观测资料仅供测试";
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    assert.ok(decodeURIComponent(String(url)).includes("本月天象"));
    return Response.json({web:{results:[{title:"夹具",url:"https://example.org/sky",description:quote,date}]}});
  });
  const run=storyTools({dataDir,
    storage:{readJson:async()=>({disabled:[],custom:[],searchMode:"auto",searchProvider:"brave",memoryEnabled:false})},
    vault:{getSecret:(k:string)=>k==="llm:config"?JSON.stringify({model:"test"}):"fixture"},
    llmClient:{complete:async()=>JSON.stringify(pages.map((p:object)=>({...p,source:1,quote})))}
  } as unknown as DesktopIpcDependencies);
  const result=await run({op:"story-create",goal:"为初中生做一篇关于本月天象的小红书，四张图，正文180字以内"});
  assert.ok(result.ok,JSON.stringify(result));
  const note=(result.data as {notice:string}).notice;
  for(const evidence of ["查询 · 本月天象",date,"第2页","第3页","第4页",quote,"https://example.org/sky"])assert.ok(note.includes(evidence));
});
