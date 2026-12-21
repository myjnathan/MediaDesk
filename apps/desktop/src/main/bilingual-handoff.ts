import type {
  BilingualCard,
  BilingualDocument,
  HandoffFailure,
  HandoffJournal,
  HandoffPreview,
  HandoffReadback,
  HandoffReceipt,
  HandoffRecord,
  HandoffResult,
  HandoffState,
  HandoffTarget,
  HandoffVerdict,
} from "../shared/bilingual.ts";
import { HANDOFF_TARGETS } from "../shared/bilingual.ts";
import type { StoryCheckpointStore } from "./story-checkpoint.ts";
import { bilingualHash } from "./bilingual-store.ts";

const DEFAULT_ACCOUNT = "default";
const PENDING_MESSAGE = "未能核实交付回执，保持待核实状态，未重发。";

export type HandoffMedia = { index: number; sha256: string; size: number };
export type HandoffExpectation =
  | { target: "xiaohongshu-cn"; accountId: string; revision: number; version: string; digest: string; title: string; body: string; media: HandoffMedia[] }
  | { target: "x-en"; accountId: string; revision: number; version: string; digest: string; text: string; posts: string[]; media: HandoffMedia[] };

export interface SimulatorInput {
  target: HandoffTarget;
  expected: HandoffExpectation;
  action: "submit" | "query";
  scenario?: HandoffFailure;
}
type HandoffSimulator = (input: SimulatorInput) => Promise<HandoffReadback | null> | HandoffReadback | null;

export interface HandoffRequest {
  targets?: HandoffTarget[];
  simulate?: Partial<Record<HandoffTarget, HandoffFailure>>;
  confirmRetry?: boolean;
}

export interface HandoffOptions {
  accountId?: string;
  simulator?: HandoffSimulator;
  checkpoints?: StoryCheckpointStore;
  now?: () => Date;
  persist?: (journal: HandoffJournal) => Promise<void> | void;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, "");
}

function canonicalCard(card: BilingualCard) {
  return { id: card.id, title: card.title, caption: card.caption, layers: card.layers };
}

function mediaFor(cards: readonly BilingualCard[]): HandoffMedia[] {
  return cards.map((card, index) => {
    const json = JSON.stringify(canonicalCard(card));
    return { index, sha256: bilingualHash(json), size: Buffer.byteLength(json, "utf8") };
  });
}

function editionDigest(doc: BilingualDocument, target: HandoffTarget): string {
  const content = target === "xiaohongshu-cn"
    ? { title: doc.xhs.title, body: doc.xhs.body, tags: doc.xhs.tags, cards: doc.xhs.cards.map(canonicalCard) }
    : {
      text: doc.x.text,
      posts: doc.x.posts,
      includeCards: doc.x.includeCards,
      cards: doc.x.includeCards ? doc.x.cards.map(canonicalCard) : [],
    };
  return bilingualHash(JSON.stringify(content));
}

