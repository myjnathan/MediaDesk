import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { StudioPushBatchResult } from "../apps/desktop/src/shared/ipc-studio-types.ts";
import {
  buildScheduleWeek,
  draftBatchStatus,
  draftBatchSummary,
  draftBatchTone,
  enrichScheduleItems,
  formatScheduleTime,
  groupScheduleItems,
  scheduleCatchUpSummary,
  scheduleStatusLabel,
  scheduleStatusTone,
  scheduleTitle,
  toDateTimeLocal,
} from "../apps/desktop/src/renderer-react/domain/schedule.ts";
import { isoAt, localKey, scheduleItem } from "./helpers/renderer-schedule-harness.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

test("groupScheduleItems buckets planned items by local date and keeps drafts separate", () => {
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

  const grouped = groupScheduleItems(items);
  assert.deepEqual(grouped.days.map((day) => day.dateKey), [
    localKey(2026, 12, 6),
    localKey(2026, 12, 8),
  ]);
  assert.deepEqual(grouped.days[0]!.items.map((item) => item.id), ["early"]);
  assert.deepEqual(grouped.days[1]!.items.map((item) => item.id), ["same-day-early", "later"]);
  assert.deepEqual(grouped.unscheduled.map((item) => item.id), ["draft"]);
  assert.deepEqual(groupScheduleItems([]), { days: [], unscheduled: [] });
});

