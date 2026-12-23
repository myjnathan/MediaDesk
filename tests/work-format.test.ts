import assert from "node:assert/strict";
import test from "node:test";
import type { BilingualSummary } from "../apps/desktop/src/shared/bilingual.ts";
import {
  describeBilingual,
  describeWorkFormat,
  type WorkFormatKind,
} from "../apps/desktop/src/renderer-react/domain/works.ts";

function summary(cards: number, posts: number): BilingualSummary {
  return {
    id: "work-format-1",
    goal: "雨天手机摄影",
    updatedAt: "2026-12-22T01:00:00.000Z",
    xhs: { title: "雨天手机摄影避坑", revision: 2, approval: "approved", cards },
    x: { text: "Three framing habits for rain photos.", revision: 3, approval: "approved", posts },
  };
}

test("describeWorkFormat distinguishes four compositions with exact labels", () => {
  const cases: Array<{
    cards: number;
    posts: number;
    kind: WorkFormatKind;
    short: string;
    label: string;
  }> = [
    {
      cards: 4, posts: 3, kind: "mixed", short: "图卡+串帖",
      label: "小红书 4 张图卡 · X 3 条串帖",
    },
    {
      cards: 4, posts: 1, kind: "gallery", short: "多图卡",
      label: "小红书 4 张图卡 · X 单帖",
    },
    {
      cards: 1, posts: 3, kind: "thread", short: "串帖",
      label: "小红书单张图卡 · X 3 条串帖",
    },
    {
      cards: 1, posts: 1, kind: "single", short: "单帖",
      label: "小红书单张图卡 · X 单帖",
    },
  ];
  for (const expected of cases) {
    assert.deepEqual(describeWorkFormat(summary(expected.cards, expected.posts)), {
      kind: expected.kind,
      short: expected.short,
      label: expected.label,
    });
  }
});

test("describeWorkFormat normalizes corrupt or boundary counts without throwing", () => {
  assert.equal(describeWorkFormat(summary(Number.NaN, -4)).label, "无小红书图卡 · 无 X 帖");
  assert.equal(describeWorkFormat(summary(2.9, 1.8)).kind, "gallery");
  assert.equal(describeWorkFormat(summary(0, 2)).kind, "thread");
  assert.equal(describeWorkFormat(summary(2, 0)).kind, "gallery");
});

test("describeBilingual attaches format while retaining existing row contract", () => {
  const row = describeBilingual(summary(4, 3));
  assert.equal(row.key, "bilingual:work-format-1");
  assert.equal(row.title, "雨天手机摄影避坑");
  assert.equal(row.meta, "雨天手机摄影 · 小红书 v2 · X v3 · 4 张图卡");
  assert.equal(row.status, "已审核 · 待分发");
  assert.equal(row.ok, true);
  assert.equal(row.sortKey, Date.parse("2026-12-22T01:00:00.000Z"));
  for (const field of ["雨天手机摄影避坑", "雨天手机摄影", "Three framing habits for rain photos."]) {
    assert.equal(row.search.includes(field), true, `search must retain ${field}`);
  }
  assert.deepEqual(row.format, {
    kind: "mixed",
    short: "图卡+串帖",
    label: "小红书 4 张图卡 · X 3 条串帖",
  });
});