export function handoffExpectation(
  doc: BilingualDocument,
  target: HandoffTarget,
  accountId = DEFAULT_ACCOUNT,
): HandoffExpectation {
  const digest = editionDigest(doc, target);
  if (target === "xiaohongshu-cn") {
    return {
      target, accountId, revision: doc.xhs.revision,
      version: `v${doc.xhs.revision}-${digest.slice(0, 12)}`,
      digest, title: doc.xhs.title, body: doc.xhs.body, media: mediaFor(doc.xhs.cards),
    };
  }
  return {
    target, accountId, revision: doc.x.revision,
    version: `v${doc.x.revision}-${digest.slice(0, 12)}`,
    digest, text: doc.x.text, posts: doc.x.posts,
    media: doc.x.includeCards ? mediaFor(doc.x.cards) : [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mediaReady(value: unknown): value is Array<Record<string, unknown>> {
  return Array.isArray(value) && value.every(item =>
    isRecord(item) && typeof item.sha256 === "string" && item.sha256.trim().length > 0);
}

export function verifyHandoffReadback(
  expected: HandoffExpectation,
  readback: HandoffReadback | null,
): { state: HandoffVerdict; reason?: string } {
  if (!readback || typeof readback !== "object" || Array.isArray(readback)) {
    return { state: "pending", reason: PENDING_MESSAGE };
  }
  const { accountId, version, media } = readback;
  if (typeof accountId !== "string" || !accountId.trim() || typeof version !== "string" || !version.trim()) {
    return { state: "pending", reason: PENDING_MESSAGE };
  }
  if (expected.target === "xiaohongshu-cn") {
    if (typeof readback.title !== "string" || !readback.title.trim() || typeof readback.body !== "string" || !readback.body.trim()) {
      return { state: "pending", reason: PENDING_MESSAGE };
    }
  } else {
    if (typeof readback.text !== "string" || !readback.text.trim()) return { state: "pending", reason: PENDING_MESSAGE };
    if (!Array.isArray(readback.posts) || !readback.posts.length ||
      readback.posts.some(post => typeof post !== "string" || !post.trim())) {
      return { state: "pending", reason: PENDING_MESSAGE };
    }
  }
  if (!mediaReady(media)) return { state: "pending", reason: PENDING_MESSAGE };
  if (accountId !== expected.accountId) return { state: "rejected", reason: "账号与本次交付不符，已拒绝回执，未公开发布。" };
  if (version !== expected.version) return { state: "rejected", reason: "版本与本次交付不符，已拒绝回执，未公开发布。" };
  if (expected.target === "xiaohongshu-cn") {
    if (cleanText(readback.title as string) !== cleanText(expected.title)) {
      return { state: "rejected", reason: "未通过标题核对，已拒绝回执，未公开发布。" };
    }
    if (cleanText(readback.body as string) !== cleanText(expected.body)) {
      return { state: "rejected", reason: "未通过正文核对，已拒绝回执，未公开发布。" };
    }
  } else {
    if (cleanText(readback.text as string) !== cleanText(expected.text)) {
      return { state: "rejected", reason: "未通过正文核对，已拒绝回执，未公开发布。" };
    }
    const posts = readback.posts as string[];
    if (posts.length !== expected.posts.length ||
      posts.some((post, index) => cleanText(post) !== cleanText(expected.posts[index]!))) {
      return { state: "rejected", reason: "未通过串帖核对，已拒绝回执，未公开发布。" };
    }
  }
  if (media.length !== expected.media.length) {
    return { state: "rejected", reason: "未通过素材数量核对，已拒绝回执，未公开发布。" };
  }
  for (const [index, item] of media.entries()) {
    const want = expected.media[index]!;
    if (item.sha256 !== want.sha256 || (typeof item.size === "number" && item.size !== want.size)) {
      return { state: "rejected", reason: "未通过素材顺序核对，已拒绝回执，未公开发布。" };
    }
  }
  return { state: "verified" };
}

function completeReadback(expected: HandoffExpectation): HandoffReadback {
  const media = expected.media.map(item => ({ ...item }));
  if (expected.target === "xiaohongshu-cn") {
    return { accountId: expected.accountId, version: expected.version, title: expected.title, body: expected.body, media };
  }
  return { accountId: expected.accountId, version: expected.version, text: expected.text, posts: [...expected.posts], media };
}

export function simulateReadback(input: SimulatorInput): HandoffReadback | null {
  const { expected, scenario } = input;
  if (scenario === "error") throw Error("模拟网络中断，结果未知。");
  if (scenario === "missing") {
    return expected.target === "xiaohongshu-cn" ? { title: expected.title } : { text: expected.text };
  }
  const full = completeReadback(expected);
  if (scenario === "mismatch") {
    return expected.target === "xiaohongshu-cn"
      ? { ...full, body: "被模拟平台改过的正文" }
      : { ...full, text: "Mismatched simulated platform copy." };
  }
  return full;
}

function receiptFrom(expected: HandoffExpectation): HandoffReceipt {
  return {
    accountId: expected.accountId,
    version: expected.version,
    revision: expected.revision,
    digest: expected.digest,
    media: expected.media.map(item => ({ ...item })),
  };
}

export function previewTarget(doc: BilingualDocument, target: HandoffTarget): HandoffPreview {
  const expected = handoffExpectation(doc, target);
  const base = {
    target,
    mode: "local-preview" as const,
    version: expected.version,
    revision: expected.revision,
    account: "本机模拟账号",
    note: "本地预览，未连接平台，未发送任何数据，未写入草稿箱。",
  };
  if (target === "xiaohongshu-cn") {
    return {
      ...base,
      platform: "xiaohongshu",
      label: "小红书中文版",
      approved: doc.xhs.approval === "approved",
      title: doc.xhs.title,
      body: doc.xhs.body,
      tags: [...doc.xhs.tags],
      cards: doc.xhs.cards.length,
    };
  }
  return {
    ...base,
    platform: "x",
    label: "X 英文版",
    approved: doc.x.approval === "approved",
    text: doc.x.text,
    posts: [...doc.x.posts],
    cards: doc.x.includeCards ? doc.x.cards.length : 0,
  };
}

export async function runHandoff(
  doc: BilingualDocument,
  journal: HandoffJournal,
  request: HandoffRequest,
  options: HandoffOptions = {},
): Promise<{ journal: HandoffJournal; results: HandoffResult[] }> {
  const targets = request.targets?.length ? [...new Set(request.targets)] : [...HANDOFF_TARGETS];
  const accountId = (options.accountId ?? DEFAULT_ACCOUNT).trim() || DEFAULT_ACCOUNT;
  const simulator: HandoffSimulator = options.simulator ?? simulateReadback;
  const checkpoints = options.checkpoints;
  const now = options.now ?? (() => new Date());
  const next: HandoffJournal = { schemaVersion: 1, targets: { ...journal.targets } };
  const results: HandoffResult[] = [];
  for (const target of targets) {
    if (target !== "xiaohongshu-cn" && target !== "x-en") throw Error("未知的交付目标。");
    const expected = handoffExpectation(doc, target, accountId);
    const edition = target === "xiaohongshu-cn" ? doc.xhs : doc.x;
    if (edition.approval !== "approved") {
      results.push({
        target, state: "rejected", message: "当前版本尚未核对，未模拟交接。",
        submitted: false, reused: false, revision: expected.revision, version: expected.version,
      });
      continue;
    }
    const prior = next.targets[target];
    const fresh = Boolean(prior && prior.revision === expected.revision && prior.version === expected.version && prior.digest === expected.digest);
    const push = (state: HandoffState, message: string, submitted: boolean, reused: boolean) => {
      results.push({ target, state, message, submitted, reused, revision: expected.revision, version: expected.version });
    };
    if (fresh && prior!.state === "done") {
      push("done", "已核实该版本，本次未重复提交。", false, true);
      continue;
    }
    if (fresh && prior!.state === "pending" && prior!.unknown && request.confirmRetry !== true) {
      push("pending", "上次结果未知，已保持待核实，未自动重发。", false, true);
      continue;
    }
    const action: "submit" | "query" = fresh && prior!.state === "pending" && !prior!.unknown ? "query" : "submit";
    const key = `handoff:${accountId}:${doc.id}:${target}`;
    const op = action === "submit" ? checkpoints?.beginOperation(key) : undefined;
    const attempts = (fresh ? prior!.attempts : 0) + (action === "submit" ? 1 : 0);
    const persist = async (record: HandoffRecord) => {
      next.targets[target] = record;
      await options.persist?.(next);
    };
    await persist({
      target, state: "pending", revision: expected.revision, version: expected.version, digest: expected.digest,
      attempts, at: now().toISOString(),
      message: action === "submit" ? "已记录本地模拟交接意图。" : "正在重新核对已有回执。",
    });
    try {
      const scenario = request.simulate?.[target];
      const readback = await simulator({ target, expected, action, scenario });
      const verdict = verifyHandoffReadback(expected, readback);
      if (action === "submit" && op && checkpoints) checkpoints.resolveOperation(key, op);
      if (verdict.state === "verified") {
        const message = "本地回执已逐项核对一致，未连接平台。";
        await persist({
          target, state: "done", revision: expected.revision, version: expected.version, digest: expected.digest,
          attempts, at: now().toISOString(), message, receipt: receiptFrom(expected),
        });
        push("done", message, action === "submit", false);
      } else if (verdict.state === "rejected") {
        const message = verdict.reason ?? "未通过回执核对，已拒绝。";
        await persist({
          target, state: "rejected", revision: expected.revision, version: expected.version, digest: expected.digest,
          attempts, at: now().toISOString(), message,
        });
        push("rejected", message, action === "submit", false);
      } else {
        const message = verdict.reason ?? PENDING_MESSAGE;
        await persist({
          target, state: "pending", revision: expected.revision, version: expected.version, digest: expected.digest,
          attempts, at: now().toISOString(), message,
        });
        push("pending", message, action === "submit", false);
      }
    } catch {
      if (op && checkpoints) checkpoints.markUnknown(key, op);
      const message = "结果未知，仅查询，未自动重发。";
      await persist({
        target, state: "pending", revision: expected.revision, version: expected.version, digest: expected.digest,
        attempts, at: now().toISOString(), message, unknown: true,
      });
      push("pending", message, true, false);
    }
  }
  return { journal: next, results };
}
