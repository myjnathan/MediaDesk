import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IPC_CHANNELS } from "../apps/desktop/src/shared/ipc-contract.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");

function readRenderer(file: string): string {
  return fs.readFileSync(path.join(RENDERER_DIR, file), "utf8");
}
import { loadUiState, makeFakeDocument, makeFakeElement, type FakeElement } from "./helpers/renderer-ui-harness.ts";
import { isoAt, localKey, scheduleItem } from "./helpers/renderer-schedule-harness.ts";

test("index.html exposes the slice 7 schedule, batch push and X copy controls", () => {
  const html = readRenderer("index.html");
  for (const id of [
    "btn-schedule-view-week",
    "btn-schedule-view-list",
    "schedule-week-view",
    "schedule-list-view",
    "schedule-week-label",
    "btn-schedule-prev-week",
    "btn-schedule-next-week",
    "schedule-week-grid",
    "schedule-list",
    "schedule-catchup",
    "schedule-create-form",
    "schedule-draft",
    "schedule-platform",
    "schedule-planned-at",
    "btn-schedule-create",
    "btn-schedule-save-draft",
    "schedule-status-line",
    "push-platforms",
    "btn-push-drafts-batch",
    "push-batch-status",
    "btn-copy-tweet",
    "tweet-status",
    "push-platform",
    "btn-push-drafts",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /id="schedule-catchup"[^>]*role="alert"/);
  assert.match(html, /id="schedule-catchup"[^>]*\bhidden\b/);
  assert.match(html, /id="btn-schedule-view-week"[^>]*aria-pressed="true"/);
  assert.match(html, /id="btn-schedule-view-list"[^>]*aria-pressed="false"/);
  assert.match(html, /id="push-platforms"[^>]*\bmultiple\b/);
  assert.match(html, /id="schedule-planned-at"[^>]*type="datetime-local"/);

  const platformSelect = html.slice(
    html.indexOf('id="schedule-platform"'),
    html.indexOf("</select>", html.indexOf('id="schedule-platform"')),
  );
  for (const value of ["wechat-mp", "xiaohongshu", "douyin", "x"]) {
    assert.ok(platformSelect.includes(`value="${value}"`), `missing schedule platform ${value}`);
  }
});

test("groupScheduleItems buckets planned items by local date and keeps drafts separate", async () => {
  const ui = await loadUiState();
  const items = [
    scheduleItem({
      id: "later",
      draftId: "draft-later",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 8, 15),
      status: "scheduled",
    }),
    scheduleItem({ id: "draft", draftId: "draft-only", platform: "x" }),
    scheduleItem({
      id: "early",
      draftId: "draft-early",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 8),
      status: "scheduled",
    }),
    scheduleItem({
      id: "same-day-early",
      draftId: "draft-morning",
      platform: "xiaohongshu",
      plannedAt: isoAt(2026, 12, 8, 9),
      status: "scheduled",
    }),
  ];

  const grouped = ui.groupScheduleItems(items);
  assert.deepEqual(grouped.days.map((day) => day.dateKey), [
    localKey(2026, 12, 6),
    localKey(2026, 12, 8),
  ]);
  assert.deepEqual(grouped.days[0]!.items.map((item) => item.id), ["early"]);
  assert.deepEqual(grouped.days[1]!.items.map((item) => item.id), ["same-day-early", "later"]);
  assert.deepEqual(grouped.unscheduled.map((item) => item.id), ["draft"]);
  assert.deepEqual(ui.groupScheduleItems([]), { days: [], unscheduled: [] });
});

test("buildScheduleWeek starts on Monday and labels the local week", async () => {
  const ui = await loadUiState();
  const items = [
    scheduleItem({
      id: "tuesday",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 8, 10),
      status: "scheduled",
    }),
  ];
  const week = ui.buildScheduleWeek(isoAt(2026, 12, 10, 12), items);
  assert.equal(week.weekStart, localKey(2026, 12, 7));
  assert.equal(week.label, "2026年12月7日 – 13日");
  assert.equal(week.days.length, 7);
  assert.deepEqual(
    week.days.map((day) => day.weekday),
    ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  );
  assert.equal(week.days[0]!.dateKey, localKey(2026, 12, 7));
  assert.equal(week.days[1]!.dateKey, localKey(2026, 12, 8));
  assert.deepEqual(week.days[1]!.items.map((item) => item.id), ["tuesday"]);
  assert.deepEqual(week.days[0]!.items, []);
});

