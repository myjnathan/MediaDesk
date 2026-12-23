import { StorageError, type StorageDriver } from "../storage/storage-driver.ts";
import type { HarnessSandboxPolicy } from "./sandbox-policy.ts";
import {
  HarnessError,
  type HarnessEvent,
  type HarnessEventInput,
  type HarnessEventType,
  type HarnessSessionInput,
  type HarnessSessionStatus,
  type HarnessSnapshot,
  type HarnessStepError,
  type HarnessStepState,
} from "./types.ts";

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ACTION_PATTERN = /^[a-z][a-z0-9.-]{0,63}$/;
const EVENT_TYPES = new Set<HarnessEventType>([
  "session.created", "step.started", "step.completed", "step.failed", "step.unknown",
  "step.requeued", "session.paused", "session.resumed", "session.cancelled",
]);
const SESSION_STATUSES = new Set<HarnessSessionStatus>(["running", "paused", "blocked", "completed", "cancelled"]);
const storageLocks = new WeakMap<StorageDriver, Promise<unknown>>();

interface StoredLog {
  version: 1;
  id: string;
  events: HarnessEvent[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function iso(value: unknown, fallback: Date): string {
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  } else if (value === undefined) {
    return fallback.toISOString();
  }
  throw new HarnessError("HARNESS_INVALID_SESSION", "invalid timestamp");
}

function keyOf(id: string): string {
  return `harness/sessions/${id}.json`;
}

async function withStorageLock<T>(storage: StorageDriver, action: () => Promise<T>): Promise<T> {
  const previous = storageLocks.get(storage) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(action);
  storageLocks.set(storage, next);
  try {
    return await next;
  } finally {
    if (storageLocks.get(storage) === next) storageLocks.delete(storage);
  }
}

async function readStoredJson(storage: StorageDriver, key: string): Promise<unknown | null> {
  try {
    return await storage.readJson(key);
  } catch (error) {
    if (error instanceof StorageError && error.code === "corrupt_json") {
      throw new HarnessError("HARNESS_CORRUPT_LOG", "persisted harness session JSON is corrupt");
    }
    throw new HarnessError("HARNESS_STORAGE_FAILED", error instanceof Error ? error.message : "session storage read failed");
  }
}

function validateStep(input: unknown): HarnessStepState {
  if (!isRecord(input) || typeof input.id !== "string" || !ID_PATTERN.test(input.id) ||
    typeof input.title !== "string" || !input.title.trim() ||
    typeof input.action !== "string" || !ACTION_PATTERN.test(input.action)) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid step definition");
  }
  if (input.timeoutMs !== undefined && (typeof input.timeoutMs !== "number" || !Number.isFinite(input.timeoutMs) ||
    input.timeoutMs <= 0 || input.timeoutMs > 2_147_483_647)) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid step timeout");
  }
  const step: HarnessStepState = {
    id: input.id,
    title: input.title.trim(),
    action: input.action,
    status: "queued",
    attempts: 0,
  };
  if (input.input !== undefined) step.input = structuredClone(input.input);
  if (input.timeoutMs !== undefined) step.timeoutMs = input.timeoutMs;
  return step;
}

function validateInput(input: HarnessSessionInput): void {
  if (!isRecord(input) || typeof input.id !== "string" || !ID_PATTERN.test(input.id) ||
    typeof input.goal !== "string" || !input.goal.trim() || input.goal.length > 4000) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid session id or goal");
  }
  if (input.accountId !== undefined && input.accountId !== null && typeof input.accountId !== "string") {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid account id");
  }
  if (!Array.isArray(input.steps) || input.steps.length === 0) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "session requires at least one step");
  }
  const ids = new Set<string>();
  for (const step of input.steps) {
    const validated = validateStep(step);
    if (ids.has(validated.id)) throw new HarnessError("HARNESS_INVALID_SESSION", "duplicate step id");
    ids.add(validated.id);
  }
  if (!isRecord(input.sandbox) || typeof input.sandbox.workspaceRoot !== "string" || !input.sandbox.workspaceRoot) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid sandbox policy");
  }
  if (input.sandbox.mode !== undefined && input.sandbox.mode !== "read-only" && input.sandbox.mode !== "workspace-write") {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid sandbox mode");
  }
  if (input.sandbox.additionalWritableRoots !== undefined &&
    (!Array.isArray(input.sandbox.additionalWritableRoots) ||
      input.sandbox.additionalWritableRoots.some((root) => typeof root !== "string" || !root))) {
    throw new HarnessError("HARNESS_INVALID_SESSION", "invalid additional writable roots");
  }
}