test("buildScheduleWeek starts on Monday and labels the local week", () => {
  const items = [
    scheduleItem({
      id: "tuesday",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 8, 10),
      status: "scheduled",
    }),
  ];
  const week = buildScheduleWeek(isoAt(2026, 12, 10, 12), items);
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

test("schedule status labels and tones cover the five states", () => {
  assert.equal(scheduleStatusLabel("draft"), "草稿");
  assert.equal(scheduleStatusLabel("scheduled"), "已排期");
  assert.equal(scheduleStatusLabel("ready_in_draftbox"), "已入草稿箱");
  assert.equal(scheduleStatusLabel("completed"), "已完成");
  assert.equal(scheduleStatusLabel("attention_needed"), "需处理");
  assert.equal(scheduleStatusLabel("unknown"), "未知状态");
  assert.equal(scheduleStatusTone("scheduled"), "brand");
  assert.equal(scheduleStatusTone("ready_in_draftbox"), "ok");
  assert.equal(scheduleStatusTone("attention_needed"), "error");
  assert.equal(scheduleStatusTone("draft"), "muted");
  assert.equal(scheduleStatusTone("unknown"), "muted");
});

test("scheduleCatchUpSummary counts overdue scheduled items even after reminders fire", () => {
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
  assert.deepEqual(scheduleCatchUpSummary(items, now), {
    count: 1,
    message: "您有 1 条定时创作计划已到时间",
  });
  assert.deepEqual(scheduleCatchUpSummary([], now), { count: 0, message: null });
  assert.deepEqual(scheduleCatchUpSummary(items, "not-a-date"), { count: 0, message: null });
});

test("schedule time formatting, titles and draft enrichment stay local", () => {
  const planned = isoAt(2026, 12, 6, 9);
  assert.equal(formatScheduleTime(planned), "12/06 09:00");
  assert.equal(formatScheduleTime(null), "未设时间");
  assert.equal(formatScheduleTime("bad"), "未设时间");
  assert.equal(toDateTimeLocal(planned), "2026-12-06T09:00");
  assert.equal(toDateTimeLocal(null), "");
  assert.equal(toDateTimeLocal("bad"), "");

  assert.equal(scheduleTitle({ id: "s", draftId: "d", title: "稿" } as never), "稿");
  assert.equal(scheduleTitle({ id: "s", draftId: "d" } as never), "d");
  assert.equal(scheduleTitle({ id: "s", draftId: "" } as never), "未命名草稿");

  const enriched = enrichScheduleItems(
    [scheduleItem({ id: "s", draftId: "d" }), scheduleItem({ id: "t", draftId: "missing" })],
    [{ id: "d", title: "标题", source: "notion", status: "draft" } as never],
  );
  assert.equal(enriched[0]!.title, "标题");
  assert.equal(enriched[1]!.title, "");
});

test("draft batch helpers summarize per-platform outcomes", () => {
  const results: StudioPushBatchResult[] = [
    { platform: "wechat-mp", status: "pushed" },
    { platform: "douyin", status: "session_expired", errorCode: "SESSION_EXPIRED" },
    { platform: "xiaohongshu", status: "guardrail_blocked", warnings: [] },
    { platform: "x", status: "copy_required" },
  ];
  assert.equal(draftBatchSummary(results), "批量结果：成功 1 / 共 4");
  assert.equal(draftBatchSummary([]), "尚未批量推送。");
  assert.equal(draftBatchTone(results), "error");
  assert.equal(draftBatchTone([{ platform: "x", status: "pushed" }]), "ok");
  assert.equal(draftBatchTone([]), "error");
  assert.deepEqual(draftBatchStatus("pushed"), { text: "已入草稿箱", tone: "ok" });
  assert.deepEqual(draftBatchStatus("session_expired"), { text: "会话过期", tone: "error" });
  assert.deepEqual(draftBatchStatus("copy_required"), { text: "需复制到 X", tone: "muted" });
});

test("SchedulePane exposes the calendar-first segmented view, catch-up and create controls", () => {
  const pane = readShell("panes/SchedulePane.tsx");
  for (const id of [
    "schedule-week-view",
    "schedule-list-view",
    "schedule-week-label",
    "btn-schedule-prev-week",
    "btn-schedule-next-week",
    "schedule-week-grid",
    "schedule-list",
    "schedule-catchup",
    "btn-schedule-toggle-create",
    "schedule-create-form",
    "schedule-draft",
    "schedule-platform",
    "schedule-planned-at",
    "btn-schedule-create",
    "btn-schedule-save-draft",
    "schedule-status-line",
    "schedule-empty",
  ]) {
    assert.ok(pane.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(pane.includes("btn-schedule-view-${id}"), "missing segmented schedule view buttons");
  assert.match(pane, /role="alert"/);
  assert.match(pane, /type="datetime-local"/);
  for (const platform of ["wechat-mp", "xiaohongshu", "douyin", "x"]) {
    assert.ok(pane.includes(`"${platform}"`), `missing schedule platform ${platform}`);
  }
  for (const helper of [
    "buildScheduleWeek",
    "groupScheduleItems",
    "enrichScheduleItems",
    "scheduleCatchUpSummary",
    "scheduleStatusLabel",
    "scheduleStatusTone",
    "formatScheduleTime",
    "toDateTimeLocal",
    "scheduleTitle",
  ]) {
    assert.ok(pane.includes(helper), `SchedulePane missing ${helper}`);
  }
});

test("schedule store wires every schedule channel and localizes its statuses", () => {
  const store = readShell("stores/schedule-store.ts");
  for (const channel of [
    "schedule:list",
    "schedule:create",
    "schedule:reschedule",
    "schedule:complete",
  ]) {
    assert.ok(store.includes(`"${channel}"`), `schedule store missing ${channel}`);
  }
  assert.ok(store.includes("schedule-status-line"));
  assert.ok(store.includes("仅提醒，不自动发布"));
  assert.ok(!store.includes("fetch("), "renderer store must not call fetch directly");
});

test("StudioPanel exposes pill batch push and compliant X copy controls", () => {
  const panel = readShell("components/workshop/StudioPanel.tsx");
  for (const id of [
    "btn-push-drafts-batch",
    "push-batch-status",
    "btn-copy-tweet",
    "tweet-status",
    "push-platform",
    "btn-push-drafts",
  ]) {
    assert.ok(panel.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(panel.includes("platform-pill-group"), "missing pill-based batch platform picker");
  assert.ok(panel.includes("draftBatchSummary"));
  assert.ok(panel.includes("draftBatchStatus"));

  const main = readShell("stores/studio-store.ts");
  assert.ok(main.includes("await sendBatch("));
  const store = main + readShell("stores/studio-batch.ts") + readShell("stores/studio-delivery.ts");
  for (const channel of [
    "studio:push-drafts-batch",
    "x:copy-compliant-tweet",
    "studio:push-drafts",
    "studio:copy-wechat",
    "studio:export-cards",
    "studio:reveal-export",
    "studio:render-card",
    "studio:guardrail",
  ]) {
    assert.ok(store.includes(`"${channel}"`), `studio store missing ${channel}`);
  }
  assert.ok(!store.includes("studio:publish"), "no publish channel allowed");
});

test("TabBar badges overdue catch-up items and the schedule store polls globally", () => {
  const tabbar = readShell("components/TabBar.tsx");
  for (const needle of [
    "tab-schedule-badge",
    "tab-badge",
    "scheduleCatchUpSummary",
    "useScheduleStore",
    "data-catchup-count",
  ]) {
    assert.ok(tabbar.includes(needle), `TabBar missing ${needle}`);
  }

  const store = readShell("stores/schedule-store.ts");
  for (const needle of ["startPolling", "stopPolling", "setInterval", "clearInterval"]) {
    assert.ok(store.includes(needle), `schedule store missing ${needle}`);
  }

  const app = readShell("App.tsx");
  assert.ok(app.includes("useScheduleStore"));
  assert.ok(app.includes("schedule.startPolling()"));
  assert.ok(app.includes("useScheduleStore.getState().stopPolling()"));

  const css = readShell("styles/shell.css");
  assert.ok(css.includes(".tab-badge"));
  assert.ok(css.includes("var(--brand-blue-strong)"));
});

test("panes.css styles the schedule grid and batch results with design tokens", () => {
  const css = readShell("styles/panes.css");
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
    assert.ok(css.includes(needle), `panes.css missing ${needle}`);
  }
  assert.ok(css.includes("var(--brand-blue)"));
  assert.ok(css.includes("var(--status-green)"));
  assert.ok(css.includes("var(--status-danger)"));
  assert.ok(css.includes("var(--text-muted)"));
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\s*\(/i);
});