test("schedule status labels and tones cover the five states", async () => {
  const ui = await loadUiState();
  assert.equal(ui.scheduleStatusLabel("draft"), "草稿");
  assert.equal(ui.scheduleStatusLabel("scheduled"), "已排期");
  assert.equal(ui.scheduleStatusLabel("ready_in_draftbox"), "已入草稿箱");
  assert.equal(ui.scheduleStatusLabel("completed"), "已完成");
  assert.equal(ui.scheduleStatusLabel("attention_needed"), "需处理");
  assert.equal(ui.scheduleStatusLabel("unknown"), "未知状态");
  assert.equal(ui.scheduleStatusTone("scheduled"), "brand");
  assert.equal(ui.scheduleStatusTone("ready_in_draftbox"), "ok");
  assert.equal(ui.scheduleStatusTone("attention_needed"), "error");
  assert.equal(ui.scheduleStatusTone("draft"), "muted");
  assert.equal(ui.scheduleStatusTone("unknown"), "muted");
});

test("renderScheduleWeek renders seven local day columns with a real empty day", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const container = makeFakeElement("div");
  const items = [
    scheduleItem({
      id: "tue",
      draftId: "draft-1",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 8, 10),
      status: "scheduled",
      title: "周二发布稿",
    }),
  ];
  ui.renderScheduleWeek(document, container, ui.buildScheduleWeek(isoAt(2026, 12, 9), items));

  assert.equal(container.children.length, 7);
  const tuesday = container.children[1]!;
  assert.equal(tuesday.className, "schedule-day");
  assert.equal(tuesday.children[0]!.children[0]!.textContent, "周二");
  const list = tuesday.children[1]!;
  assert.equal(list.className, "schedule-day-items");
  const row = list.children[0]!;
  assert.equal(row.children[0]!.textContent, "抖音");
  assert.equal(row.children[1]!.children[0]!.textContent, "周二发布稿");
  assert.equal(row.children[2]!.textContent, "已排期");
  assert.equal(container.children[0]!.children[1]!.className, "schedule-day-empty");
  assert.equal(container.children[0]!.children[1]!.textContent, "无排期");
});

test("renderScheduleList shows full actions and a real empty state", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const empty = makeFakeElement("ul");
  ui.renderScheduleList(document, empty, []);
  assert.equal(empty.children.length, 1);
  assert.equal(empty.children[0]!.className, "schedule-list-empty");
  assert.equal(empty.children[0]!.textContent, "暂无排期。");

  const container = makeFakeElement("ul");
  const items = [
    scheduleItem({
      id: "first",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 9, ),
      status: "attention_needed",
      title: "公众号稿",
    }),
    scheduleItem({ id: "draft", draftId: "draft-2", platform: "x" }),
  ];
  ui.renderScheduleList(document, container, items);
  assert.equal(container.children.length, 2);
  const row = container.children[0]!;
  assert.equal(row.children[0]!.textContent, "公众号");
  assert.equal(row.children[2]!.textContent, "需处理");
  const actions = row.children[3]!;
  assert.equal(actions.className, "schedule-actions");
  assert.deepEqual(actions.children.map((child) => child.tagName), ["input", "button", "button"]);
  assert.equal(actions.children[0]!.type, "datetime-local");
  assert.equal(actions.children[1]!.dataset.action, "reschedule");
  assert.equal(actions.children[1]!.dataset.scheduleId, "first");
  assert.equal(actions.children[2]!.dataset.action, "complete");
  assert.equal(container.children[1]!.children[1]!.children[1]!.textContent, "未设时间");
});

test("renderDraftBatchResults summarizes per-platform outcomes with warning counts", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const container = makeFakeElement("div");
  ui.renderDraftBatchResults(document, container, [
    { platform: "wechat-mp", status: "pushed" },
    {
      platform: "douyin",
      status: "session_expired",
      errorCode: "SESSION_EXPIRED",
    },
    {
      platform: "xiaohongshu",
      status: "guardrail_blocked",
      warnings: [{ code: "MEDIA_SESSION_UNAVAILABLE", src: "local://a.png" }],
    },
    { platform: "x", status: "copy_required" },
  ]);

  assert.equal(container.children[0]!.textContent, "批量结果：成功 1 / 共 4");
  assert.equal(container.children[1]!.dataset.status, "pushed");
  assert.equal(container.children[1]!.children[0]!.textContent, "公众号");
  assert.equal(container.children[1]!.children[1]!.textContent, "已入草稿箱");
  assert.equal(container.children[2]!.children[1]!.textContent, "会话过期");
  assert.equal(container.children[2]!.children[2]!.textContent, "SESSION_EXPIRED");
  assert.equal(container.children[3]!.children[2]!.textContent, "提醒 1 项");
  assert.equal(container.children[4]!.children[1]!.textContent, "需复制到 X");

  const blank = makeFakeElement("div");
  ui.renderDraftBatchResults(document, blank, []);
  assert.equal(blank.children.length, 1);
  assert.equal(blank.children[0]!.textContent, "尚未批量推送。");
});