function cloneSnapshot(snapshot: HarnessSnapshot): HarnessSnapshot {
  return structuredClone(snapshot);
}

function stepFor(snapshot: HarnessSnapshot, event: HarnessEvent): HarnessStepState {
  const index = snapshot.steps.findIndex((step) => step.id === event.stepId);
  if (index < 0) throw new HarnessError("HARNESS_INVALID_EVENT", "unknown step id");
  return snapshot.steps[index]!;
}

function errorPayload(value: unknown): HarnessStepError {
  if (!isRecord(value) || typeof value.code !== "string" || !value.code || typeof value.message !== "string" ||
    typeof value.unknown !== "boolean") {
    throw new HarnessError("HARNESS_INVALID_EVENT", "step error payload is invalid");
  }
  return { code: value.code, message: value.message, unknown: value.unknown };
}

function fold(snapshot: HarnessSnapshot | null, event: HarnessEvent): HarnessSnapshot {
  if (event.type === "session.created") {
    if (snapshot || !isRecord(event.data) || typeof event.data.goal !== "string" ||
      !isRecord(event.data.sandbox) || !Array.isArray(event.data.steps)) {
      throw new HarnessError("HARNESS_INVALID_EVENT", "session creation payload is invalid");
    }
    const sandbox = event.data.sandbox;
    validateInput({
      id: event.data.id as string,
      goal: event.data.goal,
      accountId: event.data.accountId as string | null | undefined,
      steps: event.data.steps as HarnessSessionInput["steps"],
      sandbox: sandbox as unknown as HarnessSandboxPolicy,
    });
    const mode = sandbox.mode === "workspace-write" ? "workspace-write" : "read-only";
    const root = sandbox.workspaceRoot as string;
    const additional = Array.isArray(sandbox.additionalWritableRoots)
      ? sandbox.additionalWritableRoots as string[]
      : [];
    const accountId = typeof event.data.accountId === "string" ? event.data.accountId : null;
    return {
      version: 1,
      id: String(event.data.id),
      goal: event.data.goal,
      accountId,
      createdAt: event.at,
      updatedAt: event.at,
      sandbox: { mode, workspaceRoot: root, additionalWritableRoots: additional },
      status: "running",
      steps: event.data.steps.map(validateStep),
    };
  }
  if (!snapshot) throw new HarnessError("HARNESS_INVALID_EVENT", "event before session creation");
  const next = cloneSnapshot(snapshot);
  next.updatedAt = event.at;

  if (event.type === "session.paused") {
    if (next.status !== "running") throw new HarnessError("HARNESS_INVALID_EVENT", "only running session can pause");
    next.status = "paused";
  } else if (event.type === "session.resumed") {
    if (next.status !== "paused") throw new HarnessError("HARNESS_INVALID_EVENT", "only paused session can resume");
    next.status = next.steps.every((item) => item.status === "completed") ? "completed" : "running";
  } else if (event.type === "session.cancelled") {
    if (next.status !== "running" && next.status !== "paused" && next.status !== "blocked") {
      throw new HarnessError("HARNESS_INVALID_EVENT", "session cannot be cancelled in its current state");
    }
    next.status = "cancelled";
  } else if (event.type === "step.started") {
    if (next.status !== "running") throw new HarnessError("HARNESS_INVALID_EVENT", "session is not running");
    if (typeof event.operationId !== "string" || !event.operationId) throw new HarnessError("HARNESS_INVALID_EVENT", "missing operation id");
    const step = stepFor(next, event);
    if (step.status !== "queued") throw new HarnessError("HARNESS_INVALID_EVENT", "only queued step can start");
    step.status = "running";
    step.attempts += 1;
    step.operationId = event.operationId;
    step.startedAt = event.at;
    delete step.completedAt;
    delete step.result;
    delete step.error;
  } else if (event.type === "step.completed") {
    const step = stepFor(next, event);
    if (step.status !== "running" || step.operationId !== event.operationId ||
      (next.status !== "running" && next.status !== "paused" && next.status !== "cancelled")) {
      throw new HarnessError("HARNESS_INVALID_EVENT", "step completion does not match a running step");
    }
    step.status = "completed";
    step.completedAt = event.at;
    step.result = event.data && "result" in event.data ? structuredClone(event.data.result) : undefined;
    delete step.error;
    if ((next.status === "running" || next.status === "paused") &&
      next.steps.every((item) => item.status === "completed")) next.status = "completed";
  } else if (event.type === "step.failed" || event.type === "step.unknown") {
    const step = stepFor(next, event);
    if (step.status !== "running" || step.operationId !== event.operationId ||
      (next.status !== "running" && next.status !== "paused" && next.status !== "cancelled")) {
      throw new HarnessError("HARNESS_INVALID_EVENT", "step error does not match a running step");
    }
    const error = errorPayload(event.data?.error);
    if ((event.type === "step.unknown") !== error.unknown) {
      throw new HarnessError("HARNESS_INVALID_EVENT", "step event disagrees with error uncertainty");
    }
    step.status = event.type === "step.unknown" ? "unknown" : "failed";
    step.error = error;
    step.completedAt = event.at;
    if (next.status === "running" || next.status === "paused") next.status = "blocked";
  } else if (event.type === "step.requeued") {
    if (next.status !== "blocked") throw new HarnessError("HARNESS_INVALID_EVENT", "only blocked session can requeue");
    const step = stepFor(next, event);
    if (step.status !== "unknown" && step.status !== "failed") {
      throw new HarnessError("HARNESS_INVALID_EVENT", "only failed or unknown step can requeue");
    }
    step.status = "queued";
    delete step.operationId;
    delete step.startedAt;
    delete step.completedAt;
    delete step.result;
    delete step.error;
    next.status = "running";
  } else {
    throw new HarnessError("HARNESS_INVALID_EVENT", "unsupported event");
  }
  return next;
}

