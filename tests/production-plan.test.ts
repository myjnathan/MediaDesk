import test from "node:test";
import assert from "node:assert/strict";
import {planProduction,followup} from "../apps/desktop/src/shared/production-plan.ts";
test("plan dependencies, explicit exclusions and edition-only followups",()=>{
  const p=planProduction("配音，交给剪映，再存小红书草稿");
  assert.equal(p.format,"voice");assert.ok(p.edit&&p.draft);
  assert.equal(planProduction("导出MP4，不要配音").format,"video");
  assert.equal(planProduction("生成图文，不用剪映，不配音，无声").format,"images");
  assert.equal(followup("给这篇作品加上中文配音")?.format,"voice");
  for(const goal of ["教我怎么存小红书草稿","不要上传到小红书草稿箱","做一篇关于太空的图文并配音"])assert.equal(followup(goal),undefined);
});