test("app.mjs wires schedule and batch push channels and localizes new errors", () => {
  const source = readRenderer("app.mjs");
  for (const needle of [
    'call("schedule:list"',
    'call("schedule:create"',
    'call("schedule:reschedule"',
    'call("schedule:complete"',
    'call("studio:push-drafts-batch"',
    'call("x:copy-compliant-tweet"',
    "renderScheduleWeek",
    "renderScheduleList",
    "renderDraftBatchResults",
    "buildScheduleWeek",
    "loadSchedule",
    "wireSchedule",
  ]) {
    assert.ok(source.includes(needle), `app.mjs missing ${needle}`);
  }
  for (const code of [
    "SCHEDULE_NOT_FOUND",
    "SCHEDULE_INVALID",
    "TWEET_EMPTY",
    "COMPOSER_UNAVAILABLE",
  ]) {
    assert.ok(source.includes(code), `app.mjs missing ${code} error text`);
  }
  assert.match(source, /state\.activeTab === "schedule"/);
  assert.ok(!source.includes("fetch("), "renderer must not call fetch directly");
  assert.ok(!source.includes("studio:publish"), "no publish channel allowed");
});

test("styles.css styles the schedule grid and batch results with design tokens", () => {
  const css = readRenderer("styles.css");
  for (const needle of [
    ".schedule-week-grid",
    ".schedule-day",
    ".schedule-item",
    ".schedule-status",
    ".schedule-actions",
    ".schedule-reschedule-input",
    ".schedule-catchup",
    ".batch-result",
    ".batch-status",
  ]) {
    assert.ok(css.includes(needle), `styles.css missing ${needle}`);
  }
  assert.ok(css.includes("var(--brand-blue)"));
  assert.ok(css.includes("var(--status-green)"));
  assert.ok(css.includes("var(--status-danger)"));
  assert.ok(css.includes("var(--text-muted)"));
});

test("scheduleCatchUpSummary counts overdue scheduled items even after reminders fire", async () => {
  const ui = await loadUiState();
  const now = isoAt(2026, 12, 6, 12);
  const items = [
    scheduleItem({
      id: "hour-ago",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 11),
      status: "scheduled",
      remindedAt: "2026-12-06T11:01:00.000Z",
    }),
    scheduleItem({
      id: "day-ago",
      draftId: "draft-2",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 5, 11),
      status: "scheduled",
    }),
    scheduleItem({
      id: "future",
      draftId: "draft-3",
      platform: "x",
      plannedAt: isoAt(2026, 12, 6, 13),
      status: "scheduled",
    }),
    scheduleItem({
      id: "done",
      draftId: "draft-4",
      platform: "xiaohongshu",
      plannedAt: isoAt(2026, 12, 6, 10),
      status: "completed",
    }),
  ];
  assert.deepEqual(ui.scheduleCatchUpSummary(items, now), {
    count: 1,
    message: "您有 1 条定时创作计划已到时间",
  });
  assert.deepEqual(ui.scheduleCatchUpSummary([], now), { count: 0, message: null });
  assert.deepEqual(ui.scheduleCatchUpSummary(items, "not-a-date"), { count: 0, message: null });
});

test("syncScheduleEmptyState hides the empty card only when real schedules exist", async () => {
  const ui = await loadUiState();
  const card = makeFakeElement("article");
  ui.syncScheduleEmptyState(card, []);
  assert.equal(card.hidden, false);
  ui.syncScheduleEmptyState(card, [scheduleItem({ id: "a", draftId: "d", platform: "x" })]);
  assert.equal(card.hidden, true);
  ui.syncScheduleEmptyState(card, []);
  assert.equal(card.hidden, false);
  assert.equal(ui.syncScheduleEmptyState(null as unknown as FakeElement, []), null);
});

