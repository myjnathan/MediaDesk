import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {buildNarrationTrack, narrate, parsePcmWave} from "../apps/desktop/src/main/narration.ts";

const RATE = 22050;

function pcmWithSamples(samples: number, amplitude = 1200): Buffer {
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(i % 2 === 0 ? amplitude : -amplitude, i * 2);
  }
  return pcm;
}

function pcmOfSeconds(seconds: number, amplitude = 1200): Buffer {
  return pcmWithSamples(Math.round(seconds * RATE), amplitude);
}

interface WavOverrides {
  format?: number;
  channels?: number;
  rate?: number;
  bits?: number;
  riff?: string;
  wave?: string;
  truncate?: number;
}

function wavFile(pcm: Buffer, overrides: WavOverrides = {}): Buffer {
  const format = overrides.format ?? 1;
  const channels = overrides.channels ?? 1;
  const rate = overrides.rate ?? RATE;
  const bits = overrides.bits ?? 16;
  const blockAlign = (bits / 8) * channels;
  const header = Buffer.alloc(44);
  header.write(overrides.riff ?? "RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write(overrides.wave ?? "WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(format, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  const wave = Buffer.concat([header, pcm]);
  return overrides.truncate === undefined ? wave : wave.subarray(0, wave.length - overrides.truncate);
}

function capturedError(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof Error, "expected an Error instance");
    return error;
  }
  assert.fail("expected function to throw");
}

function assertChineseError(fn: () => unknown, pattern: RegExp): void {
  const error = capturedError(fn);
  assert.match(error.message, pattern);
  assert.match(error.message, /[一-鿿]/);
}

test("B04-01: buildNarrationTrack emits valid deterministic uniform-slot WAV and exact timeline", () => {
  const firstWave = wavFile(pcmOfSeconds(1));
  const secondWave = wavFile(pcmOfSeconds(4.1));
  const thirdWave = wavFile(pcmWithSamples(RATE + 2500));
  const first = parsePcmWave(firstWave);
  const second = parsePcmWave(secondWave);
  const third = parsePcmWave(thirdWave);
  assert.ok(first.equals(firstWave.subarray(44)));
  assert.ok(second.equals(secondWave.subarray(44)));
  assert.ok(third.equals(thirdWave.subarray(44)));

  const track = buildNarrationTrack([first, second, third]);
  // max clip 4.1s -> ceil(4.1 + 0.25) = 5s uniform slots
  assert.equal(track.seconds, 5);
  assert.deepEqual(track.segments, [
    {index: 0, startSec: 0, endSec: 5, durationSec: 5},
    {index: 1, startSec: 5, endSec: 10, durationSec: 5},
    {index: 2, startSec: 10, endSec: 15, durationSec: 5},
  ]);

  const slotBytes = 5 * RATE * 2;
  assert.equal(track.wave.length, 44 + slotBytes * 3);
  assert.equal(track.wave.toString("ascii", 0, 4), "RIFF");
  assert.equal(track.wave.readUInt32LE(4), track.wave.length - 8);
  assert.equal(track.wave.toString("ascii", 8, 12), "WAVE");
  assert.equal(track.wave.toString("ascii", 12, 16), "fmt ");
  assert.equal(track.wave.readUInt32LE(16), 16);
  assert.equal(track.wave.readUInt16LE(20), 1);
  assert.equal(track.wave.readUInt16LE(22), 1);
  assert.equal(track.wave.readUInt32LE(24), RATE);
  assert.equal(track.wave.readUInt32LE(28), RATE * 2);
  assert.equal(track.wave.readUInt16LE(32), 2);
  assert.equal(track.wave.readUInt16LE(34), 16);
  assert.equal(track.wave.toString("ascii", 36, 40), "data");
  assert.equal(track.wave.readUInt32LE(40), slotBytes * 3);

  [first, second, third].forEach((clip, index) => {
    const offset = 44 + slotBytes * index;
    assert.ok(track.wave.subarray(offset, offset + clip.length).equals(clip));
    assert.ok(track.wave.subarray(offset + clip.length, offset + slotBytes).every((byte) => byte === 0));
  });

  assert.ok(parsePcmWave(track.wave).equals(track.wave.subarray(44)));
  const again = buildNarrationTrack([first, second, third]);
  assert.deepEqual(again, track);
  assert.ok(again.wave.equals(track.wave));
});

test("B04-01: buildNarrationTrack keeps a 3-second minimum slot for short clips", () => {
  const clip = parsePcmWave(wavFile(pcmOfSeconds(0.6)));
  const track = buildNarrationTrack([clip, clip]);
  assert.equal(track.seconds, 3);
  assert.deepEqual(track.segments, [
    {index: 0, startSec: 0, endSec: 3, durationSec: 3},
    {index: 1, startSec: 3, endSec: 6, durationSec: 3},
  ]);
  assert.equal(track.wave.length, 44 + 3 * RATE * 2 * 2);
  assert.equal(track.wave.readUInt32LE(40), 3 * RATE * 2 * 2);
});

