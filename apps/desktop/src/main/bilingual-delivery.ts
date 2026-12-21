import type {
  HandoffFailure,
  HandoffJournal,
  HandoffRecord,
  HandoffState,
  HandoffTarget,
} from "../shared/bilingual.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import { StoryCheckpointStore } from "./story-checkpoint.ts";
import {
  bilingualDocDir,
  bilingualErrorMessage,
  loadBilingualDocument,
  readDocFile,
  withBilingualDocLock,
  writeDocFile,
} from "./bilingual-store.ts";
import { currentCreatorAccountId } from "./creator-account.ts";
import { previewTarget, runHandoff, type HandoffRequest } from "./bilingual-handoff.ts";

const JOURNAL_FILE = "handoff.json";

export function emptyHandoffJournal(): HandoffJournal {
  return { schemaVersion: 1, targets: {} };
}

function parseRecord(raw: unknown, target: HandoffTarget): HandoffRecord {
  if (!isRecord(raw)) throw Error("交接记录损坏，未自动重发。");
  const states: HandoffState[] = ["idle", "pending", "rejected", "done"];
  if (typeof raw.state !== "string" || !states.includes(raw.state as HandoffState)) throw Error("交接记录损坏，未自动重发。");
  if (typeof raw.revision !== "number" || !Number.isInteger(raw.revision) || typeof raw.version !== "string" || typeof raw.digest !== "string") {
    throw Error("交接记录损坏，未自动重发。");
  }
  if (typeof raw.attempts !== "number" || !Number.isInteger(raw.attempts) || typeof raw.at !== "string" || typeof raw.message !== "string") {
    throw Error("交接记录损坏，未自动重发。");
  }
  if (raw.unknown !== undefined && typeof raw.unknown !== "boolean") throw Error("交接记录损坏，未自动重发。");
  const record: HandoffRecord = {
    target,
    state: raw.state as HandoffState,
    revision: raw.revision,
    version: raw.version,
    digest: raw.digest,
    attempts: raw.attempts,
    at: raw.at,
    message: raw.message,
    ...(raw.unknown ? { unknown: true } : {}),
  };
  if (raw.receipt !== undefined) {
    if (!isRecord(raw.receipt) || typeof raw.receipt.accountId !== "string" || typeof raw.receipt.version !== "string") {
      throw Error("交接记录损坏，未自动重发。");
    }
    record.receipt = raw.receipt as unknown as HandoffRecord["receipt"];
  }
  return record;
}

async function readHandoffJournal(dir: string): Promise<HandoffJournal> {
  const bytes = await readDocFile(dir, JOURNAL_FILE, 256 * 1024);
  if (!bytes) return emptyHandoffJournal();
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw Error("交接记录损坏，未自动重发。");
  }
  if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !isRecord(parsed.targets)) throw Error("交接记录损坏，未自动重发。");
  const journal = emptyHandoffJournal();
  for (const [key, value] of Object.entries(parsed.targets)) {
    if (key !== "xiaohongshu-cn" && key !== "x-en") throw Error("交接记录损坏，未自动重发。");
    journal.targets[key] = parseRecord(value, key);
  }
  return journal;
}

async function writeHandoffJournal(dir: string, journal: HandoffJournal): Promise<void> {
  await writeDocFile(dir, JOURNAL_FILE, JSON.stringify(journal, null, 2));
}

function parseHandoffRequest(payload: Record<string, unknown>): HandoffRequest {
  const request: HandoffRequest = {};
  if (payload.targets !== undefined) {
    if (!Array.isArray(payload.targets) || payload.targets.some(target => target !== "xiaohongshu-cn" && target !== "x-en")) {
      throw Error("交付目标无效。");
    }
    request.targets = payload.targets as HandoffTarget[];
  }
  if (payload.simulate !== undefined) {
    if (!isRecord(payload.simulate)) throw Error("模拟参数无效。");
    const simulate: Partial<Record<HandoffTarget, HandoffFailure>> = {};
    for (const [key, value] of Object.entries(payload.simulate)) {
      if (key !== "xiaohongshu-cn" && key !== "x-en") throw Error("模拟参数无效。");
      if (value !== "mismatch" && value !== "missing" && value !== "error") throw Error("模拟参数无效。");
      simulate[key] = value;
    }
    request.simulate = simulate;
  }
  if (payload.confirmRetry === true) request.confirmRetry = true;
  return request;
}

export function deliveryWorks(deps: DesktopIpcDependencies) {
  const checkpoints = deps.checkpoints ?? new StoryCheckpointStore(Date.now, deps.storage);
  return async (payload: Record<string, unknown>): Promise<IpcResult<unknown>> => {
    const dataDir = deps.dataDir;
    if (!dataDir || typeof payload.id !== "string") return fail("INVALID_PAYLOAD");
    const id = payload.id;
    try {
      const accountId = await currentCreatorAccountId(dataDir);
      return await withBilingualDocLock(dataDir, accountId, id, async () => {
        const doc = await loadBilingualDocument(dataDir, id, accountId);
        if (!doc) return fail("EDIT_FAILED", "未找到双语作品。");
        const action = String(payload.action ?? "status");
        const dir = await bilingualDocDir(dataDir, id, accountId);
        if (action === "preview") {
          const target = payload.target;
          if (target !== "xiaohongshu-cn" && target !== "x-en") return fail("INVALID_PAYLOAD");
          return ok(previewTarget(doc, target));
        }
        const journal = await readHandoffJournal(dir);
        if (action === "status") return ok({ journal });
        if (action !== "handoff") return fail("INVALID_PAYLOAD");
        const request = parseHandoffRequest(payload);
        const outcome = await runHandoff(doc, journal, request, {
          accountId: accountId ?? "default",
          checkpoints,
          persist: next => writeHandoffJournal(dir, next),
        });
        return ok({ ...outcome, simulated: true, network: "none" });
      });
    } catch (error) {
      return fail("EDIT_FAILED", bilingualErrorMessage(error));
    }
  };
}
