import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {
  NarrationError, buildNarrationSubtitles, narrate, parsePcmWave, segmentAudio,
  type SegmentSynthesizer,
} from "../apps/desktop/src/main/narration.ts";
import {SPEECH_SPEEDS, type SpeechSpeed} from "../apps/desktop/src/shared/voice.ts";
import {saveWork} from "../apps/desktop/src/main/works.ts";
import {prepare} from "../apps/desktop/src/main/story-delivery.ts";

const RATE = 22050;
const BYTES_PER_SECOND = RATE * 2;
const LINES = [
  "2026年，AI节省了3小时。",
  "等等，这2款AI工具真的都适合新手吗？",
  "先试30秒，OK再继续。",
];
const EDITED_LINES = [
  LINES[0]!,
  "等等，这2款AI工具真的都适合新手吗？请记住。",
  LINES[2]!,
];
const DURATIONS: Record<string, number> = {
  [`${LINES[0]}@205`]: 2.9,
  [`${LINES[1]}@205`]: 3.4,
  [`${LINES[2]}@205`]: 2.4,
  [`${EDITED_LINES[1]}@170`]: 4.8,
  [`${EDITED_LINES[1]}@205`]: 3.8,
  [`${LINES[0]}@170`]: 3.3,
  [`${LINES[2]}@170`]: 2.8,
};

function wavFromPcm(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function pcmOfSeconds(seconds: number): Buffer {
  const samples = Math.round(seconds * RATE);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(i % 2 === 0 ? 1200 : -1200, i * 2);
  return pcm;
}

function fakeSynth(calls: Array<{text: string; rate: number; voice: string}>): SegmentSynthesizer {
  return async ({text, rate, voice}) => {
    calls.push({text, rate, voice});
    const seconds = DURATIONS[`${text}@${rate}`];
    if (seconds === undefined) throw new Error(`unexpected synth ${text}@${rate}`);
    return wavFromPcm(pcmOfSeconds(seconds));
  };
}

function timecode(seconds: number): string {
  const total = Math.round(seconds * 1000);
  const pad = (value: number, width: number) => String(value).padStart(width, "0");
  return `${pad(Math.floor(total / 3600000), 2)}:${pad(Math.floor(total / 60000) % 60, 2)}:${pad(Math.floor(total / 1000) % 60, 2)},${pad(total % 1000, 3)}`;
}

function srtCues(srt: string) {
  return srt.trim().split("\n\n").map((block) => {
    const [number, times, text] = block.split("\n");
    return {number: Number(number), times, text};
  });
}

function digest(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function tempFolder(t: TestContext, prefix: string): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(folder, {recursive: true, force: true}));
  return folder;
}

async function assertNarrationError(
  promise: Promise<unknown>,
  expected: {segment: number; reason: NarrationError["reason"]; pattern: RegExp},
): Promise<NarrationError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof NarrationError, `expected NarrationError, got ${String(error)}`);
    assert.equal(error.segment, expected.segment);
    assert.equal(error.reason, expected.reason);
    assert.match(error.message, expected.pattern);
    return error;
  }
  assert.fail("expected narration to reject");
}