test("B04-02: parsePcmWave rejects malformed and malformed-header WAVs in Chinese", () => {
  assertChineseError(() => parsePcmWave(Buffer.alloc(0)), /音频|格式/);
  assertChineseError(() => parsePcmWave(Buffer.from("RIFF")), /音频|格式/);
  assertChineseError(() => parsePcmWave(Buffer.from("not a wave file at all")), /音频|格式/);
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {riff: "RIFX"})),
    /音频|RIFF/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {wave: "AVI "})),
    /音频|WAVE/,
  );
});

test("B04-02: parsePcmWave rejects truncated WAVs and data lengths", () => {
  const valid = wavFile(pcmOfSeconds(1));
  assertChineseError(
    () => parsePcmWave(valid.subarray(0, valid.length - 200)),
    /截断/,
  );
  assertChineseError(
    () => parsePcmWave(valid.subarray(0, 44)),
    /截断/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmWithSamples(RATE).subarray(0, RATE * 2 - 1))),
    /长度无效/,
  );
});

test("B04-02: parsePcmWave rejects wrong sample rate, stereo, and wrong bit depth", () => {
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {rate: 44100})),
    /采样率/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {channels: 2})),
    /单声道/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {bits: 8})),
    /16 位|采样/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1), {format: 3})),
    /PCM/,
  );
});

test("B04-02: parsePcmWave rejects silent, too-short, and oversized WAVs", () => {
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1, 0))),
    /静音/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(1, 200))),
    /静音/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(0.25))),
    /过短|0\.5/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(pcmOfSeconds(0.5))),
    /过短|0\.5/,
  );
  assertChineseError(
    () => parsePcmWave(wavFile(Buffer.alloc(30 * RATE * 2))),
    /30 秒|过长|超过/,
  );
  assertChineseError(
    () => buildNarrationTrack([]),
    /配音片段/,
  );
});

test("B04-03: changing one segment length recomputes seconds and timeline offsets", () => {
  const firstPcm = pcmOfSeconds(1);
  const secondPcm = pcmOfSeconds(1.2);
  const thirdPcm = pcmOfSeconds(0.8);
  const first = parsePcmWave(wavFile(firstPcm));
  const second = parsePcmWave(wavFile(secondPcm));
  const third = parsePcmWave(wavFile(thirdPcm));

  const original = buildNarrationTrack([first, second, third]);
  assert.equal(original.seconds, 3);
  assert.deepEqual(original.segments.map((segment) => segment.startSec), [0, 3, 6]);

  const slowerSecond = parsePcmWave(wavFile(pcmOfSeconds(5.5)));
  const updated = buildNarrationTrack([first, slowerSecond, third]);
  // max clip 5.5s -> ceil(5.5 + 0.25) = 6s
  assert.equal(updated.seconds, 6);
  assert.deepEqual(updated.segments, [
    {index: 0, startSec: 0, endSec: 6, durationSec: 6},
    {index: 1, startSec: 6, endSec: 12, durationSec: 6},
    {index: 2, startSec: 12, endSec: 18, durationSec: 6},
  ]);
  const slotBytes = 6 * RATE * 2;
  assert.equal(updated.wave.length, 44 + slotBytes * 3);
  assert.equal(updated.wave.readUInt32LE(40), slotBytes * 3);

  // Unchanged clips keep identical bytes at their new offsets.
  assert.ok(updated.wave.subarray(44, 44 + firstPcm.length).equals(firstPcm));
  const thirdOffset = 44 + slotBytes * 2;
  assert.ok(updated.wave.subarray(thirdOffset, thirdOffset + thirdPcm.length).equals(thirdPcm));
  const secondOffset = 44 + slotBytes;
  assert.ok(updated.wave.subarray(secondOffset, secondOffset + slowerSecond.length).equals(slowerSecond));
  assert.ok(updated.wave.subarray(secondOffset + slowerSecond.length, secondOffset + slotBytes).every((byte) => byte === 0));

  const shortened = buildNarrationTrack([first, parsePcmWave(wavFile(pcmOfSeconds(3.8))), third]);
  // max clip 3.8s -> ceil(3.8 + 0.25) = 5s
  assert.equal(shortened.seconds, 5);
  assert.deepEqual(shortened.segments.map((segment) => [segment.startSec, segment.endSec]), [
    [0, 5],
    [5, 10],
    [10, 15],
  ]);
  assert.equal(shortened.wave.length, 44 + 5 * RATE * 2 * 3);
  assert.equal(shortened.wave.readUInt32LE(40), 5 * RATE * 2 * 3);
});

test("narrate rejects blank lines without leaving temp .speech-* directories", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-narration-"));
  try {
    await assert.rejects(narrate(folder, []), /配音文稿/);
    await assert.rejects(narrate(folder, ["第一段", "   "]), /配音文稿/);
    await assert.rejects(narrate(folder, ["第一段", ""]), /配音文稿/);
    assert.deepEqual(await fs.readdir(folder), []);
  } finally {
    await fs.rm(folder, {recursive: true, force: true});
  }
});
