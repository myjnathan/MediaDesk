import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const extension = path.join(root, "apps/desktop/resources/dsh/web-extension");

test("随包工作台扩展只声明官方客户端只读槽位，host面无RPC或权限，打包纳入extraResources", async () => {
  const pkg = JSON.parse(await readFile(path.join(extension, "package.json"), "utf8")) as {
    name: string; dsh: { client: { platform: string; inject: string[] } };
  };
  assert.equal(pkg.name, "@mediadesk/dsh-web-extension");
  assert.equal(pkg.dsh.client.platform, "web");
  assert.deepEqual(pkg.dsh.client.inject, ["@deepseek-ai/dsh-client-ui-action-cards", "@deepseek-ai/dsh-client-ui-tool"]);
  const host = await readFile(path.join(extension, "lib/index.js"), "utf8");
  assert.match(host, /export const name = "mediadesk-web-extension"/);
  assert.match(host, /export function apply\(\) \{\}/);
  assert.equal(/\b(rpc|fetch|ipcRenderer|shell|child_process|credential|token)\b/i.test(host.replace(/\/\/.*$/gm, "")), false);
  const client = await readFile(path.join(extension, "lib/client.js"), "utf8");
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|ipcRenderer|localStorage|sessionStorage|document\.cookie/.test(client), false,
    "read-only presentation extension cannot access network, host IPC or storage");
  assert.match(client, /name: "tool\.call\.toolview",\s*key: "illustration_render"/);
  assert.match(client, /action: "mediadesk_candidate_review"/);
  assert.match(client, /function CandidateReviewBody\(props\)/);
  assert.match(client, /props\.summary/);
  assert.equal(/\bprops\.act\b|\.act\s*\(/.test(client), false, "read-only body never invokes host action authority");
  assert.match(client, /不创建草稿、不批准、不发布，也不提供业务操作/);
  assert.match(client, /"data-mediadesk": "illustration-toolview", "data-readonly": "true"/);
  assert.match(client, /block\.isError === true/);
  assert.equal(client.includes('block.error.code.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64)'), true);
  assert.match(client, /工具未成功；仅只读告知，不代表图片已生成、批准或发布/);
  assert.match(client, /"data-mediadesk": "candidate-action-card", "data-readonly": "true"/);
  assert.match(client, /"illustration_render:read-only;candidate:read-only"/);
  const builder = await readFile(path.join(root, "electron-builder.yml"), "utf8");
  assert.match(builder, /from: apps\/desktop\/resources\/dsh\/web-extension\s+to: dsh\/web-extension/);
});
