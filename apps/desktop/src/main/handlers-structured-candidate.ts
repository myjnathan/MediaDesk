import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import type { HostGrantLedger } from "../../../../packages/core/src/agent-host/grant-ledger.ts";
import type { IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import { currentCreatorScopeId } from "./creator-account.ts";
import { StructuredCandidateStore } from "./structured-candidate-store.ts";
import { StructuredCandidateAuditStore } from "./structured-candidate-audit-store.ts";
import type { CandidateAuditInput } from "./structured-candidate-audit-store.ts";
import { StructuredCandidateAdoptionService, type AdoptionConfirmResult, type AdoptionPrepareResult } from "./structured-candidate-adoption-service.ts";
import type { CandidateAdoptionSelection } from "./structured-candidate-adoption.ts";
import { StructuredCandidateCreateService, type CandidateCreateConfirm, type CandidateCreatePrepare } from "./structured-candidate-create-service.ts";

const CHANNEL = "dsh:adopt-candidate" as const;
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const FIELDS = ["title", "body", "tags", "cards"] as const;

interface AdoptionServicePort {
  prepare(input: { candidateId: string; workId: string; selection: CandidateAdoptionSelection }): Promise<AdoptionPrepareResult>;
  confirm(actionId: string): Promise<AdoptionConfirmResult>;
  list?(): Promise<Awaited<ReturnType<StructuredCandidateStore["list"]>>>;
  auditList?(): Promise<readonly CandidateAuditInput[]>;
  auditReset?(): Promise<string | null>;
  createPrepare(candidateId: string): Promise<CandidateCreatePrepare>;
  createConfirm(actionId: string): Promise<CandidateCreateConfirm>;
}

export type StructuredCandidateHandlerOptions =
  | { readonly service: AdoptionServicePort }
  | { readonly dataDir: string; readonly storage: StorageDriver; readonly ledger: HostGrantLedger };

function selectionOf(value: unknown): CandidateAdoptionSelection | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.some(key => !(FIELDS as readonly string[]).includes(key)) || Object.values(value).some(flag => typeof flag !== "boolean")) return null;
  if (!Object.values(value).some(flag => flag === true)) return null;
  return Object.fromEntries(FIELDS.map(field => [field, value[field] === true]));
}

export function createStructuredCandidateHandlers(options: StructuredCandidateHandlerOptions): Partial<IpcHandlers> {
  const candidates = "service" in options ? null : new StructuredCandidateStore(options.storage);
  let service: AdoptionServicePort;
  if ("service" in options) service = options.service;
  else {
    const audit = new StructuredCandidateAuditStore(options.storage);
    const adoption = new StructuredCandidateAdoptionService({
      dataDir: options.dataDir, ledger: options.ledger, candidates: candidates!, audit,
      accountId: () => currentCreatorScopeId(options.dataDir),
    });
    const creators = new StructuredCandidateCreateService({
      dataDir: options.dataDir, ledger: options.ledger, candidates: candidates!, audit,
      accountId: () => currentCreatorScopeId(options.dataDir),
    });
    service = {
      prepare: input => adoption.prepare(input),
      confirm: actionId => adoption.confirm(actionId),
      createPrepare: candidateId => creators.prepare(candidateId),
      createConfirm: actionId => creators.confirm(actionId),
      auditList: async () => {
        const accountId = await currentCreatorScopeId(options.dataDir);
        return await audit.list(accountId);
      },
      auditReset: async () => {
        const accountId = await currentCreatorScopeId(options.dataDir);
        return await audit.backupAndReset(accountId);
      },
    list: async () => {
      const accountId = await currentCreatorScopeId(options.dataDir);
      return await candidates!.list(accountId);
    },
    };
  }
  return {
    [CHANNEL]: async (input): ReturnType<IpcHandlers[typeof CHANNEL]> => {
      if (!isRecord(input)) return fail("INVALID_PAYLOAD");
      if (input.op === "list") return ok({ status: "listed", candidates: service.list ? await service.list() : [] });
      if (input.op === "audit-list") return ok({ status: "listed", events: service.auditList ? await service.auditList() : [] });
      if (input.op === "audit-reset") {
        if (!service.auditReset) return fail("INTERNAL_ERROR", "当前无法修复审计索引。");
        return ok({ status: "checked", backupKey: await service.auditReset() });
      }
      if (input.op === "create-prepare") {
        if (typeof input.candidateId !== "string" || !HASH.test(input.candidateId)) return fail("INVALID_PAYLOAD");
        return ok(await service.createPrepare(input.candidateId));
      }
      if (input.op === "create-confirm") {
        if (typeof input.actionId !== "string" || !ID.test(input.actionId)) return fail("INVALID_PAYLOAD");
        const created = await service.createConfirm(input.actionId);
        if (created.status === "created" || created.status === "existing") return ok(created);
        if (created.status === "conflict") return fail("REQUEST_CONFLICT", "候选或新建目标已变化，请重新审阅。");
        if (created.status === "indeterminate") return fail("CONFIRM_RETRY_REQUIRED", created.message);
        return fail("INTERNAL_ERROR", "当前账号不可用，无法新建草稿。");
      }
      if (input.op === "prepare") {
        const selection = selectionOf(input.selection);
        if (typeof input.candidateId !== "string" || !HASH.test(input.candidateId)
          || typeof input.workId !== "string" || !ID.test(input.workId) || !selection) return fail("INVALID_PAYLOAD");
        return ok(await service.prepare({ candidateId: input.candidateId, workId: input.workId, selection }));
      }
      if (input.op !== "confirm" || typeof input.actionId !== "string" || !ID.test(input.actionId)) return fail("INVALID_PAYLOAD");
      const result = await service.confirm(input.actionId);
      if (result.status === "adopted") return ok(result);
      if (result.status === "conflict") return fail("REQUEST_CONFLICT", "采纳计划或作品修订已变化，请重新审阅。");
      if (result.status === "indeterminate") return fail("CONFIRM_RETRY_REQUIRED", result.message);
      return fail("INTERNAL_ERROR", "当前账号不可用，无法确认采纳。");
    },
  };
}
