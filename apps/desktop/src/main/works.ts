import {jianyingInstalled,sendToEditor} from "./jianying.ts";
import {edition,prepare,readVoiceState,scriptLines} from "./story-delivery.ts";
import {segmentAudio} from "./narration.ts";
import {isSpeechSpeed,type SpeechSpeed} from "../shared/voice.ts";
import {videoAvailable} from "./video-encoder.ts";
import { checkedStoryFiles, storyTools } from "./story-tools.ts";
import { currentCreatorAccountId } from "./creator-account.ts";
import { bilingualWorks } from "./bilingual-works.ts";
import {constants} from "node:fs";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fail, isRecord, ok } from "./ipc-result.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";

const WORKS_DIR = "作品";
const MANIFEST_FILE = "作品.json";
const SCHEMA_VERSION = 2;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_READ_BYTES = 128 * 1024 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

class WorkIntegrityError extends Error {}
const unreadable = (detail: string) => new WorkIntegrityError(`无法读取原稿：${detail}，未修改原稿。`);
const integrity = (detail: string) => new WorkIntegrityError(`无法校验原稿：${detail}，已只读保护，未修改原稿。`);

interface WorkManifest {
  title: string;
  files: string[];
  schemaVersion: number;
  digests?: Record<string, string>;
  accountId: string | null;
  edition?: string;
}

function codeOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function hashHex(bytes: Uint8Array | Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function ensureWorkDir(dataDir: string, accountId: string | null): Promise<string> {
  if (accountId !== null && !ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new WorkIntegrityError("账号标识无效，已只读拒绝，未修改原稿。");
  }
  const parts = accountId === null ? [WORKS_DIR] : ["creator", "accounts", accountId, WORKS_DIR];
  let current = dataDir;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw error;
    });
    if (stat?.isSymbolicLink()) throw new Error("作品目录不可为软链接");
  }
  await fs.mkdir(current, { recursive: true });
  if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("作品目录不可为软链接");
  return current;
}

async function readSafeFile(full: string, maxBytes: number): Promise<Buffer> {
  const stats = await fs.lstat(full).catch((error: NodeJS.ErrnoException) => {
    throw unreadable(codeOf(error) === "ENOENT" ? "作品文件缺失" : "作品文件不可读取");
  });
  if (stats.isSymbolicLink()) throw unreadable("作品文件不可为软链接");
  if (!stats.isFile()) throw unreadable("作品文件类型无效");
  if (stats.nlink !== 1) throw unreadable("作品文件不可为硬链接");
  if (stats.size > maxBytes) throw unreadable("作品文件超过大小上限");
  let handle;
  try {
    handle = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch (error) {
    throw unreadable(codeOf(error) === "ELOOP" ? "作品文件不可为软链接" : "作品文件不可读取");
  }
  try {
    const actual = await handle.stat();
    if (!actual.isFile() || actual.nlink !== 1 || actual.size !== stats.size ||
      (process.platform !== "win32" && (actual.dev !== stats.dev || actual.ino !== stats.ino))) {
      throw unreadable("作品文件在读取时发生变化");
    }
    if (actual.size > maxBytes) throw unreadable("作品文件超过大小上限");
    const bytes = await handle.readFile();
    if (bytes.length > maxBytes) throw unreadable("作品文件超过大小上限");
    return bytes;
  } finally {
    await handle.close();
  }
}

function validFileName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && name.length <= 512 &&
    name !== "." && name !== ".." && !/[\\/]/.test(name) && path.basename(name) === name;
}

async function verifyWorkFile(folder: string, name: string, expected?: string): Promise<Buffer> {
  if (!validFileName(name)) throw integrity("作品.json 含非法附件名");
  const bytes = await readSafeFile(path.join(folder, name), MAX_READ_BYTES);
  if (expected !== undefined && hashHex(bytes) !== expected) throw integrity(`作品文件摘要不匹配（${name}）`);
  return bytes;
}

