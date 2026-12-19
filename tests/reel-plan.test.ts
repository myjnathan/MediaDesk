import test from 'node:test';
import assert from 'node:assert/strict';
import { planReel } from '../apps/desktop/src/renderer-react/domain/reel-plan.ts';

const png = (n: number) => `data:image/png;base64,IMG${n}`;

test('planReel sorts by index, uses per-page duration and keeps raw values', () => {
  const pages = [
    { index: 2, pngDataUrl: png(2), sourceText: '2.50 公里，下雨取消，不改期。' },
    { index: 0, pngDataUrl: png(0), sourceText: '0' },
    { index: 1, pngDataUrl: png(1), sourceText: '-1.50' },
  ];
  const before = structuredClone(pages);
  const plan = planReel(pages, 2.5);
  assert.deepEqual(plan.map((p) => p.index), [0, 1, 2]);
  assert.deepEqual(plan.map((p) => p.src), [png(0), png(1), png(2)]);
  assert.deepEqual(plan.map((p) => p.text), ['0', '-1.50', '2.50 公里，下雨取消，不改期。']);
  assert.deepEqual(plan.map((p) => p.start), [0, 2.5, 5]);
  assert.deepEqual(plan.map((p) => p.end), [2.5, 5, 7.5]);
  assert.deepEqual(pages, before);
});

test('planReel throws on no pages, gaps, duplicate index and missing PNG', () => {
  assert.throws(() => planReel([], 5));
  assert.throws(() => planReel([{ index: 1, pngDataUrl: png(1) }], 5));
  assert.throws(
    () => planReel([{ index: 0, pngDataUrl: png(0) }, { index: 2, pngDataUrl: png(2) }], 5),
  );
  assert.throws(
    () => planReel([{ index: 0, pngDataUrl: png(0) }, { index: 0, pngDataUrl: png(0) }], 5),
  );
  assert.throws(() => planReel([{ index: 0, sourceText: 'no png' }], 5));
});