function validateEvent(raw: unknown, expectedSeq: number): HarnessEvent {
  if (!isRecord(raw) || raw.seq !== expectedSeq || typeof raw.at !== "string" || Number.isNaN(Date.parse(raw.at)) ||
    typeof raw.type !== "string" || !EVENT_TYPES.has(raw.type as HarnessEventType)) {
    throw new HarnessError("HARNESS_CORRUPT_LOG", "event sequence, timestamp or type is invalid");
  }
  const event: HarnessEvent = { seq: expectedSeq, at: raw.at, type: raw.type as HarnessEventType };
  if (raw.stepId !== undefined) {
    if (typeof raw.stepId !== "string") throw new HarnessError("HARNESS_CORRUPT_LOG", "invalid event step id");
    event.stepId = raw.stepId;
  }
  if (raw.operationId !== undefined) {
    if (typeof raw.operationId !== "string") throw new HarnessError("HARNESS_CORRUPT_LOG", "invalid operation id");
    event.operationId = raw.operationId;
  }
  if (raw.data !== undefined) {
    if (!isRecord(raw.data)) throw new HarnessError("HARNESS_CORRUPT_LOG", "invalid event data");
    event.data = structuredClone(raw.data);
  }
  return event;
}

function decodeRecord(raw: unknown, expectedId: string): { events: HarnessEvent[]; snapshot: HarnessSnapshot } {
  if (!isRecord(raw) || raw.version !== 1 || raw.id !== expectedId || !Array.isArray(raw.events) || raw.events.length === 0) {
    throw new HarnessError("HARNESS_CORRUPT_LOG", "invalid stored session header");
  }
  const events: HarnessEvent[] = [];
  let snapshot: HarnessSnapshot | null = null;
  try {
    for (let index = 0; index < raw.events.length; index += 1) {
      const value = raw.events[index];
      const event = validateEvent(value, index + 1);
      snapshot = fold(snapshot, event);
      events.push(event);
    }
  } catch (error) {
    if (error instanceof HarnessError && error.code === "HARNESS_CORRUPT_LOG") throw error;
    throw new HarnessError("HARNESS_CORRUPT_LOG", error instanceof Error ? error.message : "invalid event log");
  }
  if (!isRecord(snapshot) || snapshot.id !== expectedId || !SESSION_STATUSES.has(snapshot.status)) {
    throw new HarnessError("HARNESS_CORRUPT_LOG", "log did not produce a valid snapshot");
  }
  return { events, snapshot };
}

