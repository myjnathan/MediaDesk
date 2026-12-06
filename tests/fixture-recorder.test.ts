import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  FixtureRecorderError,
  recordFixture,
  sanitizeFixture,
} from "../apps/desktop/src/adapters/fixture-recorder.ts";

const CAPTURED_AT = "2026-12-06T00:00:00.000Z";

const RAW_WITH_SECRETS = JSON.stringify({
  user: { nickname: "豆豆 creator@example.com 13800138000" },
  stats: { follower_count: 1234 },
  metrics: { play_count_7d: 5678 },
  cookie: "sessionid=cookie-secret",
  authorization: "Bearer auth-secret",
  extra: { token: "tok-secret", note: "drop me" },
});

test("sanitizeFixture keeps only mapped fields and strips every sensitive value", () => {
  const first = sanitizeFixture("douyin", RAW_WITH_SECRETS);
  const second = sanitizeFixture("douyin", RAW_WITH_SECRETS);
  assert.equal(first.json, second.json, "sanitization must be deterministic");
  assert.equal(first.replacements, second.replacements);

  for (const secret of [
    "cookie-secret",
    "auth-secret",
    "tok-secret",
    "creator@example.com",
    "13800138000",
    "drop me",
    "follower_count ",
  ]) {
    assert.ok(!first.json.includes(secret), `leaked ${secret}`);
  }

  const parsed = JSON.parse(first.json) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsed).sort(), ["metrics", "stats", "user"]);
  assert.deepEqual(parsed.stats, { follower_count: 1234 });
  assert.deepEqual(parsed.metrics, { play_count_7d: 5678 });
  const nickname = (parsed.user as { nickname: string }).nickname;
  assert.ok(nickname.includes("<redacted:1>"));
  assert.ok(nickname.includes("<redacted:2>"));
  assert.equal(first.replacements, 3);
});

test("sanitizeFixture replaces a plain account name with the stable placeholder", () => {
  const raw = JSON.stringify({
    user: { nickname: "豆豆创作者" },
    stats: { follower_count: 10 },
    metrics: { play_count_7d: 20 },
    session: "must-be-dropped",
  });
  const { json } = sanitizeFixture("douyin", raw);
  assert.deepEqual(JSON.parse(json), {
    user: { nickname: "<account>" },
    stats: { follower_count: 10 },
    metrics: { play_count_7d: 20 },
  });
});

test("sanitizeFixture rejects invalid JSON and bad mapped values without echoing the raw body", () => {
  const raw = '{"user":{"nickname":"secret@example.com"},"broken';
  assert.throws(
    () => sanitizeFixture("douyin", raw),
    (error: unknown) => {
      assert.ok(error instanceof FixtureRecorderError);
      assert.ok(!error.message.includes("secret@example.com"));
      assert.ok(!error.message.includes("broken"));
      return true;
    },
  );

  const badCounts = JSON.stringify({
    user: { nickname: "豆豆" },
    stats: { follower_count: "many" },
    metrics: { play_count_7d: 20 },
  });
  assert.throws(
    () => sanitizeFixture("douyin", badCounts),
    (error: unknown) => error instanceof FixtureRecorderError,
  );
});

test("recordFixture is disabled by default and writes nothing", async () => {
  const parent = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-fixtures-"));
  const outputDir = path.join(parent, "off");
  const result = await recordFixture({
    platform: "douyin",
    raw: RAW_WITH_SECRETS,
    capturedAt: CAPTURED_AT,
    outputDir,
    enabled: false,
  });
  assert.equal(result, null);
  assert.equal(fs.existsSync(outputDir), false);
});

test("recordFixture writes a deterministic 0o600 file atomically with no temp residue", async () => {
  const outputDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-fixtures-"));
  const options = {
    platform: "douyin" as const,
    raw: RAW_WITH_SECRETS,
    capturedAt: CAPTURED_AT,
    outputDir,
    enabled: true,
  };

  const firstPath = await recordFixture(options);
  const secondPath = await recordFixture(options);
  assert.equal(firstPath, secondPath);
  assert.equal(path.basename(firstPath!), "mediadesk-douyin-2026-12-06T00-00-00-000Z.json");

  const entries = await fsp.readdir(outputDir);
  assert.deepEqual(entries, [path.basename(firstPath!)], "temp file must be renamed away");

  const stat = await fsp.stat(firstPath!);
  if (process.platform !== "win32") {
    assert.equal(stat.mode & 0o777, 0o600);
  }

  const content = await fsp.readFile(firstPath!, "utf8");
  assert.ok(!content.includes("cookie-secret"));
  assert.ok(!content.includes("creator@example.com"));
  assert.deepEqual(JSON.parse(content), JSON.parse(sanitizeFixture("douyin", RAW_WITH_SECRETS).json));
});

test("recordFixture surfaces bad JSON as FixtureRecorderError without writing a file", async () => {
  const outputDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-fixtures-"));
  await assert.rejects(
    recordFixture({
      platform: "douyin",
      raw: '{"broken": "secret@example.com"',
      capturedAt: CAPTURED_AT,
      outputDir,
      enabled: true,
    }),
    (error: unknown) => {
      assert.ok(error instanceof FixtureRecorderError);
      assert.ok(!error.message.includes("secret@example.com"));
      return true;
    },
  );
  assert.deepEqual(await fsp.readdir(outputDir), []);
});
