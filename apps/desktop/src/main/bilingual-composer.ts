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
  withBilingualDocLock,
} from "./bilingual-store.ts";
import { currentCreatorAccountId } from "./creator-account.ts";
import { accountLocation, assertNoSymlinks, readLibraryDoc, withLock } from "./creator-library-store.ts";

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

interface SaveAttachmentScope {
  folderIds: string[];
  unscoped: boolean;
}

function parseSaveAttachmentScope(raw: unknown): SaveAttachmentScope | null {
  if (raw === undefined) return null;
  if (!isRecord(raw) || !Array.isArray(raw.folderIds) || raw.folderIds.length > 64 ||
      raw.folderIds.some((id) => typeof id !== "string" || !id || id.length > 200) ||
      (raw.unscoped !== undefined && typeof raw.unscoped !== "boolean")) {
    throw Error("引用授权范围无效，未保存作品。");
  }
  return { folderIds: [...new Set(raw.folderIds as string[])], unscoped: raw.unscoped === true };
}

async function saveWithAttachmentScope(
  dataDir: string,
  accountId: string | null,
  doc: BilingualDocument,
  scope: SaveAttachmentScope | null,
): Promise<void> {
  if (!scope) {
    await saveBilingualDocument(dataDir, doc, accountId);
    return;
  }
  if (scope.unscoped) throw Error("引用的旧版专题无法核对授权，请重新选择资料后再保存。");
  if (scope.folderIds.length === 0) {
    await saveBilingualDocument(dataDir, doc, accountId);
    return;
  }
  const location = accountLocation(dataDir, "library.json", accountId);
  await withLock(location.file, async () => {
    await assertNoSymlinks(location);
    const library = await readLibraryDoc(location.file);
    const active = new Set(library.folders.filter((folder) => !folder.revokedAt).map((folder) => folder.id));
    if (scope.folderIds.some((id) => !active.has(id))) {
      throw Error("引用的资料已撤销授权或不属于当前身份，请重新选择资料后再保存。");
    }
    await saveBilingualDocument(dataDir, doc, accountId);
  });
}

export function composerWorks(deps: DesktopIpcDependencies) {
  return async (payload: Record<string, unknown>): Promise<IpcResult<unknown>> => {
    if (!deps.dataDir) return fail("INVALID_PAYLOAD");
    const dataDir = deps.dataDir;
    try {
      const accountId = await currentCreatorAccountId(dataDir);
      const op = String(payload.op);
      if (op === "bilingual-save") {
        if (typeof payload.goal !== "string") return fail("INVALID_PAYLOAD");
        const edition = parseGeneratedEdition(payload.edition);
        const attachmentScope = parseSaveAttachmentScope(payload.attachmentScope);
        const doc = createBilingualDocument(edition, {
          goal: payload.goal,
          notice: typeof payload.notice === "string" ? payload.notice : undefined,
          sources: payload.sources,
        });
        await saveWithAttachmentScope(dataDir, accountId, doc, attachmentScope);
        return ok(doc);
      }
      if (op === "bilingual-list") return ok(await listBilingualDocuments(dataDir, accountId));
      if (typeof payload.id !== "string") return fail("INVALID_PAYLOAD");
      const id = payload.id;
      if (op === "bilingual-load") {
        const doc: BilingualDocument | null = await loadBilingualDocument(dataDir, id, accountId);
        return doc ? ok(doc) : fail("EDIT_FAILED", "未找到双语作品。");
      }
      if (
        op !== "bilingual-edit" && op !== "bilingual-reorder" && op !== "bilingual-lock" &&
        op !== "bilingual-restore" && op !== "bilingual-approve"
      ) return fail("INVALID_PAYLOAD");
      if (op === "bilingual-edit") parseEdit(payload.edit);
      else if (op === "bilingual-reorder") {
        if (typeof payload.cardId !== "string" || typeof payload.delta !== "number") return fail("INVALID_PAYLOAD");
      } else if (op === "bilingual-lock") {
        if (typeof payload.cardId !== "string" || typeof payload.locked !== "boolean") return fail("INVALID_PAYLOAD");
      } else if (typeof payload.revision !== "number") return fail("INVALID_PAYLOAD");
      const next = await withBilingualDocLock(dataDir, accountId, id, async () => {
        const doc: BilingualDocument | null = await loadBilingualDocument(dataDir, id, accountId);
        if (!doc) throw Error("未找到双语作品。");
        const edition = editionName(payload.edition);
        let nextDoc: BilingualDocument;
        if (op === "bilingual-edit") nextDoc = editBilingualEdition(doc, edition, parseEdit(payload.edit));
        else if (op === "bilingual-reorder") nextDoc = reorderEditionCard(doc, edition, payload.cardId as string, payload.delta as number);
        else if (op === "bilingual-lock") nextDoc = setEditionCardLock(doc, edition, payload.cardId as string, payload.locked as boolean);
        else if (op === "bilingual-restore") nextDoc = restoreEdition(doc, edition, payload.revision as number);
        else nextDoc = approveEdition(doc, edition, payload.revision as number);
        if (nextDoc !== doc) await saveBilingualDocument(dataDir, nextDoc, accountId);
        return nextDoc;
      });
      return ok(next);
    } catch (error) {
      return fail("EDIT_FAILED", bilingualErrorMessage(error));
    }
  };
}
