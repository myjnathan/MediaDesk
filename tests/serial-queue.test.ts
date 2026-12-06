import assert from "node:assert/strict";
import test from "node:test";
import {
  SerialQueueError,
  runSerial,
} from "../packages/core/src/sync/serial-queue.ts";

test("runSerial is strictly serial and inserts jitter only between adjacent items", async () => {
  const events: string[] = [];
  const sleeps: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const run = await runSerial(
    [1, 2, 3],
    async (item) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      events.push(`start:${item}`);
      await new Promise((resolve) => setImmediate(resolve));
      events.push(`end:${item}`);
      inFlight -= 1;
      return item * 10;
    },
    {
      minDelayMs: 800,
      maxDelayMs: 1500,
      random: () => 0.5,
      sleep: async (ms) => {
        sleeps.push(ms);
        events.push(`sleep:${ms}`);
      },
    },
  );

  assert.equal(maxInFlight, 1);
  assert.deepEqual(events, [
    "start:1",
    "end:1",
    `sleep:${1150}`,
    "start:2",
    "end:2",
    `sleep:${1150}`,
    "start:3",
    "end:3",
  ]);
  assert.deepEqual(sleeps, [1150, 1150]);
  assert.deepEqual(run.delaysMs, [1150, 1150]);
  assert.equal(run.succeeded, 3);
  assert.equal(run.failed, 0);
  assert.deepEqual(
    run.results.map((entry) => entry.result.value),
    [10, 20, 30],
  );
});

test("runSerial clamps the jitter into the configured range", async () => {
  const sleeps: number[] = [];
  for (const random of [() => 0, () => 0.999999]) {
    sleeps.length = 0;
    await runSerial(
      [1, 2],
      async (item) => item,
      {
        minDelayMs: 800,
        maxDelayMs: 1500,
        random,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    assert.equal(sleeps.length, 1);
    assert.ok(sleeps[0]! >= 800 && sleeps[0]! <= 1500, `delay out of range: ${sleeps[0]}`);
  }
});

test("runSerial isolates worker failures and keeps going", async () => {
  const ran: number[] = [];
  const results: Array<{ ok: boolean; index: number }> = [];
  const run = await runSerial(
    [1, 2, 3],
    async (item) => {
      ran.push(item);
      if (item === 2) throw new Error("boom");
      return item;
    },
    {
      minDelayMs: 0,
      maxDelayMs: 0,
      onResult: (result, index) => {
        results.push({ ok: result.ok, index });
      },
    },
  );

  assert.deepEqual(ran, [1, 2, 3]);
  assert.equal(run.results[0]!.result.ok, true);
  assert.equal(run.results[1]!.result.ok, false);
  assert.ok(run.results[1]!.result.error instanceof Error);
  assert.equal(run.results[2]!.result.ok, true);
  assert.equal(run.succeeded, 2);
  assert.equal(run.failed, 1);
  assert.deepEqual(results, [
    { ok: true, index: 0 },
    { ok: false, index: 1 },
    { ok: true, index: 2 },
  ]);
});

test("runSerial skips sleep entirely when both delays are zero", async () => {
  let sleeps = 0;
  const run = await runSerial([1, 2, 3], async (item) => item, {
    minDelayMs: 0,
    maxDelayMs: 0,
    sleep: async () => {
      sleeps += 1;
    },
  });
  assert.equal(sleeps, 0);
  assert.deepEqual(run.delaysMs, []);
});

test("runSerial rejects invalid delay configuration with SerialQueueError", async () => {
  for (const options of [
    { minDelayMs: -1 },
    { maxDelayMs: -5 },
    { minDelayMs: 1500, maxDelayMs: 800 },
    { minDelayMs: 800.5 },
    { minDelayMs: 0, maxDelayMs: 10.2 },
  ]) {
    await assert.rejects(
      runSerial([1], async (item) => item, options),
      (error: unknown) => error instanceof SerialQueueError && error.code === "invalid_delay",
    );
  }
});

test("runSerial returns an empty run for an empty list without sleeping", async () => {
  let sleeps = 0;
  const run = await runSerial([], async (item) => item, {
    sleep: async () => {
      sleeps += 1;
    },
  });
  assert.deepEqual(run.results, []);
  assert.equal(run.succeeded, 0);
  assert.equal(run.failed, 0);
  assert.deepEqual(run.delaysMs, []);
  assert.equal(sleeps, 0);
});
