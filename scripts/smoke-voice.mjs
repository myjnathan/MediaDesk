import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {narrate} from "../apps/desktop/src/main/narration.ts";

if (process.platform !== "darwin" || !existsSync("/usr/bin/say")) {
  console.log(`[smoke-voice] SKIP: 真实 say 配音验收仅在搭载 /usr/bin/say 的 macOS 运行（当前平台 ${process.platform}）`);
  process.exit(0);
}

const RATE = 22050;
const BYTES_PER_SECOND = RATE * 2;
const SILENCE_THRESHOLD = 200;
const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const outRoot = path.resolve(process.argv[2] ?? path.join(ROOT, "docs/factory/runs/14-artifacts"));
const work = await fs.mkdtemp(path.join(os.tmpdir(), "md-smoke-voice-"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pad = (value, width) => String(value).padStart(width, "0");

const LINES = [
  "2026年，AI节省了3小时。",
  "等等，这2款AI工具真的都适合新手吗？",
  "先试30秒，OK再继续。",
];
const EDITED = [
  LINES[0],
  "等等，这2款AI工具真的都适合新手吗？请记住。",
  LINES[2],
];

function timecode(seconds) {
  const total = Math.round(seconds * 1000);
  return `${pad(Math.floor(total / 3600000), 2)}:${pad(Math.floor(total / 60000) % 60, 2)}:${pad(Math.floor(total / 1000) % 60, 2)},${pad(total % 1000, 3)}`;
}

function srtCues(srt) {
  return srt.trim().split("\n\n").map((block) => {
    const [number, times, text] = block.split("\n");
    return {number: Number(number), times, text};
  });
}

function parseWaveIndependent(buffer) {
  assert.ok(Buffer.isBuffer(buffer) && buffer.length >= 44, "WAV 过短");
  assert.equal(buffer.toString("ascii", 0, 4), "RIFF");
  assert.equal(buffer.toString("ascii", 8, 12), "WAVE");
  assert.equal(buffer.readUInt32LE(4), buffer.length - 8);
  let format;
  let data;
  for (let p = 12; p + 8 <= buffer.length;) {
    const id = buffer.toString("ascii", p, p + 4);
    const size = buffer.readUInt32LE(p + 4);
    assert.ok(p + 8 + size <= buffer.length, `chunk ${id} 截断`);
    if (id === "fmt ") {
      format = {
        audioFormat: buffer.readUInt16LE(p + 8),
        channels: buffer.readUInt16LE(p + 10),
        sampleRate: buffer.readUInt32LE(p + 12),
        byteRate: buffer.readUInt32LE(p + 16),
        bits: buffer.readUInt16LE(p + 22),
      };
    }
    if (id === "data") data = {offset: p + 8, size};
    p += 8 + size + (size % 2);
  }
  assert.ok(format && data, "缺少 fmt/data 块");
  assert.deepEqual(format, {audioFormat: 1, channels: 1, sampleRate: RATE, byteRate: BYTES_PER_SECOND, bits: 16});
  assert.equal(data.size % 2, 0);
  const pcm = buffer.subarray(data.offset, data.offset + data.size);
  return {...format, dataOffset: data.offset, dataBytes: data.size, durationSec: data.size / BYTES_PER_SECOND, pcm};
}

function waveFromPcm(pcm) {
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

function resolveTool(candidates) {
  return candidates.find(candidate => existsSync(candidate));
}

function externalReader(file, fallback) {
  const afinfoPath = resolveTool(["/usr/bin/afinfo"]);
  if (afinfoPath) {
    const afinfo = spawnSync(afinfoPath, [file], {encoding: "utf8"});
    if (afinfo.status === 0) {
      const duration = /estimated duration:\s*([\d.]+)\s*sec/.exec(afinfo.stdout);
      const format = /Data format:\s*(\d+) ch,\s*(\d+) Hz,\s*(\S+)/.exec(afinfo.stdout);
      if (duration) {
        return {
          tool: "afinfo",
          durationSec: Number(duration[1]),
          format: format ? `${format[1]}ch/${format[2]}Hz/${format[3]}` : undefined,
        };
      }
    }
  }
  const ffprobePath = resolveTool(["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe"]);
  if (ffprobePath) {
    const ffprobe = spawnSync(ffprobePath, ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels,sample_rate,duration", "-of", "json", file], {encoding: "utf8"});
    if (ffprobe.status === 0) {
      try {
        const stream = JSON.parse(ffprobe.stdout).streams?.[0];
        if (stream) return {tool: "ffprobe", durationSec: Number(stream.duration), format: `${stream.channels}ch/${stream.sample_rate}Hz`};
      } catch {
        // Fall through to the bundled WAV parser.
      }
    }
  }
  return {tool: "internal-wav-parser", durationSec: fallback.durationSec, format: "1ch/22050Hz/Int16"};
}

function audibleBounds(pcm, segment) {
  const startFrame = Math.round(segment.startSec * RATE);
  const endFrame = Math.round(segment.endSec * RATE);
  const slice = pcm.subarray(startFrame * 2, endFrame * 2);
  const frames = slice.length / 2;
  const clipFrames = Math.round(segment.clipSeconds * RATE);
  assert.ok(clipFrames > 0 && clipFrames <= frames, "片段长度超出槽位");
  let first = -1;
  let last = -1;
  for (let i = 0; i < clipFrames; i++) {
    if (Math.abs(slice.readInt16LE(i * 2)) > SILENCE_THRESHOLD) {
      if (first < 0) first = i;
      last = i;
    }
  }
  assert.ok(first >= 0, "段内没有可听波形");
  assert.ok(slice.subarray(clipFrames * 2).every(byte => byte === 0), "槽位内片段之后必须为静音填充");
  return {
    startSilenceSec: first / RATE,
    endSilenceSec: (clipFrames - 1 - last) / RATE,
    audibleStartSec: segment.startSec + first / RATE,
    audibleEndSec: segment.startSec + last / RATE,
  };
}

async function verifyTrack(label, result, lines, outDir) {
  const parsed = parseWaveIndependent(result.wave);
  assert.ok(Math.abs(parsed.durationSec - result.totalSeconds) < 1e-6, `${label} WAV 时长与时间轴不一致`);
  await fs.mkdir(outDir, {recursive: true});
  await fs.writeFile(path.join(outDir, "旁白.wav"), result.wave);
  const fullReader = externalReader(path.join(outDir, "旁白.wav"), parsed);
  assert.ok(Math.abs(fullReader.durationSec - parsed.durationSec) <= 0.06, `${label} 外部读取器时长偏差过大: ${fullReader.durationSec} vs ${parsed.durationSec}`);
  const cues = srtCues(result.subtitles);
  assert.equal(cues.length, lines.length, `${label} 字幕条数不一致`);
  await fs.mkdir(path.join(outDir, "分段"), {recursive: true});
  const segments = result.segments.map((segment, index) => {
    assert.equal(segment.index, index);
    assert.equal(cues[index].number, index + 1);
    assert.equal(cues[index].times, `${timecode(segment.startSec)} --> ${timecode(segment.endSec)}`);
    assert.equal(cues[index].text, lines[index]);
    if (index > 0) assert.ok(segment.startSec >= result.segments[index - 1].endSec - 1e-6, `${label} 段间重叠`);
    assert.ok(segment.startSec >= 0 && segment.endSec > segment.startSec && segment.endSec <= parsed.durationSec + 1e-6);
    const slotFrames = Math.round((segment.endSec - segment.startSec) * RATE);
    const slotPcm = parsed.pcm.subarray(Math.round(segment.startSec * RATE) * 2, Math.round(segment.endSec * RATE) * 2);
    assert.equal(slotPcm.length, slotFrames * 2);
    const slotWave = waveFromPcm(slotPcm);
    const slotFile = path.join(outDir, "分段", `第${index + 1}段.wav`);
    return fs.writeFile(slotFile, slotWave).then(() => {
      const slotReader = externalReader(slotFile, parseWaveIndependent(slotWave));
      assert.ok(Math.abs(slotReader.durationSec - (segment.endSec - segment.startSec)) <= 0.06, `${label} 第 ${index + 1} 段时长不一致`);
      const bounds = audibleBounds(parsed.pcm, segment);
      assert.ok(bounds.startSilenceSec <= 0.25, `${label} 第 ${index + 1} 段开头疑似截断（静音 ${bounds.startSilenceSec.toFixed(3)}s）`);
      assert.ok(bounds.endSilenceSec <= 0.25, `${label} 第 ${index + 1} 段结尾疑似截断（片段尾部静音 ${bounds.endSilenceSec.toFixed(3)}s）`);
      assert.ok(bounds.audibleEndSec < segment.endSec, `${label} 第 ${index + 1} 段波形越过槽位边界`);
      const padSec = segment.endSec - segment.startSec - segment.clipSeconds;
      assert.ok(padSec >= 0.05 - 1e-6 && padSec <= 0.15 + 1e-6, `${label} 第 ${index + 1} 段留白 ${padSec.toFixed(3)}s 超出 0.05–0.15s`);
      const clipFrames = Math.round(segment.clipSeconds * RATE);
      const clipBytes = parsed.pcm.subarray(Math.round(segment.startSec * RATE) * 2, Math.round(segment.startSec * RATE) * 2 + clipFrames * 2);
      assert.equal(sha256(clipBytes), segment.digest, `${label} 第 ${index + 1} 段摘要不一致`);
      return {
        index,
        text: lines[index],
        speed: segment.speed,
        startSec: segment.startSec,
        endSec: segment.endSec,
        slotDurationSec: segment.endSec - segment.startSec,
        clipSeconds: Number(segment.clipSeconds.toFixed(3)),
        digest: segment.digest,
        reused: segment.reused,
        reader: slotReader.tool,
        measuredSlotSec: Number(slotReader.durationSec.toFixed(3)),
        ...Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, Number(value.toFixed(4))])),
      };
    });
  });
  const details = await Promise.all(segments);
  return {
    slotSeconds: result.seconds,
    totalSeconds: result.totalSeconds,
    fullReader,
    cues: cues.map(cue => ({number: cue.number, times: cue.times, text: cue.text})),
    segments: details,
  };
}

async function writeArtifacts(dir, result, lines, verification) {
  await fs.mkdir(path.join(dir, "分段"), {recursive: true});
  await fs.writeFile(path.join(dir, "旁白.wav"), result.wave);
  await fs.writeFile(path.join(dir, "字幕.srt"), result.subtitles);
  await fs.writeFile(path.join(dir, "分段.json"), JSON.stringify({
    voice: result.voice,
    speeds: result.segments.map(segment => segment.speed),
    slotSeconds: result.seconds,
    totalSeconds: result.totalSeconds,
    segments: verification.segments,
    subtitles: verification.cues,
    script: lines,
  }, null, 2));
  return {
    wav: {path: path.relative(ROOT, path.join(dir, "旁白.wav")), sha256: sha256(result.wave), bytes: result.wave.length},
    srt: {path: path.relative(ROOT, path.join(dir, "字幕.srt")), sha256: sha256(Buffer.from(result.subtitles))},
    segments: verification.segments.map(segment => ({path: path.relative(ROOT, path.join(dir, "分段", `第${segment.index + 1}段.wav`)), digest: segment.digest})),
  };
}

try {
  await fs.rm(outRoot, {recursive: true, force: true});
  await fs.mkdir(outRoot, {recursive: true});
  console.log("[smoke-voice] macOS real say synthesis, 3 segments, two speech speeds");

  const first = await narrate(work, LINES, {speeds: ["standard", "standard", "standard"], timeoutMs: 30000});
  const firstDir = path.join(outRoot, "standard");
  await fs.mkdir(firstDir, {recursive: true});
  const firstVerification = await verifyTrack("标准", first, LINES, firstDir);
  const firstArtifacts = await writeArtifacts(firstDir, first, LINES, firstVerification);

  const second = await narrate(work, EDITED, {speeds: ["standard", "slow", "standard"], timeoutMs: 30000});
  const secondDir = path.join(outRoot, "edited-second-slow");
  await fs.mkdir(secondDir, {recursive: true});
  const secondVerification = await verifyTrack("改第二段慢速", second, EDITED, secondDir);
  const secondArtifacts = await writeArtifacts(secondDir, second, EDITED, secondVerification);

  assert.deepEqual(second.reused, [0, 2], "未改段落必须复用缓存音频");
  assert.deepEqual(second.synthesized, [1], "仅第二段应重新合成");
  for (const index of [0, 2]) {
    assert.equal(second.segments[index].digest, first.segments[index].digest, `第 ${index + 1} 段摘要应保持不变`);
    assert.equal(secondVerification.segments[index].digest, firstVerification.segments[index].digest);
    const beforeSec = first.segments[index].endSec - first.segments[index].startSec;
    const afterSec = second.segments[index].endSec - second.segments[index].startSec;
    assert.ok(Math.abs(afterSec - beforeSec) < 1e-9, `第 ${index + 1} 段时长不应因第二段变化而拉长`);
  }
  assert.notEqual(second.segments[1].digest, first.segments[1].digest, "第二段修改后摘要应变化");
  assert.ok(second.segments[1].clipSeconds > first.segments[1].clipSeconds, "慢速第二段应长于标准语速");
  assert.ok(second.seconds > first.seconds, "最长段应随第二段变长而变化");
  assert.ok(second.totalSeconds - first.totalSeconds < second.segments[1].durationSec - first.segments[1].durationSec + 0.05, "只有第二段变长应只增加对应时长");

  const leftovers = (await fs.readdir(work)).filter(name => name.startsWith(".speech-"));
  assert.deepEqual(leftovers, [], "临时 .speech-* 目录应清理");

  const report = {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    voice: first.voice,
    tools: {
      fullReader: firstVerification.fullReader.tool,
      slotReader: firstVerification.segments[0].reader,
    },
    script: {standard: LINES, editedSecondSlow: EDITED},
    runs: {
      standard: {verification: firstVerification, artifacts: firstArtifacts},
      editedSecondSlow: {verification: secondVerification, artifacts: secondArtifacts},
    },
    reuse: {
      firstSynthesized: first.synthesized,
      secondSynthesized: second.synthesized,
      secondReused: second.reused,
      unchangedDigests: [0, 2].map(index => ({
        segment: index + 1,
        before: first.segments[index].digest,
        after: second.segments[index].digest,
        equal: first.segments[index].digest === second.segments[index].digest,
      })),
      changedSegment: {before: first.segments[1].digest, after: second.segments[1].digest},
    },
  };
  const reportPath = path.join(outRoot, "report.json");
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(`[smoke-voice] artifacts: ${outRoot}`);
  console.log(`[smoke-voice] reader: ${report.tools.fullReader} (full) / ${report.tools.slotReader} (segments)`);
  for (const [label, verification] of [["standard", firstVerification], ["edited-second-slow", secondVerification]]) {
    console.log(`[smoke-voice] ${label}: slot=${verification.slotSeconds}s total=${verification.totalSeconds}s`);
    for (const segment of verification.segments) {
      console.log(`  #${segment.index + 1} ${segment.speed} [${segment.startSec}-${segment.endSec}s] clip=${segment.clipSeconds}s audible=${segment.audibleStartSec}-${segment.audibleEndSec}s digest=${segment.digest.slice(0, 12)}`);
    }
  }
  console.log("[smoke-voice] PASS: real say synthesis, subtitle timeline, non-silent edges and single-segment re-synthesis verified");
  console.log(`[smoke-voice] report sha256=${sha256(await fs.readFile(reportPath))}`);
} finally {
  await fs.rm(work, {recursive: true, force: true});
}