test("B04-01: two speeds produce valid uniform track whose SRT cues equal segment timeline", async (t) => {
  const folder = await tempFolder(t, "b04-track-");
  const calls: Array<{text: string; rate: number; voice: string}> = [];
  const first = await narrate(folder, LINES, {
    speeds: ["standard", "standard", "standard"],
    synth: fakeSynth(calls),
    timeoutMs: 500,
  });
  assert.deepEqual(calls.map(call => call.rate), [205, 205, 205]);
  assert.ok(calls.every(call => call.voice === "Tingting"));
  assert.equal(SPEECH_SPEEDS.standard.rate, 205);
  assert.equal(SPEECH_SPEEDS.slow.rate, 170);
  assert.equal(first.voice, "Tingting");
  assert.equal(first.seconds, 3.48);
  assert.equal(first.totalSeconds, 8.92);
  assert.deepEqual(first.reused, []);
  assert.deepEqual(first.synthesized, [0, 1, 2]);
  assert.deepEqual(first.segments.map(segment => [segment.startSec, segment.endSec]), [[0, 2.96], [2.96, 6.44], [6.44, 8.92]]);
  assert.deepEqual(first.segments.map(segment => Number(segment.clipSeconds.toFixed(3))), [2.9, 3.4, 2.4]);
  for (let i = 0; i < first.segments.length; i++) {
    assert.equal(first.segments[i]!.index, i);
    assert.equal(first.segments[i]!.durationSec, [2.96, 3.48, 2.48][i]);
    if (i > 0) assert.equal(first.segments[i]!.startSec, first.segments[i - 1]!.endSec);
    assert.ok(first.segments[i]!.clipSeconds <= first.segments[i]!.durationSec);
  }
  const cues = srtCues(first.subtitles);
  assert.equal(cues.length, 3);
  first.segments.forEach((segment, i) => {
    assert.equal(cues[i]!.number, i + 1);
    assert.equal(cues[i]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    assert.equal(cues[i]!.text, LINES[i]);
  });
  const pcm = parsePcmWave(first.wave);
  assert.equal(pcm.length, first.totalSeconds * BYTES_PER_SECOND);
  first.segments.forEach((segment, i) => {
    const slot = 44 + Math.round(segment.startSec * BYTES_PER_SECOND);
    const slotEnd = 44 + Math.round(segment.endSec * BYTES_PER_SECOND);
    const clipBytes = Math.round(segment.clipSeconds * BYTES_PER_SECOND);
    assert.ok(clipBytes < slotEnd - slot, "clip must not overflow into next segment");
    assert.equal(digest(first.wave.subarray(slot, slot + clipBytes)), segment.digest);
    assert.ok(first.wave.subarray(slot + clipBytes, slotEnd).every(byte => byte === 0));
  });
  const entries = await fs.readdir(folder);
  assert.ok(entries.every(name => !name.startsWith(".speech-")), "temporary speech folders must be cleaned");
  assert.ok(entries.includes(".voice-cache"));
});

test("B04-01: editing and slowing segment two reuses segments one and three", async (t) => {
  const folder = await tempFolder(t, "b04-reuse-");
  const first = await narrate(folder, LINES, {
    speeds: ["standard", "standard", "standard"],
    synth: fakeSynth([]),
    timeoutMs: 500,
  });
  const calls: Array<{text: string; rate: number; voice: string}> = [];
  const second = await narrate(folder, EDITED_LINES, {
    speeds: ["standard", "slow", "standard"] satisfies SpeechSpeed[],
    synth: fakeSynth(calls),
    timeoutMs: 500,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {text: EDITED_LINES[1], rate: 170, voice: "Tingting"});
  assert.deepEqual(second.reused, [0, 2]);
  assert.deepEqual(second.synthesized, [1]);
  assert.equal(second.seconds, 4.88);
  assert.equal(second.totalSeconds, 10.32);
  assert.deepEqual(second.segments.map(segment => [segment.startSec, segment.endSec]), [[0, 2.96], [2.96, 7.84], [7.84, 10.32]]);
  assert.equal(second.segments[0]!.digest, first.segments[0]!.digest);
  assert.equal(second.segments[2]!.digest, first.segments[2]!.digest);
  assert.notEqual(second.segments[1]!.digest, first.segments[1]!.digest);
  assert.equal(second.segments[1]!.speed, "slow");
  assert.equal(second.segments[0]!.speed, "standard");
  const cues = srtCues(second.subtitles);
  second.segments.forEach((segment, i) => {
    assert.equal(cues[i]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    if (i > 0) assert.equal(segment.startSec, second.segments[i - 1]!.endSec);
  });
  assert.equal(cues[2]!.times, "00:00:07,840 --> 00:00:10,320");
  parsePcmWave(second.wave);
  // Unchanged clips moved to new offsets with identical PCM bytes.
  [0, 2].forEach((index) => {
    const oldOffset = 44 + Math.round(first.segments[index]!.startSec * BYTES_PER_SECOND);
    const oldLength = Math.round(first.segments[index]!.clipSeconds * BYTES_PER_SECOND);
    const newOffset = 44 + Math.round(second.segments[index]!.startSec * BYTES_PER_SECOND);
    const newLength = Math.round(second.segments[index]!.clipSeconds * BYTES_PER_SECOND);
    const rebuilt = second.wave.subarray(newOffset, newOffset + newLength);
    assert.equal(rebuilt.length, oldLength);
    assert.equal(digest(rebuilt), first.segments[index]!.digest);
  });
});

test("B04-02: timeout keeps earlier clips and names the affected segment", async (t) => {
  const folder = await tempFolder(t, "b04-timeout-");
  const first = await narrate(folder, LINES, {synth: fakeSynth([]), timeoutMs: 500});
  const calls: Array<{text: string; rate: number; voice: string}> = [];
  const hanging: SegmentSynthesizer = ({text, rate, voice}) => {
    calls.push({text, rate, voice});
    return new Promise<Buffer>(() => undefined);
  };
  await assertNarrationError(
    narrate(folder, EDITED_LINES, {speeds: ["standard", "slow", "standard"], synth: hanging, timeoutMs: 25}),
    {segment: 1, reason: "timeout", pattern: /第 2 段.*超时.*保留已有音轨/},
  );
  assert.equal(calls.length, 1, "cached segments must not invoke the synthesizer");
  const leftovers = (await fs.readdir(folder)).filter(name => name.startsWith(".speech-"));
  assert.deepEqual(leftovers, []);
  const recoveredCalls: Array<{text: string; rate: number; voice: string}> = [];
  const recovered = await narrate(folder, EDITED_LINES, {
    speeds: ["standard", "slow", "standard"],
    synth: fakeSynth(recoveredCalls),
    timeoutMs: 500,
  });
  assert.equal(recoveredCalls.length, 1);
  assert.deepEqual(recovered.reused, [0, 2]);
  assert.deepEqual(recovered.synthesized, [1]);
  assert.equal(recovered.segments[0]!.digest, first.segments[0]!.digest);
  assert.equal(recovered.segments[2]!.digest, first.segments[2]!.digest);
});

test("B04-02: offline synthesis fails per segment without wiping cached audio", async (t) => {
  const folder = await tempFolder(t, "b04-offline-");
  const first = await narrate(folder, LINES, {synth: fakeSynth([]), timeoutMs: 500});
  const offline: SegmentSynthesizer = async ({text, rate, voice}) => {
    assert.equal(rate, 205);
    assert.equal(voice, "Tingting");
    throw new Error("spawn /usr/bin/say ENOENT");
  };
  await assertNarrationError(
    narrate(folder, [LINES[0]!, "离线时改写的第2段。", LINES[2]!], {speeds: ["standard", "slow", "standard"], synth: offline, timeoutMs: 500}),
    {segment: 1, reason: "offline", pattern: /第 2 段.*离线.*保留已有音轨/},
  );
  const again = await narrate(folder, LINES, {synth: fakeSynth([]), timeoutMs: 500});
  assert.deepEqual(again.reused, [0, 1, 2]);
  assert.deepEqual(again.synthesized, []);
  assert.deepEqual(again.segments.map(segment => segment.digest), first.segments.map(segment => segment.digest));
});

test("B04-02: subtitle overflow reports the offending segment and keeps earlier clips", async (t) => {
  const folder = await tempFolder(t, "b04-bounds-");
  const first = await narrate(folder, LINES, {synth: fakeSynth([]), timeoutMs: 500});
  const tooLong = Buffer.concat([pcmOfSeconds(30), Buffer.alloc(0)]);
  const overflow: SegmentSynthesizer = async () => wavFromPcm(tooLong);
  await assertNarrationError(
    narrate(folder, EDITED_LINES, {speeds: ["standard", "slow", "standard"], synth: overflow, timeoutMs: 500}),
    {segment: 1, reason: "subtitle-bounds", pattern: /第 2 段字幕越界.*保留已有音轨/},
  );
  const again = await narrate(folder, LINES, {synth: fakeSynth([]), timeoutMs: 500});
  assert.deepEqual(again.reused, [0, 1, 2]);
  assert.equal(again.segments[0]!.digest, first.segments[0]!.digest);

  const segments = [
    {index: 0, startSec: 0, endSec: 5},
    {index: 1, startSec: 4, endSec: 9},
    {index: 2, startSec: 9, endSec: 12},
  ];
  assert.throws(
    () => buildNarrationSubtitles(LINES, segments, 12),
    (error: unknown) => error instanceof NarrationError && error.segment === 1 && error.reason === "subtitle-bounds" && /第 2 段字幕越界/.test(error.message),
  );
  assert.throws(
    () => buildNarrationSubtitles(LINES, [
      {index: 0, startSec: 0, endSec: 5},
      {index: 1, startSec: 5, endSec: 8},
      {index: 2, startSec: 8, endSec: 13},
    ], 12),
    (error: unknown) => error instanceof NarrationError && error.segment === 2 && error.reason === "subtitle-bounds" && /第 3 段字幕越界/.test(error.message),
  );
});

test("B04-04: unauthorized voice is rejected and per-segment audition caches and forces", async (t) => {
  const folder = await tempFolder(t, "b04-voice-");
  const calls: Array<{text: string; rate: number; voice: string}> = [];
  await assert.rejects(
    narrate(folder, LINES, {voice: "Unlicensed", synth: fakeSynth(calls), timeoutMs: 500}),
    /音色未获授权/,
  );
  assert.equal(calls.length, 0);
  await assert.rejects(segmentAudio(folder, LINES[0]!, 0, {voice: "Unlicensed", synth: fakeSynth(calls)}), /音色未获授权/);
  assert.equal(calls.length, 0);

  const first = await segmentAudio(folder, EDITED_LINES[1]!, 1, {speed: "slow", synth: fakeSynth(calls), timeoutMs: 500});
  assert.equal(first.reused, false);
  assert.equal(first.speed, "slow");
  assert.equal(Math.round(first.durationSec * 10) / 10, 4.8);
  assert.equal(parsePcmWave(first.wave).length, Math.round(4.8 * RATE) * 2);
  assert.deepEqual(calls.map(call => call.rate), [170]);
  const second = await segmentAudio(folder, EDITED_LINES[1]!, 1, {speed: "slow", synth: fakeSynth(calls), timeoutMs: 500});
  assert.equal(second.reused, true);
  assert.ok(second.wave.equals(first.wave));
  assert.equal(calls.length, 1);
  const forced = await segmentAudio(folder, EDITED_LINES[1]!, 1, {speed: "slow", synth: fakeSynth(calls), timeoutMs: 500, force: true});
  assert.equal(forced.reused, false);
  assert.equal(calls.length, 2);
  assert.ok(forced.wave.equals(first.wave));
});

test("B04-02: failed voice update keeps the existing delivery directory untouched", async (t) => {
  const dataDir = await tempFolder(t, "b04-delivery-");
  const page = (marker: number) => {
    const bytes = Buffer.alloc(96, marker);
    Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
    bytes.writeUInt32BE(1080, 16);
    bytes.writeUInt32BE(1440, 20);
    return bytes;
  };
  const pages = [0x11, 0x22, 0x33, 0x44].map(page);
  const text = "第一段数字2026\n第二段英文AI工具\n第三段停顿后继续\n第四段收尾";
  const saved = await saveWork(dataDir, "配音更新测试", text, new Map(pages.map((bytes, index) => [
    index === 0 ? "01-封面.png" : `0${index + 1}-图文.png`, bytes,
  ])));
  const folder = saved.directory;
  const destination = path.join(folder, "中文配音");
  await fs.mkdir(destination, {mode: 0o700});
  const manifest = {
    voice: "Tingting", speeds: ["standard", "standard", "standard", "standard"], seconds: 3,
    audioSha256: "0".repeat(64),
    segments: [0, 1, 2, 3].map(index => ({
      index, startSec: index * 3, endSec: (index + 1) * 3, durationSec: 3, clipSeconds: 1.5,
      speed: "standard", digest: "1".repeat(64),
    })),
  };
  await fs.writeFile(path.join(destination, "旁白.json"), JSON.stringify(manifest), {mode: 0o600});
  await fs.writeFile(path.join(destination, "旁白.wav"), "old-audio", {mode: 0o600});
  const oldFiles = (await fs.readdir(destination)).sort();
  const synth: SegmentSynthesizer = async ({text: line, rate}) => {
    if (line === "第一段数字2026" && rate === 170) return wavFromPcm(pcmOfSeconds(1.2));
    throw new Error("offline");
  };
  await assertNarrationError(
    prepare(folder, "voice", false, {speeds: ["slow", "slow", "slow", "slow"], synth, timeoutMs: 500}),
    {segment: 1, reason: "offline", pattern: /第 2 段.*离线.*保留已有音轨/},
  );
  assert.deepEqual((await fs.readdir(destination)).sort(), oldFiles);
  assert.equal(await fs.readFile(path.join(destination, "旁白.wav"), "utf8"), "old-audio");
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(destination, "旁白.json"), "utf8")).speeds, manifest.speeds);
  assert.deepEqual((await fs.readdir(folder)).filter(name => name.startsWith(".prepare-")), []);
});

