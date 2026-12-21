import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {fileURLToPath} from "node:url";
import {deflateSync} from "node:zlib";
import {NarrationError, narrate, parsePcmWave, type SegmentSynthesizer} from "../apps/desktop/src/main/narration.ts";
import {prepare, scriptLines} from "../apps/desktop/src/main/story-delivery.ts";
import {saveWork, workHandlers} from "../apps/desktop/src/main/works.ts";
import {videoAvailable} from "../apps/desktop/src/main/video-encoder.ts";
import type {DesktopIpcDependencies} from "../apps/desktop/src/main/ipc-types.ts";
import {voiceLines} from "../apps/desktop/src/renderer-react/story/voice-lines.ts";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const RATE = 22050;
const BPS = RATE * 2;

function wavFromPcm(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii"); h.writeUInt32LE(pcm.length + 36, 4);
  h.write("WAVEfmt ", 8, "ascii"); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(BPS, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii"); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
function tone(seconds: number): Buffer {
  const n = Math.round(seconds * RATE), pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(i % 2 === 0 ? 1200 : -1200, i * 2);
  return pcm;
}
function tableSynth(table: Record<string, number>, calls?: string[]): SegmentSynthesizer {
  return async ({text, rate}) => {
    calls?.push(`${text}@${rate}`);
    const sec = table[`${text}@${rate}`];
    if (sec === undefined) throw Error(`unexpected synth ${text}@${rate}`);
    return wavFromPcm(tone(sec));
  };
}
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function timecode(seconds: number): string {
  const total = Math.round(seconds * 1000);
  const pad = (v: number, w: number) => String(v).padStart(w, "0");
  return `${pad(Math.floor(total / 3600000), 2)}:${pad(Math.floor(total / 60000) % 60, 2)}:${pad(Math.floor(total / 1000) % 60, 2)},${pad(total % 1000, 3)}`;
}
function srtCues(srt: string) {
  return srt.trim().split("\n\n").map(block => {
    const [number, times, text] = block.split("\n");
    return {number: Number(number), times, text};
  });
}
async function temp(t: TestContext, prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function pngPage(seed: number): Buffer {
  const width = 1080, height = 1440, stride = width * 3 + 1;
  const row = Buffer.alloc(stride);
  row[0] = 0;
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = 40 + seed * 30;
    row[2 + x * 3] = 90 + seed * 20;
    row[3 + x * 3] = 120 + seed * 15;
  }
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) row.copy(raw, y * stride);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function headerPage(marker: number): Buffer {
  const bytes = Buffer.alloc(96, marker);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
  bytes.writeUInt32BE(1080, 16); bytes.writeUInt32BE(1440, 20);
  return bytes;
}
function pageMap(pages: Buffer[]) {
  return new Map(pages.map((bytes, i) => [i === 0 ? "01-封面.png" : `0${i + 1}-图文.png`, bytes]));
}
function probeVideo(file: string) {
  const result = spawnSync("/opt/homebrew/bin/ffprobe", ["-v", "error", "-count_frames", "-show_entries",
    "stream=codec_name,codec_type,nb_read_frames,r_frame_rate", "-of", "json", file], {encoding: "utf8"});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {streams: Array<{codec_name: string; codec_type: string; nb_read_frames: string; r_frame_rate: string}>};
}

const LINES4 = ["第一段测试文案。", "第二段测试文案。", "第三段测试文案。", "第四段测试文案。"];
const TABLE: Record<string, number> = {
  [`${LINES4[0]}@205`]: 2.2, [`${LINES4[1]}@205`]: 1.2, [`${LINES4[2]}@205`]: 3.0, [`${LINES4[3]}@205`]: 2.6,
};

test("rework-1: narration cuts and SRT follow each segment's actual audio length", async (t) => {
  const folder = await temp(t, "rework-timeline-");
  const calls: string[] = [];
  const first = await narrate(folder, LINES4, {speeds: ["standard", "standard", "standard", "standard"], synth: tableSynth(TABLE, calls), timeoutMs: 500});
  assert.equal(calls.length, 4);
  assert.equal(first.segments.length, 4);
  assert.equal(first.totalSeconds, first.segments.reduce((sum, segment) => sum + segment.durationSec, 0));
  assert.ok(Math.abs(first.seconds - Math.max(...first.segments.map(segment => segment.durationSec))) < 1e-9);
  const cues = srtCues(first.subtitles);
  const pcm = parsePcmWave(first.wave);
  assert.equal(pcm.length, Math.round(first.totalSeconds * BPS));
  first.segments.forEach((segment, index) => {
    const pad = segment.durationSec - segment.clipSeconds;
    assert.ok(pad >= 0.05 - 1e-6 && pad <= 0.15 + 1e-6, `segment ${index + 1} padding ${pad}`);
    assert.ok(Math.abs(segment.durationSec * 25 - Math.round(segment.durationSec * 25)) < 1e-9, "cuts align to 25fps frames");
    assert.ok(Math.abs(segment.endSec - segment.startSec - segment.durationSec) < 1e-9);
    if (index > 0) assert.ok(Math.abs(segment.startSec - first.segments[index - 1]!.endSec) < 1e-9);
    const startByte = Math.round(segment.startSec * BPS), endByte = Math.round(segment.endSec * BPS);
    const clipBytes = Math.round(segment.clipSeconds * BPS);
    assert.equal(digest(pcm.subarray(startByte, startByte + clipBytes)), segment.digest);
    assert.ok(pcm.subarray(startByte + clipBytes, endByte).every(byte => byte === 0));
    assert.equal(cues[index]!.number, index + 1);
    assert.equal(cues[index]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    assert.equal(cues[index]!.text, LINES4[index]);
  });
  assert.ok(first.segments[1]!.durationSec < first.segments[2]!.durationSec, "short segment must not inherit the longest slot");
  assert.ok(first.segments[0]!.durationSec < first.segments[2]!.durationSec);

  const editedLines = [LINES4[0]!, "第二段被改写的文案。", LINES4[2]!, LINES4[3]!];
  const editedCalls: string[] = [];
  const second = await narrate(folder, editedLines, {
    speeds: ["standard", "slow", "standard", "standard"],
    synth: tableSynth({...TABLE, [`${editedLines[1]}@170`]: 3.7}, editedCalls),
    timeoutMs: 500,
  });
  assert.deepEqual(editedCalls, [`${editedLines[1]}@170`], "only the changed segment is synthesized");
  assert.deepEqual(second.reused, [0, 2, 3]);
  assert.deepEqual(second.synthesized, [1]);
  for (const index of [0, 2, 3]) {
    assert.ok(Math.abs(second.segments[index]!.durationSec - first.segments[index]!.durationSec) < 1e-9, `segment ${index + 1} must not be lengthened`);
    assert.equal(second.segments[index]!.digest, first.segments[index]!.digest);
  }
  const delta = second.segments[1]!.durationSec - first.segments[1]!.durationSec;
  assert.ok(delta > 0);
  assert.ok(Math.abs((second.totalSeconds - first.totalSeconds) - delta) < 1e-9, "only segment two's delta changes total length");
  assert.ok(Math.abs((second.segments[2]!.startSec - first.segments[2]!.startSec) - delta) < 1e-9);
  const secondCues = srtCues(second.subtitles);
  second.segments.forEach((segment, index) => {
    assert.equal(secondCues[index]!.times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
  });
});

test("rework-1: prepare voice encodes video frames with per-segment durations", async (t) => {
  if (!(await videoAvailable())) { t.skip("needs macOS ffmpeg/ffprobe"); return; }
  const dataDir = await temp(t, "rework-video-");
  const cacheDir = path.join(dataDir, ".voice-cache");
  const pages = [0, 1, 2, 3].map(pngPage);
  const editedLines = [LINES4[0]!, "第二段改稿文案。", LINES4[2]!, LINES4[3]!];
  const table = {...TABLE, [`${editedLines[1]}@170`]: 3.7};
  const cache = {...table};
  const workA = await saveWork(dataDir, "每段实长", LINES4.join("\n"), pageMap(pages));
  const workB = await saveWork(dataDir, "每段实长", editedLines.join("\n"), pageMap(pages));
  const callsA: string[] = [];
  const resA = await prepare(workA.directory, "voice", false, {speeds: ["standard", "standard", "standard", "standard"], synth: tableSynth(cache, callsA), cacheDir, timeoutMs: 1000});
  assert.equal(callsA.length, 4);
  assert.equal(resA.pageDurations?.length, 4);
  assert.deepEqual(resA.pageDurations, resA.segments?.map(segment => segment.durationSec));
  const manifestA = JSON.parse(await fs.readFile(path.join(workA.directory, "中文配音", "旁白.json"), "utf8"));
  assert.equal(manifestA.totalSeconds, resA.totalSeconds);
  assert.deepEqual(manifestA.segments.map((segment: {durationSec: number}) => segment.durationSec), resA.segments?.map(segment => segment.durationSec));
  const framesA = resA.segments!.reduce((sum, segment) => sum + Math.round(segment.durationSec * 25), 0);
  assert.equal(framesA, Math.round(resA.totalSeconds * 25));
  const videoA = probeVideo(path.join(workA.directory, "中文配音", "视频.mp4"));
  assert.equal(Number(videoA.streams.find(stream => stream.codec_type === "video")?.nb_read_frames), framesA);
  assert.equal(videoA.streams.find(stream => stream.codec_type === "audio")?.codec_name, "aac");
  const srtA = await fs.readFile(path.join(workA.directory, "中文配音", "字幕.srt"), "utf8");
  assert.equal(srtCues(srtA).length, 4);

  const callsB: string[] = [];
  const resB = await prepare(workB.directory, "voice", false, {speeds: ["standard", "slow", "standard", "standard"], synth: tableSynth(cache, callsB), cacheDir, timeoutMs: 1000});
  assert.deepEqual(callsB, [`${editedLines[1]}@170`], "unchanged segments reuse cached clips");
  for (const index of [0, 2, 3]) {
    assert.ok(Math.abs(resB.segments![index]!.durationSec - resA.segments![index]!.durationSec) < 1e-9, `segment ${index + 1} duration unchanged`);
  }
  const delta = resB.segments![1]!.durationSec - resA.segments![1]!.durationSec;
  assert.ok(delta > 0);
  assert.ok(Math.abs((resB.totalSeconds - resA.totalSeconds) - delta) < 1e-9);
  const framesB = resB.segments!.reduce((sum, segment) => sum + Math.round(segment.durationSec * 25), 0);
  const videoB = probeVideo(path.join(workB.directory, "中文配音", "视频.mp4"));
  assert.equal(Number(videoB.streams.find(stream => stream.codec_type === "video")?.nb_read_frames), framesB);
  assert.equal(framesB, Math.round(resB.totalSeconds * 25));
  const srtB = srtCues(await fs.readFile(path.join(workB.directory, "中文配音", "字幕.srt"), "utf8"));
  assert.equal(srtB.length, 4);
  assert.equal(srtB[3]!.times, `${timecode(resB.segments![3]!.startSec)} --> ${timecode(resB.segments![3]!.endSec)}`);
});

test("rework-4: prepare voice supports 3-segment scripts while keeping four pages", async (t) => {
  if (!(await videoAvailable())) { t.skip("needs macOS ffmpeg/ffprobe"); return; }
  const dataDir = await temp(t, "rework-three-");
  const pages = [0, 1, 2, 3].map(pngPage);
  const lines3 = ["三段一测试。", "三段二测试。", "三段三测试。"];
  const table = {[`${lines3[0]}@205`]: 0.6, [`${lines3[1]}@205`]: 0.7, [`${lines3[2]}@205`]: 0.6};
  const work = await saveWork(dataDir, "三段旁白", lines3.join("\n"), pageMap(pages));
  assert.deepEqual(await scriptLines(work.directory), lines3);
  const calls: string[] = [];
  const res = await prepare(work.directory, "voice", false, {speeds: ["standard", "standard", "standard"], synth: tableSynth(table, calls), cacheDir: path.join(dataDir, ".voice-cache"), timeoutMs: 1000});
  assert.equal(calls.length, 3);
  assert.equal(res.segments?.length, 3);
  assert.equal(srtCues(await fs.readFile(path.join(work.directory, "中文配音", "字幕.srt"), "utf8")).length, 3);
  assert.equal(res.pageDurations?.length, 4);
  assert.ok(Math.abs(res.pageDurations!.reduce((sum, value) => sum + value, 0) - res.totalSeconds) < 1e-6);
  const frames = res.segments!.reduce((sum, segment) => sum + Math.round(segment.durationSec * 25), 0);
  const video = probeVideo(path.join(work.directory, "中文配音", "视频.mp4"));
  assert.equal(Number(video.streams.find(stream => stream.codec_type === "video")?.nb_read_frames), frames);
  assert.equal(frames, Math.round(res.totalSeconds * 25));
});

test("rework-2: library WorkShelf forwards saved 正文 lines to Delivery/Voice", async (t) => {
  assert.deepEqual(voiceLines(""), []);
  assert.deepEqual(voiceLines("一\n二\n三"), ["一", "二", "三"]);
  assert.deepEqual(voiceLines("\n一\n\n二\n"), ["一", "二"]);
  const shelf = await fs.readFile(path.join(ROOT, "apps/desktop/src/renderer-react/components/WorkShelf.tsx"), "utf8");
  assert.match(shelf, /part:"copy"/);
  assert.match(shelf, /<Delivery[^>]*lines=\{voiceLines\(copy\.text\)\}/);
  const delivery = await fs.readFile(path.join(ROOT, "apps/desktop/src/renderer-react/story/Delivery.tsx"), "utf8");
  assert.match(delivery, /<Voice id=\{id\} lines=\{lines\}/);
  const voice = await fs.readFile(path.join(ROOT, "apps/desktop/src/renderer-react/story/Voice.tsx"), "utf8");
  for (const token of ["md-voice", "voice-segment", "试听", "重合成", "语速"]) assert.ok(voice.includes(token), token);

  const dataDir = await temp(t, "rework-shelf-");
  const pages = [0, 1, 2, 3].map(headerPage);
  const saved = await saveWork(dataDir, "重开作品", LINES4.join("\n"), pageMap(pages));
  const id = path.basename(saved.directory);
  const voiceDir = path.join(saved.directory, "中文配音");
  await fs.mkdir(voiceDir, {mode: 0o700});
  await fs.writeFile(path.join(voiceDir, "旁白.json"), JSON.stringify({
    voice: "Tingting", speeds: ["standard", "slow", "standard", "standard"], seconds: 2.5, totalSeconds: 8,
    audioSha256: "0".repeat(64),
    segments: LINES4.map((_, index) => ({index, startSec: index * 2, endSec: (index + 1) * 2, durationSec: 2, clipSeconds: 1.8, speed: "standard", digest: "1".repeat(64)})),
  }), {mode: 0o600});
  const deps = {dataDir} as unknown as DesktopIpcDependencies;
  const run = workHandlers(deps)["studio:works"]!;
  const copy = await run({op: "read", id, part: "copy"});
  assert.ok(copy.ok);
  assert.deepEqual(voiceLines((copy.data as {text: string}).text), LINES4);
  const state = await run({op: "voice-state", id});
  assert.ok(state.ok);
  assert.deepEqual((state.data as {speeds: string[]}).speeds, ["standard", "slow", "standard", "standard"]);
});

test("rework-3: works prepare surfaces specific safe delivery reasons", async (t) => {
  const dataDir = await temp(t, "rework-errors-");
  const deps = {dataDir} as unknown as DesktopIpcDependencies;
  const run = workHandlers(deps)["studio:works"]!;
  const pages = [0, 1, 2, 3].map(headerPage);
  const five = await saveWork(dataDir, "五行稿", "一\n二\n三\n四\n五", pageMap(pages));
  const invalid = await run({op: "prepare", id: path.basename(five.directory), format: "voice"});
  assert.equal(invalid.ok, false);
  const incomplete = (invalid.error as {message?: string} | undefined)?.message ?? "";
  assert.match(incomplete, /文案不完整/);
  assert.doesNotMatch(incomplete, /未通过交付检查/);
  assert.ok(!incomplete.includes(dataDir));

  const valid = await saveWork(dataDir, "缓存不可用", LINES4.join("\n"), pageMap(pages));
  await fs.writeFile(path.join(dataDir, ".voice-cache"), "blocked");
  const failed = await run({op: "prepare", id: path.basename(valid.directory), format: "voice"});
  assert.equal(failed.ok, false);
  const cacheMessage = (failed.error as {message?: string} | undefined)?.message ?? "";
  assert.match(cacheMessage, /^第 1 段.*缓存/);
  assert.doesNotMatch(cacheMessage, /未通过交付检查/);
  assert.ok(!cacheMessage.includes(dataDir) && !cacheMessage.includes(".voice-cache"));
});

test("rework-3: cache write failure names the segment without leaking paths", async (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) { t.skip("needs non-root POSIX permissions"); return; }
  const folder = await temp(t, "rework-cache-");
  const cacheDir = await temp(t, "rework-cache-dir-");
  await fs.chmod(cacheDir, 0o500);
  t.after(() => fs.chmod(cacheDir, 0o700).catch(() => undefined));
  await assert.rejects(
    narrate(folder, ["缓存失败测试。"], {synth: tableSynth({"缓存失败测试。@205": 0.6}), cacheDir, timeoutMs: 500}),
    (error: unknown) => error instanceof NarrationError && error.segment === 0 && error.reason === "invalid" &&
      error.message.startsWith("第 1 段配音缓存写入失败：") && !error.message.includes(folder) && !error.message.includes(cacheDir),
  );
});