async function loadVerifiedWork(folder: string, accountId: string | null): Promise<WorkManifest> {
  const raw = await readSafeFile(path.join(folder, MANIFEST_FILE), MAX_MANIFEST_BYTES);
  let parsed: unknown;
  try { parsed = JSON.parse(raw.toString("utf8")); } catch { throw integrity("作品.json 损坏"); }
  if (!isRecord(parsed)) throw integrity("作品.json 格式无效");
  if (typeof parsed.title !== "string" || !parsed.title.trim()) throw integrity("作品.json 缺少有效标题");
  if (!Array.isArray(parsed.files) || !parsed.files.every(validFileName)) throw integrity("作品.json 附件清单无效");
  const files = parsed.files as string[];
  const schemaVersion = parsed.schemaVersion === undefined ? 1 : parsed.schemaVersion;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion) || schemaVersion < 1) throw integrity("作品.json 版本编号无效");
  if (schemaVersion > SCHEMA_VERSION) throw new WorkIntegrityError("版本不兼容：该作品由更高版本保存，当前为只读，未修改原稿。");
  if (parsed.edition !== undefined && (typeof parsed.edition !== "string" || !parsed.edition.trim())) throw integrity("作品.json 版本标记无效");
  const recordedAccount = parsed.accountId === undefined || parsed.accountId === null ? null : parsed.accountId;
  if (recordedAccount !== null && (typeof recordedAccount !== "string" || !ACCOUNT_ID_PATTERN.test(recordedAccount))) throw integrity("作品.json 账号字段无效");
  if (recordedAccount !== accountId) throw new WorkIntegrityError("账号不匹配：作品属于其他创作账号，已只读拒绝，未修改原稿。");
  let digests: Record<string, string> | undefined;
  if (parsed.digests !== undefined) {
    if (!isRecord(parsed.digests)) throw integrity("作品.json 文件摘要无效");
    digests = {};
    for (const [name, value] of Object.entries(parsed.digests)) {
      if (!validFileName(name) || typeof value !== "string" || !SHA256_HEX.test(value)) throw integrity("作品.json 文件摘要无效");
      digests[name] = value;
    }
  }
  if (schemaVersion >= SCHEMA_VERSION && !digests) throw integrity("作品.json 缺少文件摘要");
  if (digests) {
    for (const name of new Set<string>(["正文.md", ...files])) {
      if (!digests[name]) throw integrity(`作品.json 缺少文件摘要（${name}）`);
    }
    for (const [name, expected] of Object.entries(digests)) await verifyWorkFile(folder, name, expected);
  } else {
    for (const name of new Set<string>(["正文.md", ...files])) await verifyWorkFile(folder, name);
  }
  return {
    title: parsed.title.trim(),
    files,
    schemaVersion,
    digests,
    accountId: recordedAccount,
    edition: typeof parsed.edition === "string" ? parsed.edition : undefined,
  };
}

function requireWritable(manifest: WorkManifest): void {
  if (manifest.schemaVersion < SCHEMA_VERSION) {
    throw new WorkIntegrityError("版本过旧：旧版作品以只读方式打开，请另存新版本后再交付。");
  }
}

async function writableWork(folder: string, accountId: string | null): Promise<void> {
  requireWritable(await loadVerifiedWork(folder, accountId));
}

const SAFE_DELIVERY=/^(第 \d+ 段|音色未获授权|配音文稿|音频|字幕|语速|文案不完整|配音时长无效|交接文件已变更|交接内容变化|版本已变更|请重新核对版本|交接文件尚未生成|交付文件尚未生成|文件不可用|文件变化|正文或页数不符|视频帧校验失败|视频工具未能完成任务|当前隔离编码仅支持 macOS|编码程序位置不受支持)/;
function deliveryFailure(error:unknown,format?:string){
  const message=error instanceof Error?error.message.trim():"";
  if(message&&message.length<=240&&SAFE_DELIVERY.test(message)&&!/[\\/]/.test(message)&&!/(?:api[_-]?key|token|secret|password)\s*[:=]/i.test(message))return message;
  const code=error&&typeof error==="object"&&"code" in error?String((error as {code?:unknown}).code):"";
  if(["EACCES","EPERM","EROFS","ENOSPC","EMFILE","ENFILE"].includes(code))
    return format==="voice"?"本机写入失败，请检查存储空间与文件权限，已保留已有音轨。":"本机写入失败，请检查存储空间与文件权限，原作未覆盖。";
  return "";
}

