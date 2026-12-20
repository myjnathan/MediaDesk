import {test} from "node:test";
import assert from "node:assert/strict";
import {citation} from "../apps/desktop/src/main/citation.ts";

test("only trace selected text and strip request secrets",()=>{
  const url="https://example.org/article?key=secret#private";
  const cite=(final:string,text:string)=>citation(url,final,"未选段落\n第二段原文\n结尾",text,new Date(0));
  const note=cite("https://example.org/story","第二段原文");
  assert.match(note,/第二段原文/);
  assert.match(note,/1970-01-01/);
  assert.match(note,/[a-f0-9]{64}/);
  assert.doesNotMatch(note,/未选段落|secret|private/);
  for(const bad of ["file:///tmp/sample","https://other.org","http://example.org"])
    assert.throws(()=>cite(bad,"第二段原文"));
  assert.throws(()=>cite(url,"不存在的内容"));
  assert.throws(()=>cite(url,""));
});
