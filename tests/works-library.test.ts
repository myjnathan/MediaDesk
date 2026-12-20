import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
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

test("A04 revision saves a new version, keeps untouched pages identical and rejects invalid edits", async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "md-revision-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const deps = { dataDir } as unknown as DesktopIpcDependencies;
  const run = workHandlers(deps)["studio:works"]!;
  const page = (marker: number) => {
    const buf = Buffer.alloc(96, marker);
    Buffer.from("89504e470d0a1a0a", "hex").copy(buf);
    buf.writeUInt32BE(1080, 16);
    buf.writeUInt32BE(1440, 20);
    return new Uint8Array(buf);
  };
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const title = "为什么雨后有彩虹";
  const notice = "资料来源：公开检索摘要（示例）";
  const textV1 = "第一页雨后彩虹\n第二页原稿标题\n第三页折射原理\n第四页行动清单";
  const pagesV1 = [1, 2, 3, 4].map(page);
  const savedV1 = await run({ op: "story-save", title, text: textV1, pages: pagesV1, notice });
  assert.ok(savedV1.ok);
  const v1 = String(savedV1.data);

  const pagesV2 = pagesV1.map(p => new Uint8Array(p));
  pagesV2[1] = page(0x42);
  const textV2 = textV1.replace("第二页原稿标题", "第二页新标题");
  const savedV2 = await run({ op: "story-save", title, text: textV2, pages: pagesV2, notice });
  assert.ok(savedV2.ok);
  const v2 = String(savedV2.data);
  assert.notEqual(v1, v2);

  const reopened = workHandlers(deps)["studio:works"]!;
  const listed = await reopened({ op: "list" });
  assert.ok(listed.ok);
  const rows = listed.data as { id: string; title: string }[];
  assert.deepEqual(rows.map(row => row.id).sort(), [v1, v2].sort());
  assert.deepEqual(rows.map(row => row.title), [title, title]);

  const readPages = async (id: string) => {
    const pages: Buffer[] = [];
    for (let index = 0; index < 4; index++) {
      const result = await reopened({ op: "read", id, page: index });
      assert.ok(result.ok);
      const { image } = result.data as { image: string };
      pages.push(Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));
    }
    return pages;
  };
  const readCopy = async (id: string) => {
    const result = await reopened({ op: "read", id, part: "copy" });
    assert.ok(result.ok);
    return result.data as { text: string; notice: string };
  };
  const v1Digests = (await readPages(v1)).map(digest);
  const v2Digests = (await readPages(v2)).map(digest);
  assert.equal(v1Digests[0], digest(page(1)));
  assert.equal(v2Digests[0], v1Digests[0]);
  assert.equal(v2Digests[2], v1Digests[2]);
  assert.equal(v2Digests[3], v1Digests[3]);
  assert.notEqual(v2Digests[1], v1Digests[1]);
  assert.equal(v2Digests[1], digest(page(0x42)));
  assert.deepEqual(await readCopy(v1), { text: textV1, notice });
  assert.deepEqual(await readCopy(v2), { text: textV2, notice });

  const worksDir = path.join(dataDir, "作品");
  for (const id of [v1, v2]) {
    assert.equal(await fs.readFile(path.join(worksDir, id, "资料来源.txt"), "utf8"), notice);
  }
  if (process.platform !== "win32") {
    const names = ["01-封面.png", "02-图文.png", "03-图文.png", "04-图文.png", "正文.md", "作品.json", "资料来源.txt"];
    for (const id of [v1, v2]) {
      for (const name of names) {
        assert.equal((await fs.stat(path.join(worksDir, id, name))).mode & 0o777, 0o600, name);
      }
    }
  }

  const snapshot = async () => {
    const folders = (await fs.readdir(worksDir)).sort();
    const files: string[] = [];
    for (const folder of folders) {
      for (const name of (await fs.readdir(path.join(worksDir, folder))).sort()) {
        files.push(folder + "/" + name + ":" + digest(await fs.readFile(path.join(worksDir, folder, name))));
      }
    }
    return { entries: (await fs.readdir(dataDir)).sort(), folders, files };
  };
  const before = await snapshot();
  const badSize = Buffer.from(page(9));
  badSize.writeUInt32BE(720, 16);
  const corrupt = new Uint8Array(96);
  const invalid: Record<string, unknown>[] = [
    { op: "story-save", title, text: textV2, pages: [...pagesV2.slice(0, 3), new Uint8Array(pagesV2[0])], notice },
    { op: "story-save", title, text: textV2, pages: [...pagesV2.slice(0, 3), new Uint8Array(badSize)], notice },
    { op: "story-save", title, text: "字".repeat(181), pages: pagesV2, notice },
    { op: "story-save", title, text: textV2, pages: [...pagesV2.slice(0, 3), corrupt], notice },
  ];
  for (const payload of invalid) {
    assert.equal((await reopened(payload)).ok, false);
  }
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await fs.readdir(dataDir), ["作品"]);
  assert.deepEqual(before.folders, [v1, v2].sort());
});