export async function saveWork(dataDir: string, title: string, text: string, files: Map<string, Uint8Array | string>, notice = "") {
  const accountId = await currentCreatorAccountId(dataDir);
  const dir = await ensureWorkDir(dataDir, accountId);
  const staging = await fs.mkdtemp(path.join(dataDir, ".work-"));
  const id = Date.now() + "-" + staging.slice(-6);
  const directory = path.join(dir, id);
  try {
    const digests: Record<string, string> = {};
    for (const [name, value] of files) {
      if (!name || name==="." || name===".." || /[\\/]/.test(name) || path.basename(name) !== name) throw new Error("非法文件名");
      const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
      const target=path.join(staging,name);
      await fs.writeFile(target, bytes, {flag:"wx",mode:0o600});
      if(!(await fs.readFile(target)).equals(bytes))throw Error("作品写入校验失败");
      digests[name] = hashHex(bytes);
    }
    if (notice) {
      const noticeBytes = Buffer.from(notice, "utf8");
      await fs.writeFile(path.join(staging, "资料来源.txt"), noticeBytes, {flag:"wx",mode:0o600});
      digests["资料来源.txt"] = hashHex(noticeBytes);
    }
    const textBytes = Buffer.from(text, "utf8");
    await fs.writeFile(path.join(staging, "正文.md"), textBytes, {flag:"wx",mode:0o600});
    digests["正文.md"] = hashHex(textBytes);
    const manifestBytes = Buffer.from(JSON.stringify({
      title,
      files: [...files.keys()],
      edition: files.has("04-图文.png") ? edition(title, text, [...files.values()].slice(0,4).map(b=>Buffer.from(b))) : undefined,
      schemaVersion: SCHEMA_VERSION,
      digests,
      accountId,
    }), "utf8");
    await fs.writeFile(path.join(staging, "作品.json"), manifestBytes, {flag:"wx",mode:0o600});
    if (!(await fs.readFile(path.join(staging, "作品.json"))).equals(manifestBytes)) throw Error("作品清单写入校验失败");
    await fs.rename(staging, directory);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }

  return { directory, files: [...files.keys()].map(name => path.join(directory, name)) };
}