const realSayAvailable = process.platform === "darwin" && existsSync("/usr/bin/say");

test("B04 macOS real say: three-part script, two speeds, subtitle match and single-segment re-synthesis", {
  skip: realSayAvailable ? false : "仅在搭载 /usr/bin/say 的 macOS 上运行（其他平台已明示跳过）",
}, async (t) => {
  const folder = await tempFolder(t, "b04-real-say-");
  const first = await narrate(folder, LINES, {
    speeds: ["standard", "standard", "standard"],
    timeoutMs: 30000,
  });
  assert.equal(first.seconds, Math.max(...first.segments.map(segment => segment.durationSec)));
  assert.ok(Math.abs(first.totalSeconds - first.segments.reduce((sum, segment) => sum + segment.durationSec, 0)) < 1e-9,
    "total duration must equal the sum of per-segment slots");
  assert.equal(first.segments.length, 3);
  parsePcmWave(first.wave);
  const cues = srtCues(first.subtitles);
  first.segments.forEach((segment, i) => {
    assert.ok(segment.clipSeconds > 0.5 && segment.clipSeconds < 30);
    const pad = segment.durationSec - segment.clipSeconds;
    assert.ok(pad >= 0.05 - 1e-6 && pad <= 0.15 + 1e-6, `segment ${i + 1} padding ${pad}`);
    assert.equal(cues[i]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    if (i > 0) assert.equal(segment.startSec, first.segments[i - 1]!.endSec);
  });
  const second = await narrate(folder, EDITED_LINES, {
    speeds: ["standard", "slow", "standard"],
    timeoutMs: 30000,
  });
  assert.deepEqual(second.reused, [0, 2]);
  assert.deepEqual(second.synthesized, [1]);
  assert.equal(second.segments[0]!.digest, first.segments[0]!.digest);
  assert.equal(second.segments[2]!.digest, first.segments[2]!.digest);
  assert.notEqual(second.segments[1]!.digest, first.segments[1]!.digest);
  assert.ok(second.segments[1]!.clipSeconds > first.segments[1]!.clipSeconds, "slow speed should lengthen segment 2");
  const secondCues = srtCues(second.subtitles);
  second.segments.forEach((segment, i) => {
    assert.equal(secondCues[i]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    if (i > 0) assert.equal(segment.startSec, second.segments[i - 1]!.endSec);
  });
  parsePcmWave(second.wave);
  const leftovers = (await fs.readdir(folder)).filter(name => name.startsWith(".speech-"));
  assert.deepEqual(leftovers, []);
});
