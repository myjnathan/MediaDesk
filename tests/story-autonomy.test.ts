import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {wantsStory,wantsReel} from "../apps/desktop/src/shared/story-intent.ts";
import {recentEnough,groundedPages} from "../apps/desktop/src/main/story-evidence.ts";
import {storyTools} from "../apps/desktop/src/main/story-tools.ts";
import type {DesktopIpcDependencies} from "../apps/desktop/src/main/ipc-types.ts";

test("ordinary chat creates assets without routing ordinary questions and edits",()=>{
  for(const text of ["帮我写一篇小红书，讲解月食","查一下月食，做成图文","给我做一组图解并转视频"])assert.ok(wantsStory(text));
  for(const text of ["如何做一篇小红书？","帮我改写小红书","帮我写一篇公众号文章","不要生成图文","帮我写一个视频脚本"])assert.ok(!wantsStory(text));
  assert.ok(wantsReel("做成图文并转视频"));assert.ok(!wantsReel("不要转视频"));
});

test("freshness rejects future, invalid, undated and previous week evidence",()=>{
  const now=new Date(2026,11,19,10);
  for(const date of [undefined,"2026-12-20","2026-12-13","2026-11-31"])assert.equal(recentEnough("本周",date,now),false);
  assert.ok(recentEnough("本周","2026-12-14",now));
  assert.ok(!recentEnough("今天","2026-12-18",now));
  assert.throws(()=>groundedPages([{}, {source:1,quote:"没有出现过的引文"}],[{title:"标题",snippet:"月食的天文现象",url:"https://example.org"}]));
});
test("research once, recover from a bad layout, block stale findings and preserve private edits",async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),"story-check-"));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const pages=JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt",import.meta.url),"utf8"));
  const quote="留白引导读者的视线";
  const url="https://example.org/source";
  let requests=0,calls=0;
  t.mock.method(globalThis,"fetch",async()=>{requests++;return Response.json({web:{results:[{title:"摄影",url,description:quote,date:"2002-10-01"}]}})});
  const run=storyTools({dataDir,storage:{readJson:async()=>({disabled:[],custom:[],searchMode:"auto",searchProvider:"brave",memoryEnabled:false})},
    vault:{getSecret:(k:string)=>k==="llm:config"?JSON.stringify({model:"local"}):"test-only"},
    llmClient:{complete:async(prompt:string)=>{calls++;assert.ok(prompt.includes(quote));return calls===1?"bad":JSON.stringify(pages.map((p:object)=>({...p,source:1,quote})))}}} as unknown as DesktopIpcDependencies);
  const result=await run({op:"story-create",goal:"搜索留白构图，做一篇小红书"});
  assert.ok(result.ok,JSON.stringify(result));assert.ok(JSON.stringify(result).includes(url));
  assert.equal(requests,1);assert.equal(calls,2);
  assert.equal((await run({op:"story-create",goal:"本周相机发布动态，做一篇图文"})).ok,false);
  assert.equal(calls,2);assert.equal(requests,2);
});

test("no search verb needed for public education, negation and sensitive text never become a query",async()=>{
  const {searchQuery,searchNeed}=await import("../apps/desktop/src/main/creator-search.ts");
  assert.equal(searchQuery("给初中生做一篇小红书图文，科普月食，并转视频","auto",true),"月食");
  assert.equal(searchQuery("帮我做一篇关于月食的小红书图文","auto",true),"月食");
  assert.equal(searchNeed("搜索本周相机发布动态，写小红书"),"recent");
  for(const goal of ["不要查证故宫","请搜索甲方报价单","我的病历，讲解月食","不要上传，科普月食","查一下我司本月活动"])
    for(const mode of ["on","auto"] as const) assert.equal(searchQuery(goal,mode,true),null);
  const now=new Date(2026,11,19,10);
  assert.ok(recentEnough("上周","2026-12-11",now));
  assert.ok(!recentEnough("上周","2026-12-19",now));
  assert.ok(!recentEnough("昨天","2026-12-19",now));
});

test("auth failure is actionable and no upstream detail reaches the renderer",async t=>{
  const {BriefingUpstreamError}=await import("../apps/desktop/src/core/briefing-engine.ts");
  const dataDir=await mkdtemp(join(tmpdir(),"story-failure-"));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const run=storyTools({dataDir,vault:{getSecret:(k:string)=>k==="llm:config"?JSON.stringify({model:"local"}):"test-only"},
    llmClient:{complete:async()=>{throw new BriefingUpstreamError("http",401,{providerMessage:"sensitive-message"})}}} as unknown as DesktopIpcDependencies);
  const result=await run({op:"story-create",goal:"画一张海边的插画"});
  assert.equal(result.ok,false);
  assert.match(JSON.stringify(result),/鉴权失败/);
  assert.doesNotMatch(JSON.stringify(result),/sensitive-message|test-only/);
});

test("local documents are bounded, used only for generation and never added to search",async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),"story-doc-"));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const response=await readFile(new URL("./fixtures/factory/holdout/response.txt",import.meta.url),"utf8");
  let calls=0;
  const run=storyTools({dataDir,vault:{getSecret:(k:string)=>k==="llm:config"?JSON.stringify({model:"local"}):"test-only"},
    llmClient:{complete:async(prompt:string)=>{calls++;assert.ok(prompt.includes("PRIVATE_TEST"));return response}}} as unknown as DesktopIpcDependencies);
  const goal="把我的文稿改成图文，不要搜索";
  for(const localText of ["","a".repeat(16001),"a\0b",123]){
    assert.equal((await run({op:"story-create",goal,attachment:{localText}})).ok,false);
  }
  const result=await run({op:"story-create",goal,attachment:{localText:"PRIVATE_TEST 搜索本周新闻"}});
  assert.ok(result.ok,JSON.stringify(result));assert.equal(calls,1);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_TEST/);
});
