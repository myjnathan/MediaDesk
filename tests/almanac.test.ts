import test from "node:test";
import assert from "node:assert/strict";
import {searchNeed,searchQuery,searchSources} from "../apps/desktop/src/main/creator-search.ts";
test("public calendar queries request only dates and preserve local month across a UTC boundary",async t=>{
 const now=new Date("2026-12-07T10:00:00Z");
 t.mock.timers.enable({apis:["Date"],now:now.getTime()});
 let endpoint="";
 t.mock.method(globalThis,"fetch",async(url:string)=>{
   endpoint=url;
   return Response.json({phasedata:[
     {year:2026,month:11,day:30,time:"18:59",phase:"Last Quarter"},
     {year:2026,month:12,day:9,time:"00:52",phase:"New Moon"},
     {year:2026,month:12,day:17,time:"05:42",phase:"First Quarter"},
     {year:2026,month:12,day:24,time:"01:28",phase:"Full Moon"},
     {year:2026,month:12,day:31,time:"18:00",phase:"First Quarter"}
   ]});
 });
 const rows=await searchSources("wiki","本月天象","");
 assert.equal(new URL(endpoint).hostname,"aa.usno.navy.mil");
 assert.ok(!endpoint.includes(encodeURIComponent("本月天象")));
 assert.match(rows[0].snippet,/12月1日.*02:59.*下弦/);
 assert.match(rows[0].snippet,/12月24日.*09:28.*满月/);
 assert.doesNotMatch(rows[0].snippet,/1月1日/);
 assert.equal(rows[0].date,"2026-12-07");
 assert.equal(searchNeed("本月月相"),"recent");
 assert.equal(searchQuery("我的本月天象","auto",true),null);
 assert.equal(searchQuery("本月天象","off",true),null);
});

test("calendar art and label use validated events independent of model date guesses",async()=>{
  const {lunarBrief}=await import("../apps/desktop/src/main/almanac.ts");
  const {renderLesson}=await import("../scripts/factory/render-lesson.mjs");
  const brief=lunarBrief({url:"https://aa.usno.navy.mil/api/moon/phases/date?date=2026-11-30&nump=6",snippet:"北京时间。12月9日 08:52 新月；12月17日 13:42 上弦月；12月24日 09:28 满月；12月31日 02:59 下弦月"})!;
  const draft=["月相时刻按北京时间标注。","傍晚找一找半轮明月。","月球朝向地球的一面被照亮。","清晨试着寻找半个月亮。"].map(caption=>({title:"月亮的脸",caption}));
  const scenes=brief.scenes(JSON.stringify(draft));
  assert.equal(scenes[2].title,"12月24日·满月");
  assert.equal(scenes[3].quote,"12月31日 02:59 下弦月");
  assert.equal(renderLesson(scenes).length,4);
  draft[2].caption="记得在25日看满月。";
  assert.throws(()=>brief.scenes(JSON.stringify(draft)),/source/);
});
