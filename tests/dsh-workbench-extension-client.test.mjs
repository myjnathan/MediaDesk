import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../apps/desktop/resources/dsh/web-extension/lib/client.js", import.meta.url), "utf8");

function loadExtension() {
  let loaded;
  const sandbox = {
    window: { __ModuleLoader__: { load(spec) { loaded = spec; } } },
    document: { documentElement: { dataset: {} } },
  };
  vm.runInNewContext(source, sandbox, { filename: "mediadesk-web-extension-client.js" });
  assert.equal(loaded.id, "@mediadesk/dsh-web-extension");
  const React = { createElement(type, props, ...children) { return { type, props, children }; } };
  const exports = loaded.factory(name => { assert.equal(name, "react"); return React; });
  return { exports, sandbox };
}
function treeText(node) {
  if (typeof node === "string") return node;
  return node.children.map(treeText).join("");
}

test("随包客户端真实工厂注册两个只读组件，PNG回执覆盖全部官方阶段并清洗错误码", () => {
  const { exports, sandbox } = loadExtension();
  const slots = [];
  const cards = [];
  const locales = [];
  const ctx = {
    locale: { register(namespace, messages) { locales.push({ namespace, messages }); return () => {}; } },
    slots: { register(meta, component) { slots.push({ meta, component }); return () => {}; } },
    actionCards: { register(descriptor) { cards.push(descriptor); return () => {}; } },
    effect(fn) { fn(); },
  };
  exports.apply(ctx);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].meta.name, "tool.call.toolview");
  assert.equal(slots[0].meta.key, "illustration_render");
  assert.equal(cards.length, 1);
  assert.equal(cards[0].action, "mediadesk_candidate_review");
  assert.equal(locales[0].namespace, "mediadesk");
  assert.equal(sandbox.document.documentElement.dataset.mediadeskExtension, "illustration_render:read-only;candidate:read-only");
  const Receipt = slots[0].component;
  const render = props => treeText(Receipt(props));
  assert.match(render({ phase: "preparing" }), /工具准备中.*尚未收到 PNG/);
  assert.match(render({ phase: "start" }), /工具执行中/);
  assert.match(render({ phase: "result", block: { isError: false } }), /已收到官方工具结果.*不代表图片已批准或发布/);
  assert.match(render({ phase: "result", block: { isError: true, error: { code: "IMG FAIL;<script>", reason: "secret" } } }), /工具未成功.*错误码：IMGFAILscript/);
  assert.equal(render({ phase: "result", block: { isError: true, error: { code: "IMG FAIL;<script>", reason: "secret" } } }).includes("secret"), false);
  assert.match(render({ phase: "result", block: { isError: true, error: { code: "X".repeat(100) } } }), new RegExp(`错误码：${"X".repeat(64)}(?!X)`));
  assert.match(render({ phase: "result", block: { isError: true } }), /工具未成功；仅只读告知.*发布。$/);
  assert.match(render({ phase: "future" }), /工具状态未知.*不推断图片结果/);
  assert.equal(/\b(fetch|XMLHttpRequest|WebSocket|ipcRenderer|localStorage|sessionStorage)\b/.test(source), false);
});

test("候选Body仅渲染官方summary和只读说明，不访问act、details、proposal或decision", () => {
  const { exports } = loadExtension();
  let Body;
  exports.apply({
    locale: { register() { return () => {}; } }, slots: { register() { return () => {}; } },
    actionCards: { register(descriptor) { Body = descriptor.Body; return () => {}; } }, effect(fn) { fn(); },
  });
  const forbidden = name => ({ get() { throw Error(`must not read ${name}`); } });
  const props = { summary: "官方候选标题和摘要" };
  Object.defineProperties(props, { act: forbidden("act"), details: forbidden("details"), proposal: forbidden("proposal"), decision: forbidden("decision") });
  const rendered = Body(props);
  assert.equal(rendered.props["data-readonly"], "true");
  assert.equal(rendered.props["data-mediadesk"], "candidate-action-card");
  const text = treeText(rendered);
  assert.match(text, /^官方候选标题和摘要/);
  assert.match(text, /仅只读展示官方摘要.*不创建草稿、不批准、不发布.*不提供业务操作/);
});
