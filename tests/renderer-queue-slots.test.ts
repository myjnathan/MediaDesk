import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  WEEKDAY_LABELS,
  addWeeklySlot,
  configForPlatform,
  defaultTimezone,
  removeWeeklySlot,
  slotClockLabel,
  slotLabel,
  upcomingSlotLabel,
} from "../apps/desktop/src/renderer-react/domain/queue-slots.ts";
import type { PlatformSlotConfig, UpcomingSlot } from "../apps/desktop/src/shared/ipc-contract.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

test("queue slot labels render weekdays, clock times and upcoming dates", () => {
  assert.deepEqual(WEEKDAY_LABELS, ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]);
  assert.equal(slotClockLabel({ hour: 9, minute: 5 }), "09:05");
  assert.equal(slotLabel({ dayOfWeek: 3, hour: 20, minute: 0 }), "周三 20:00");
  const slot: UpcomingSlot = {
    plannedAt: new Date(2026, 11, 7, 9, 0, 0).toISOString(),
    dayOfWeek: 1,
    hour: 9,
    minute: 0,
    timezone: "Asia/Shanghai",
  };
  assert.equal(upcomingSlotLabel(slot), "12/07 周一 09:00");
  assert.equal(upcomingSlotLabel({ ...slot, plannedAt: "not-a-date" } as UpcomingSlot), "周一 09:00");
  assert.ok(defaultTimezone().length > 0);
});

test("weekly slot helpers de-duplicate, sort and remove slots", () => {
  const base = [{ dayOfWeek: 3, hour: 9, minute: 0 }];
  const once = addWeeklySlot(base, { dayOfWeek: 1, hour: 20, minute: 30 });
  assert.deepEqual(once, [
    { dayOfWeek: 1, hour: 20, minute: 30 },
    { dayOfWeek: 3, hour: 9, minute: 0 },
  ]);
  assert.equal(addWeeklySlot(once, { dayOfWeek: 3, hour: 9, minute: 0 }), once);
  assert.deepEqual(removeWeeklySlot(once, { dayOfWeek: 1, hour: 20, minute: 30 }), base);
});

test("configForPlatform finds the saved config for a platform", () => {
  const configs: PlatformSlotConfig[] = [
    { platform: "wechat-mp", timezone: "Asia/Shanghai", slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }] },
  ];
  assert.equal(configForPlatform(configs, "wechat-mp")?.timezone, "Asia/Shanghai");
  assert.equal(configForPlatform(configs, "douyin"), null);
});

test("QueuePanel exposes the slot editor, 加入队列 control and next-3-slots preview", () => {
  const panel = readShell("components/schedule/QueuePanel.tsx");
  for (const id of [
    "schedule-queue",
    "queue-platform",
    "queue-timezone",
    "queue-draft",
    "queue-slot-day",
    "queue-slot-hour",
    "queue-slot-minute",
    "btn-queue-add-slot",
    "queue-slot-list",
    "btn-queue-save",
    "btn-queue-draft",
    "queue-preview",
    "queue-status-line",
  ]) {
    assert.ok(panel.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(panel.includes("加入队列"));
  assert.ok(panel.includes("下一时段"));
  for (const helper of [
    "addWeeklySlot",
    "removeWeeklySlot",
    "configForPlatform",
    "defaultTimezone",
    "upcomingSlotLabel",
  ]) {
    assert.ok(panel.includes(helper), `QueuePanel missing ${helper}`);
  }
});

test("schedule store wires the queue channels and the SchedulePane mounts the panel", () => {
  const store = readShell("stores/schedule-store.ts");
  for (const channel of [
    "schedule:queue-state",
    "schedule:queue-save",
    "schedule:queue-next-slot",
  ]) {
    assert.ok(store.includes(`"${channel}"`), `schedule store missing ${channel}`);
  }
  assert.ok(store.includes("queue-status-line"));
  assert.ok(store.includes("Draft-First"));
  assert.ok(!store.includes("fetch("));

  const pane = readShell("panes/SchedulePane.tsx");
  assert.ok(pane.includes("QueuePanel"));
  assert.match(pane, /<QueuePanel drafts=\{drafts\} \/>/);
});

test("queue.css imports design tokens without raw colors", () => {
  const css = readShell("styles/queue.css");
  for (const needle of [
    ".schedule-queue",
    ".queue-controls",
    ".queue-slot",
    ".queue-preview",
    ".queue-preview-item",
  ]) {
    assert.ok(css.includes(needle), `queue.css missing ${needle}`);
  }
  assert.ok(css.includes("var(--brand-blue)"));
  assert.ok(css.includes("var(--surface-card)"));
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\s*\(/i);

  const main = readShell("main.tsx");
  assert.ok(main.includes("./styles/queue.css"));
});