export function workHandlers(deps: DesktopIpcDependencies, focusToken?:()=>number|null): Partial<IpcHandlers> {
  const story = storyTools(deps);
  const bilingual = bilingualWorks(deps);
  let preparing=false;
  return { "studio:works": async payload => {
    if (!deps.dataDir || !isRecord(payload)) return fail("INVALID_PAYLOAD");
    try {
      if(payload.op==="focus-token")return ok(focusToken?.()??null);
      if(payload.op==="editor-ready")return ok(await jianyingInstalled());
      if(payload.op==="editor-install"&&deps.openExternal){
        await deps.openExternal("https://apps.apple.com/cn/app/id1529999940");return ok(true);
      }
      if(payload.op==="video-ready")return ok(await videoAvailable());
      if (["story-ready","story-progress","story-create","story-stop","story-bilingual"].includes(String(payload.op))) return await story(payload);
      if (String(payload.op).startsWith("bilingual-")) return await bilingual(payload);
      const accountId = await currentCreatorAccountId(deps.dataDir);
      const dir = await ensureWorkDir(deps.dataDir, accountId);
      if (payload.op === "story-save" && typeof payload.title === "string" && typeof payload.text === "string") {
        if (!payload.title.trim()) return fail("INVALID_PAYLOAD", "请填写作品标题。");
        const files = checkedStoryFiles(payload.pages, payload.text);
        if(payload.reel!==undefined){
          const movie=payload.reel;
          if(!(movie instanceof Uint8Array)||movie.length<1024||movie.length>128*1024*1024||
            Buffer.from(movie.subarray(0,4)).toString("hex")!=="1a45dfa3")return fail("INVALID_PAYLOAD","短片未通过校验");
          files.set("视频.webm",movie);
        }
        const saved = await saveWork(deps.dataDir, payload.title.slice(0, 100), payload.text, files, typeof payload.notice === "string" ? payload.notice.slice(0,12000) : "");
        return ok(path.basename(saved.directory));
      }
      if (payload.op === "media") {
        const { bytes, title, video } = payload;
        if (typeof title !== "string" || !title.trim()) return fail("INVALID_PAYLOAD", "请填写作品标题。");
        if (!(bytes instanceof Uint8Array) || bytes.length > 128 * 1024 * 1024 ||
          typeof video !== "boolean" || !Buffer.from(bytes.subarray(0, 4)).equals(Buffer.from(video ?
            [26, 69, 223, 163] : [137, 80, 78, 71]))) return fail("INVALID_PAYLOAD", "媒体格式无效或超过 128 MB。");
        await saveWork(deps.dataDir, title.slice(0, 120), "", new Map([[video ? "视频.webm" : "封面.png", bytes]]));
        return ok(true);
      }
      const entries = (await fs.readdir(dir, { withFileTypes: true })).filter(e =>
        e.isDirectory() && !e.isSymbolicLink() && /^\d{13}-[a-z0-9]{6}$/i.test(e.name)).map(e => e.name).sort().reverse();
      if (payload.op === "list") {
        const rows = [];
        for (const id of entries) {
          try {
            const info = await loadVerifiedWork(path.join(dir, id), accountId);
            rows.push({ id, title: info.title, count: info.files.some((n:string)=>n.endsWith(".png")) ? info.files.filter((n:string)=>n.endsWith(".png")).length : info.files.length, article: info.files.includes("文章.html"), video: await fs.lstat(path.join(dir,id,"中文配音")).then(s=>s.isDirectory()&&!s.isSymbolicLink(),()=>false)||info.files.includes("视频.webm")||await fs.lstat(path.join(dir,id,"小红书视频")).then(s=>s.isDirectory()&&!s.isSymbolicLink(),()=>false) });
          } catch { continue; } // A moved, tampered or incomplete work must not hide other works.
        }
        return ok(rows);
      }
      if (typeof payload.id !== "string" || !entries.includes(payload.id)) return fail("INVALID_PAYLOAD");
      const folder = path.join(dir, payload.id);
      const voiceCache = path.join(deps.dataDir, ".voice-cache");
      if(payload.op==="voice-state"){
        await loadVerifiedWork(folder, accountId);
        return ok(await readVoiceState(folder));
      }
      if(payload.op==="voice-segment"){
        if(typeof payload.index!=="number"||!Number.isInteger(payload.index)||payload.index<0)return fail("INVALID_PAYLOAD");
        if(payload.speed!==undefined&&!isSpeechSpeed(payload.speed))return fail("INVALID_PAYLOAD");
        if(payload.force!==undefined&&typeof payload.force!=="boolean")return fail("INVALID_PAYLOAD");
        try{ await writableWork(folder, accountId); }catch(error){
          if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
          throw error;
        }
        const lines=await scriptLines(folder);
        if(payload.index>=lines.length)return fail("INVALID_PAYLOAD");
        try{
          const clip=await segmentAudio(folder,lines[payload.index]!,payload.index,{
            speed:payload.speed as SpeechSpeed|undefined,cacheDir:voiceCache,force:payload.force===true,
          });
          return ok({wave:new Uint8Array(clip.wave),durationSec:clip.durationSec,digest:clip.digest,reused:clip.reused,speed:clip.speed});
        }catch(error){
          if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
          return fail("EDIT_FAILED",deliveryFailure(error,"voice")||"配音失败，已保留已有音轨。");
        }
      }
      if(payload.op==="open-xhs"){
        if(!deps.sessions||(payload.format!=="images"&&payload.format!=="video"))return fail("INVALID_PAYLOAD");
        try{
          await writableWork(folder, accountId);
          const {version}=await prepare(folder,payload.format,true);
          if(version!==payload.version)return fail("EDIT_FAILED","版本已变更，请重新准备。");
        }catch(error){
          if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
          return fail("EDIT_FAILED","交接文件已变更，请重新核对。");
        }
        try{await deps.sessions.openXhsEditor();return ok(true)}
        catch{return fail("EDIT_FAILED","无法打开小红书，请检查网络和平台登录状态。")}
      }
      if(payload.op==="save-xhs"||payload.op==="edit-jy"){
        if(payload.format!=="images"&&payload.format!=="video"&&payload.format!=="voice")return fail("INVALID_PAYLOAD");
        if(preparing)return fail("REQUEST_CONFLICT","另一个任务尚未结束。");
        preparing=true;
        try{
          await writableWork(folder, accountId);
          const checked=await prepare(folder,payload.format,true);
          if(checked.version!==payload.version)return fail("EDIT_FAILED","作品版本发生变化，请重新核对。");
          if(payload.op==="edit-jy"){
            if(payload.format==="images")return fail("INVALID_PAYLOAD");
            if(await sendToEditor(checked.destination))return ok("已请求剪映打开视频，请在剪映内检查。");
            deps.revealPath?.(checked.destination);
            return ok("未检测到剪映，已定位到本机素材目录。");
          }
          if(!deps.sessions)return fail("EDIT_FAILED","当前环境没有小红书会话。");
          return ok(await deps.sessions.sendDraft(folder,checked,payload.format));
        }catch(error){
          if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
          const reason=error instanceof Error?error.message.trim():"";
          const safe=deliveryFailure(error,String(payload.format));
          return fail("EDIT_FAILED",safe||(/^(请|已|未|账号|素材|无法|没有|交接|版本)/.test(reason)&&reason.length<=240&&!/[\\/]/.test(reason)?reason:"操作中断，请先核对平台窗口，未自动重发。"));
        }finally{preparing=false}
      }
      if(payload.op==="prepare"){
        if(payload.format!=="images"&&payload.format!=="video"&&payload.format!=="voice")return fail("INVALID_PAYLOAD");
        if(payload.speeds!==undefined&&(!Array.isArray(payload.speeds)||payload.speeds.some(speed=>!isSpeechSpeed(speed))))return fail("INVALID_PAYLOAD");
        if(preparing)return fail("REQUEST_CONFLICT","正在准备另一份作品，请稍后重试。");
        preparing=true;
        try{
          await writableWork(folder, accountId);
          const {destination,reused,version}=await prepare(folder,payload.format,false,{
            speeds:payload.speeds as SpeechSpeed[]|undefined,cacheDir:voiceCache,
          });
          if(payload.reveal===true)deps.revealPath?.(destination);
          return ok({reused,version});
        }catch(error){
          if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
          const reason=deliveryFailure(error,String(payload.format));
          return fail("EDIT_FAILED",reason||(payload.format!=="images"&&!await videoAvailable()
            ?"未检测到受支持的本机 FFmpeg 和 ffprobe，已保留原作。"
            :"未通过交付检查，请核对作品与交接目录中的文件，原作未覆盖。"));
        }finally{preparing=false}
      }
      if (payload.op === "reveal" && deps.revealPath) {
        await loadVerifiedWork(folder, accountId);
        deps.revealPath(folder);
        return ok(true);
      }
      if (payload.op === "read") {
        await loadVerifiedWork(folder, accountId);
        const names = (await fs.readdir(folder, { withFileTypes: true })).filter(e => e.isFile() && !e.isSymbolicLink()).map(e => e.name);
        if (payload.part === "copy") {
          const read = async (name:string) => {
            if (!names.includes(name)) return "";
            const file = path.join(folder,name);
            return (await readSafeFile(file, 65536)).toString("utf8");
          };
          return ok({ text:await read("正文.md"), notice:await read("资料来源.txt") });
        }
        if(payload.part==="voice"||(payload.part==="video"&&await fs.lstat(path.join(folder,"中文配音")).then(s=>s.isDirectory()&&!s.isSymbolicLink(),()=>false))){
          const {video,seconds,pageDurations}=await prepare(folder,"voice",true);
          return ok({video,mime:"video/mp4",seconds,pageDurations});
        }
        if(payload.part==="mp4"||(payload.part==="video"&&!names.includes("视频.webm"))){
          const {video}=await prepare(folder,"video",true);
          return ok({video,mime:"video/mp4"});
        }
        const images = names.filter(n => n.endsWith(".png")).sort();
        const name = payload.part==="video"?"视频.webm":images[Number(payload.page ?? 0)] ?? (names.includes("视频.webm") ? "视频.webm" :
          names.includes("文章.html") ? "文章.html" : "正文.md");
        if (!names.includes(name)) return fail("INVALID_PAYLOAD");
        const bytes = await readSafeFile(path.join(folder, name), MAX_READ_BYTES);
        if (name === "视频.webm") return ok({ video: new Uint8Array(bytes) });
        if (name === "文章.html") return ok({ html: bytes.toString() });
        return ok(name === "正文.md" ? { text: bytes.toString() } : { image: "data:image/png;base64," + bytes.toString("base64") });
      }
      return fail("INVALID_PAYLOAD");
    } catch (error) {
      if (error instanceof WorkIntegrityError) return fail("EDIT_FAILED", error.message);
      return fail("INTERNAL_ERROR", "无法读取本机作品，请检查文件夹。");
    }
  } };
}
