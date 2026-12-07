import assert from "node:assert/strict";
import test from "node:test";
import { createTemplatesHandlers } from "../apps/desktop/src/main/handlers-templates.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type {
  TemplatesListResponse,
  TemplateResolveResponse,
  TemplateSaveResponse,
} from "../apps/desktop/src/shared/ipc-templates-types.ts";
import {
  DEFAULT_TEMPLATE_TIMEZONE,
  MAX_TEMPLATE_BODY,
  resolveTemplate,
} from "../packages/core/src/templates/templates.ts";
import {
  TEMPLATE_STORAGE_KEY,
  TemplateStore,
  TemplateStoreError,
} from "../packages/core/src/templates/template-store.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk, type Handler } from "./helpers/ipc-base-harness.ts";

// 2026-12-07T08:05:30Z is 16:05:30 on a Monday in Asia/Shanghai (UTC+8).
const FIXED = new Date("2026-12-07T08:05:30.000Z");
const FIXED_ISO = FIXED.toISOString();

function resolve(template: string, variables?: Record<string, unknown>, timeZone?: string) {
  return resolveTemplate({
    template,
    now: FIXED,
    ...(variables !== undefined ? { variables } : {}),
    ...(timeZone !== undefined ? { timeZone } : {}),
  });
}

function expectText(result: ReturnType<typeof resolve>): Extract<typeof result, { ok: true }> {
  if (!result.ok) throw new Error(`expected ok: ${JSON.stringify(result)}`);
  return result;
}

test("date, time and weekday expand in the fixed Asia/Shanghai zone", () => {
  assert.equal(DEFAULT_TEMPLATE_TIMEZONE, "Asia/Shanghai");
  const result = expectText(resolve("{{date}} {{time}} {{weekday}}"));
  assert.equal(result.text, "2026-12-07 16:05 星期一");
  assert.equal(result.timeZone, "Asia/Shanghai");
  assert.deepEqual(result.unknownVariables, []);
  assert.equal(result.cursorOffset, null);
});

test("custom Moment-style date tokens render the same wall clock", () => {
  assert.equal(expectText(resolve("{{date:YYYY年MM月DD日}}")).text, "2026年12月07日");
  assert.equal(expectText(resolve("{{date:M月D日 HH:mm:ss}}")).text, "12月7日 16:05:30");
  assert.equal(expectText(resolve("{{date:YYYY/MM/DD dddd}}")).text, "2026/12/07 星期一");
  assert.equal(expectText(resolve("{{date:d}}")).text, "d");
});

test("a DST boundary crossing reports the correct local day in America/New_York", () => {
  // 2026-03-08 02:00 local springs forward; 04:30Z is still Saturday 23:30 EST,
  // 07:30Z is Sunday 03:30 EDT.
  const before = expectText(
    resolveTemplate({ template: "{{date}} {{time}} {{weekday}}", now: "2026-03-08T04:30:00.000Z", timeZone: "America/New_York" }),
  );
  const after = expectText(
    resolveTemplate({ template: "{{date}} {{time}} {{weekday}}", now: new Date("2026-03-08T07:30:00.000Z"), timeZone: "America/New_York" }),
  );
  assert.equal(before.text, "2026-03-07 23:30 星期六");
  assert.equal(after.text, "2026-03-08 03:30 星期日");
});

test("a fixed clock produces byte-identical output on every run", () => {
  const template = "{{title}} · {{date:YYYY年MM月DD日}} · {{weekday}} · {{cursor}}";
  const first = expectText(resolve(template, { title: "周报" }));
  const second = expectText(resolve(template, { title: "周报" }));
  assert.equal(first.text, second.text);
  assert.deepEqual(first, second);
  assert.equal(first.text, "周报 · 2026年12月07日 · 星期一 · ");
});

test("unknown tokens are kept verbatim and reported once", () => {
  const result = expectText(resolve("{{title}} {{author}} {{author}}", { title: "标题" }));
  assert.equal(result.text, "标题 {{author}} {{author}}");
  assert.deepEqual(result.unknownVariables, ["author"]);
});

test("the cursor marker resolves to an offset and the selection wraps its text", () => {
  const cursor = expectText(resolve("前{{cursor}}后"));
  assert.equal(cursor.text, "前后");
  assert.equal(cursor.cursorOffset, 1);

  const wrapped = expectText(resolve("引用：{{selection}}", { selection: "原句" }));
  assert.equal(wrapped.text, "引用：原句");
  assert.equal(wrapped.cursorOffset, null);

  const empty = expectText(resolve("引用：{{selection}}", { selection: "" }));
  assert.equal(empty.text, "引用：");
});

