import type { BilingualDocument, BilingualEdit, BilingualEditionName } from "../shared/bilingual.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import {
  approveEdition,
  createBilingualDocument,
  editBilingualEdition,
  parseGeneratedEdition,
  reorderEditionCard,
  restoreEdition,
  setEditionCardLock,
} from "./bilingual-editions.ts";
import {
  bilingualErrorMessage,
  listBilingualDocuments,
  loadBilingualDocument,
  saveBilingualDocument,
} from "./bilingual-store.ts";

function parseEdit(raw: unknown): BilingualEdit {
  if (!isRecord(raw)) throw Error("编辑内容无效。");
  const edit: BilingualEdit = {};
  const pick = (key: "cardId" | "title" | "caption" | "deckTitle" | "body" | "text") => {
    const value = raw[key];
    if (value === undefined) return;
    if (typeof value !== "string") throw Error("编辑内容无效。");
    (edit as Record<string, unknown>)[key] = value;
  };
  pick("cardId"); pick("title"); pick("caption"); pick("deckTitle"); pick("body"); pick("text");
  if (raw.pageIndex !== undefined) {
    if (typeof raw.pageIndex !== "number" || !Number.isInteger(raw.pageIndex)) throw Error("页码不符。");
    edit.pageIndex = raw.pageIndex;
  }
  if (raw.source !== undefined) {
    if (raw.source !== "chat" && raw.source !== "manual") throw Error("编辑来源无效。");
    edit.source = raw.source;
  }
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.some(tag => typeof tag !== "string")) throw Error("话题格式无效。");
    edit.tags = raw.tags as string[];
  }
  if (raw.posts !== undefined) {
    if (!Array.isArray(raw.posts) || raw.posts.some(post => typeof post !== "string")) throw Error("串帖格式无效。");
    edit.posts = raw.posts as string[];
  }
  if (raw.includeCards !== undefined) {
    if (typeof raw.includeCards !== "boolean") throw Error("图卡开关无效。");
    edit.includeCards = raw.includeCards;
  }
  return edit;
}

function editionName(value: unknown): BilingualEditionName {
  if (value !== "xhs" && value !== "x") throw Error("未知的平台版本。");
  return value;
}

export function composerWorks(deps: DesktopIpcDependencies) {
  return async (payload: Record<string, unknown>): Promise<IpcResult<unknown>> => {
    if (!deps.dataDir) return fail("INVALID_PAYLOAD");
    const dataDir = deps.dataDir;
    try {
      const op = String(payload.op);
      if (op === "bilingual-save") {
        if (typeof payload.goal !== "string") return fail("INVALID_PAYLOAD");
        const edition = parseGeneratedEdition(payload.edition);
        const doc = createBilingualDocument(edition, {
          goal: payload.goal,
          notice: typeof payload.notice === "string" ? payload.notice : undefined,
          sources: payload.sources,
        });
        await saveBilingualDocument(dataDir, doc);
        return ok(doc);
      }
      if (op === "bilingual-list") return ok(await listBilingualDocuments(dataDir));
      if (typeof payload.id !== "string") return fail("INVALID_PAYLOAD");
      const doc: BilingualDocument | null = await loadBilingualDocument(dataDir, payload.id);
      if (op === "bilingual-load") return doc ? ok(doc) : fail("EDIT_FAILED", "未找到双语作品。");
      if (!doc) return fail("EDIT_FAILED", "未找到双语作品。");
      const edition = editionName(payload.edition);
      let next: BilingualDocument;
      if (op === "bilingual-edit") next = editBilingualEdition(doc, edition, parseEdit(payload.edit));
      else if (op === "bilingual-reorder") {
        if (typeof payload.cardId !== "string" || typeof payload.delta !== "number") return fail("INVALID_PAYLOAD");
        next = reorderEditionCard(doc, edition, payload.cardId, payload.delta);
      } else if (op === "bilingual-lock") {
        if (typeof payload.cardId !== "string" || typeof payload.locked !== "boolean") return fail("INVALID_PAYLOAD");
        next = setEditionCardLock(doc, edition, payload.cardId, payload.locked);
      } else if (op === "bilingual-restore") {
        if (typeof payload.revision !== "number") return fail("INVALID_PAYLOAD");
        next = restoreEdition(doc, edition, payload.revision);
      } else if (op === "bilingual-approve") {
        if (typeof payload.revision !== "number") return fail("INVALID_PAYLOAD");
        next = approveEdition(doc, edition, payload.revision);
      } else return fail("INVALID_PAYLOAD");
      if (next !== doc) await saveBilingualDocument(dataDir, next);
      return ok(next);
    } catch (error) {
      return fail("EDIT_FAILED", bilingualErrorMessage(error));
    }
  };
}
