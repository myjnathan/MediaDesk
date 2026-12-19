import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStorageDriver } from '../packages/core/src/storage/storage-driver.ts';
import { DraftDelivery } from '../packages/core/src/studio/draft-delivery.ts';
type DraftInput = { accountId: string; platform: 'wechat-mp'; draftId: string; title: string; markdown: string };
const base: DraftInput = { accountId: 'acc-1', platform: 'wechat-mp', draftId: 'draft-1', title: 'Title', markdown: '# Body' };
const ok = (id = 'remote-1') => async () => ({ remoteDraftId: id });
const timeout = async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError', code: 'ETIMEDOUT' }); };
const notSent = async () => ({ status: 'not_sent' as const });
const pushed = async () => ({ status: 'pushed' as const, remoteDraftId: 'remote-9' });

test('success is recorded and deduped', async () => {
  const d = new DraftDelivery(new MemoryStorageDriver());
  let calls = 0;
  const sender = async () => { calls++; return { remoteDraftId: 'remote-1' }; };
  const first = await d.send(base, sender);
  assert.deepEqual(first, { status: 'pushed', remoteDraftId: 'remote-1' });
  assert.deepEqual(await d.send(base, sender), first);
  assert.equal(calls, 1);
});

test('timeout becomes unknown and is not resent', async () => {
  const d = new DraftDelivery(new MemoryStorageDriver());
  let calls = 0;
  assert.deepEqual(await d.send(base, timeout), { status: 'unknown' });
  assert.deepEqual(await d.send(base, async () => { calls++; return { remoteDraftId: 'x' }; }), { status: 'unknown' });
  assert.equal(calls, 0);
});

test('confirmation after timeout clears or confirms', async () => {
  const a = new DraftDelivery(new MemoryStorageDriver());
  await a.send(base, timeout);
  await a.reconcile(base, notSent);
  assert.deepEqual(await a.send(base, ok()), { status: 'pushed', remoteDraftId: 'remote-1' });
  const b = new DraftDelivery(new MemoryStorageDriver());
  await b.send(base, timeout);
  assert.deepEqual(await b.reconcile(base, pushed), { status: 'pushed', remoteDraftId: 'remote-9' });
  assert.deepEqual(await b.send(base, timeout), { status: 'pushed', remoteDraftId: 'remote-9' });
});

test('concurrent sends never double-push', async () => {
  const d = new DraftDelivery(new MemoryStorageDriver());
  let calls = 0;
  const sender = async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return { remoteDraftId: 'remote-1' }; };
  const [a, b] = await Promise.all([d.send(base, sender), d.send(base, sender)]);
  assert.equal(calls, 1);
  assert.equal(a.status, 'pushed');
  assert.deepEqual(a, b);
});

test('state survives a restart', async () => {
  const storage = new MemoryStorageDriver();
  await new DraftDelivery(storage).send(base, timeout);
  assert.deepEqual(await new DraftDelivery(storage).send(base, ok()), { status: 'unknown' });
  const next = { ...base, draftId: 'draft-2' };
  await new DraftDelivery(storage).send(next, ok());
  assert.deepEqual(await new DraftDelivery(storage).send(next, timeout), { status: 'pushed', remoteDraftId: 'remote-1' });
});

test('account, draft and platform keys are independent', async () => {
  const d = new DraftDelivery(new MemoryStorageDriver());
  let calls = 0;
  const sender = async () => { calls++; return { remoteDraftId: `r-${calls}` }; };
  await d.send(base, sender);
  await d.send({ ...base, accountId: 'acc-2' }, sender);
  await d.send({ ...base, draftId: 'draft-2' }, sender);
  await d.send({ ...base, platform: 'douyin' }, sender);
  await d.send({ ...base, markdown: "revised" }, sender);
  assert.equal(calls, 5);
});