test("oversized, mistyped or unknown-zone inputs fail structurally, never throw", () => {
  const oversized = resolve("x".repeat(MAX_TEMPLATE_BODY + 1));
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.code, "INVALID_PAYLOAD");

  const mistyped = resolve("{{title}}", { title: 42 });
  assert.equal(mistyped.ok, false);

  const badZone = resolve("{{date}}", {}, "Mars/Base");
  assert.equal(badZone.ok, false);

  const badNow = resolveTemplate({ template: "x", now: "not-a-date" });
  assert.equal(badNow.ok, false);
});

test("the store round-trips exact markdown through the StorageDriver", async () => {
  const driver = new MemoryStorageDriver();
  const store = new TemplateStore({ storage: driver, now: () => FIXED });
  const body = "# {{title}}\n\n正文第一行。\n\n第二段 {{date:YYYY年MM月DD日}}。\n";
  const saved = await store.save({ name: "周报模板", body, description: "每周" });
  assert.match(saved.id, /^tpl-\d{4}$/);
  assert.equal(saved.createdAt, FIXED_ISO);
  assert.equal(saved.body, body, "the exact markdown body must be preserved");

  const listed = await store.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0]!.body, body);

  const persisted = await driver.readJson<unknown>(TEMPLATE_STORAGE_KEY);
  assert.equal(Array.isArray(persisted), true);
  assert.equal((persisted as Array<{ body: string }>)[0]!.body, body);

  const updated = await store.save({ id: saved.id, name: "周报模板 v2", body });
  assert.equal(updated.name, "周报模板 v2");
  assert.equal(updated.createdAt, FIXED_ISO);

  const removed = await store.remove(saved.id);
  assert.deepEqual(removed, { id: saved.id, removed: true });
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await store.remove(saved.id), { id: saved.id, removed: false });
});

test("the store rejects oversized bodies with a structured TemplateStoreError", async () => {
  const store = new TemplateStore({ storage: new MemoryStorageDriver(), now: () => FIXED });
  await assert.rejects(
    () => store.save({ name: "超大", body: "x".repeat(MAX_TEMPLATE_BODY + 1) }),
    (error: unknown) => error instanceof TemplateStoreError && error.code === "INVALID_PAYLOAD",
  );
});

function templatesHandlers(store: TemplateStore): Record<string, Handler> {
  const deps = {
    runtime: { templatesStore: store },
    now: () => new Date(FIXED_ISO),
  } as unknown as DesktopIpcDependencies;
  return createTemplatesHandlers(deps) as unknown as Record<string, Handler>;
}

test("templates IPC round-trips save/list/resolve/delete without a push path", async () => {
  const store = new TemplateStore({ storage: new MemoryStorageDriver(), now: () => FIXED });
  const handlers = templatesHandlers(store);
  assert.deepEqual(Object.keys(handlers).sort(), [
    "templates:delete",
    "templates:list",
    "templates:resolve",
    "templates:save",
  ]);

  const saved = expectOk<TemplateSaveResponse>(
    await handlers["templates:save"]!({ name: "周报", body: "第 {{date}} 周 {{cursor}}" }),
  );
  const listed = expectOk<TemplatesListResponse>(await handlers["templates:list"]!({}));
  assert.equal(listed.templates.length, 1);
  assert.equal(listed.templates[0]!.body, "第 {{date}} 周 {{cursor}}");

  const resolved = expectOk<TemplateResolveResponse>(
    await handlers["templates:resolve"]!({ template: saved.template.body, title: "周报" }),
  );
  assert.equal(resolved.text, "第 2026-12-07 周 ");
  assert.equal(resolved.cursorOffset, resolved.text.length);
  assert.equal(resolved.timeZone, "Asia/Shanghai");

  const unknown = expectOk<TemplateResolveResponse>(
    await handlers["templates:resolve"]!({ template: "{{author}}", title: "" }),
  );
  assert.equal(unknown.text, "{{author}}");
  assert.deepEqual(unknown.unknownVariables, ["author"]);

  const oversized = await handlers["templates:resolve"]!({
    template: "x".repeat(MAX_TEMPLATE_BODY + 1),
  });
  assert.equal(expectError(oversized).code, "INVALID_PAYLOAD");

  const badVar = await handlers["templates:resolve"]!({ template: "{{title}}", title: 42 });
  assert.equal(expectError(badVar).code, "INVALID_PAYLOAD");

  const badSave = await handlers["templates:save"]!({ name: "x", body: 42 });
  assert.equal(expectError(badSave).code, "INVALID_PAYLOAD");

  expectOk(await handlers["templates:delete"]!({ id: saved.template.id }));
  assert.deepEqual(expectOk<TemplatesListResponse>(await handlers["templates:list"]!({})).templates, []);
});