export class HarnessSession {
  readonly #storage: StorageDriver;
  readonly #id: string;
  #events: HarnessEvent[];
  #snapshot: HarnessSnapshot;

  private constructor(storage: StorageDriver, id: string, events: HarnessEvent[], snapshot: HarnessSnapshot) {
    this.#storage = storage;
    this.#id = id;
    this.#events = events;
    this.#snapshot = snapshot;
  }

  static async create(storage: StorageDriver, input: HarnessSessionInput, now = new Date()): Promise<HarnessSession> {
    validateInput(input);
    return withStorageLock(storage, async () => {
      const key = keyOf(input.id);
      if ((await readStoredJson(storage, key)) !== null) {
        throw new HarnessError("HARNESS_SESSION_EXISTS", "harness session already exists");
      }
      const at = iso(input.createdAt, now);
      const createdAt = input.createdAt === undefined ? now : new Date(at);
      const event: HarnessEvent = {
      seq: 1,
      at,
      type: "session.created",
      data: {
        id: input.id,
        goal: input.goal.trim(),
        accountId: input.accountId ?? null,
        sandbox: {
          mode: input.sandbox.mode ?? "read-only",
          workspaceRoot: input.sandbox.workspaceRoot,
          additionalWritableRoots: [...(input.sandbox.additionalWritableRoots ?? [])],
        },
        steps: input.steps.map((step) => {
          const copy = validateStep(step);
          return {
            id: copy.id, title: copy.title, action: copy.action,
            ...(copy.input === undefined ? {} : { input: copy.input }),
            ...(copy.timeoutMs === undefined ? {} : { timeoutMs: copy.timeoutMs }),
          };
        }),
      },
      };
      const log: StoredLog = { version: 1, id: input.id, events: [event] };
      const snapshot = fold(null, event);
      snapshot.createdAt = createdAt.toISOString();
      snapshot.updatedAt = at;
      await storage.writeJson(key, log);
      return new HarnessSession(storage, input.id, [event], snapshot);
    });
  }

  static async load(storage: StorageDriver, id: string): Promise<HarnessSession> {
    if (typeof id !== "string" || !ID_PATTERN.test(id)) {
      throw new HarnessError("HARNESS_SESSION_NOT_FOUND", "invalid harness session id");
    }
    const raw = await readStoredJson(storage, keyOf(id));
    if (raw === null) throw new HarnessError("HARNESS_SESSION_NOT_FOUND", "harness session was not found");
    const decoded = decodeRecord(raw, id);
    return new HarnessSession(storage, id, decoded.events, decoded.snapshot);
  }

  events(): HarnessEvent[] {
    return structuredClone(this.#events);
  }

  snapshot(): HarnessSnapshot {
    return structuredClone(this.#snapshot);
  }

  async append(input: HarnessEventInput, now = new Date()): Promise<HarnessSnapshot> {
    return withStorageLock(this.#storage, async () => {
      const raw = await readStoredJson(this.#storage, keyOf(this.#id));
      if (raw === null) throw new HarnessError("HARNESS_SESSION_NOT_FOUND", "harness session disappeared");
      const current = decodeRecord(raw, this.#id);
      if (!EVENT_TYPES.has(input.type)) throw new HarnessError("HARNESS_INVALID_EVENT", "unknown event type");
      const event: HarnessEvent = {
        seq: current.events.length + 1,
        at: now.toISOString(),
        type: input.type,
        ...(input.stepId === undefined ? {} : { stepId: input.stepId }),
        ...(input.operationId === undefined ? {} : { operationId: input.operationId }),
        ...(input.data === undefined ? {} : { data: structuredClone(input.data) }),
      };
      const snapshot = fold(current.snapshot, event);
      const log: StoredLog = { version: 1, id: this.#id, events: [...current.events, event] };
      await this.#storage.writeJson(keyOf(this.#id), log);
      this.#events = log.events;
      this.#snapshot = snapshot;
      return structuredClone(snapshot);
    });
  }
}
