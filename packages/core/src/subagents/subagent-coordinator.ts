export type SubagentState =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface SubagentRecord {
  id: string;
  type: string;
  state: SubagentState;
  progress: string[];
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  input?: unknown;
  result?: unknown;
  error?: string;
}

export interface SubagentContext {
  signal: AbortSignal;
  emit(message: string): void;
}

export type SubagentHandler = (
  input: unknown,
  context: SubagentContext,
) => unknown | Promise<unknown>;

export interface SubagentHandle {
  id: string;
  done: Promise<SubagentRecord>;
}

export interface SubagentCoordinatorOptions {
  now?: () => Date;
  maxConcurrent?: number;
}

export class SubagentError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`SubagentError: ${code}: ${message}`);
    this.name = "SubagentError";
    this.code = code;
  }
}

interface InternalEntry {
  record: SubagentRecord;
  controller: AbortController;
  done: Promise<SubagentRecord>;
  resolve: (record: SubagentRecord) => void;
  handler: SubagentHandler;
  cancelRequested: boolean;
}

type StateListener = (record: SubagentRecord) => void;
type ProgressListener = (record: SubagentRecord, message?: string) => void;

const TERMINAL_STATES: ReadonlySet<SubagentState> = new Set([
  "succeeded",
  "failed",
  "cancelled",
]);

function defaultMaxConcurrent(): number {
  return 4;
}

export class SubagentCoordinator {
  readonly #handlers = new Map<string, SubagentHandler>();
  readonly #entries = new Map<string, InternalEntry>();
  readonly #queue: string[] = [];
  readonly #stateListeners = new Set<StateListener>();
  readonly #progressListeners = new Set<ProgressListener>();
  readonly #now: () => Date;
  readonly #maxConcurrent: number;
  #active = 0;
  #nextId = 1;
  #closed = false;

  constructor(options: SubagentCoordinatorOptions = {}) {
    this.#now = options.now ?? (() => new Date());
    const configured = options.maxConcurrent ?? defaultMaxConcurrent();
    this.#maxConcurrent = Math.max(1, Math.floor(configured));
  }

  register(type: string, handler: SubagentHandler): void {
    if (typeof type !== "string" || type.trim().length === 0) {
      throw new SubagentError("invalid_type", "subagent type must be a non-empty string");
    }
    if (typeof handler !== "function") {
      throw new SubagentError("invalid_handler", "subagent handler must be a function");
    }
    if (this.#handlers.has(type)) {
      throw new SubagentError("duplicate_type", `subagent type ${type} is already registered`);
    }
    this.#handlers.set(type, handler);
  }

  submit(type: string, input?: unknown): SubagentHandle {
    if (this.#closed) {
      throw new SubagentError("closed", "coordinator is closed");
    }
    const handler = this.#handlers.get(type);
    if (!handler) {
      throw new SubagentError("unknown_type", `subagent type ${type} is not registered`);
    }

    const id = `sub_${this.#nextId++}`;
    const record: SubagentRecord = {
      id,
      type,
      state: "queued",
      progress: [],
      createdAt: this.#now().toISOString(),
    };
    if (input !== undefined) record.input = input;

    let resolve: (value: SubagentRecord) => void = () => undefined;
    const done = new Promise<SubagentRecord>((promiseResolve) => {
      resolve = promiseResolve;
    });

    const entry: InternalEntry = {
      record,
      controller: new AbortController(),
      done,
      resolve,
      handler,
      cancelRequested: false,
    };
    this.#entries.set(id, entry);
    this.#emitState(entry);
    this.#queue.push(id);
    this.#pump();
    return { id, done };
  }

  get(id: string): SubagentRecord | undefined {
    return this.#entries.get(id)?.record;
  }

  list(): SubagentRecord[] {
    return [...this.#entries.values()].map((entry) => entry.record);
  }

  cancel(id: string): boolean {
    const entry = this.#entries.get(id);
    if (!entry || TERMINAL_STATES.has(entry.record.state)) return false;

    if (entry.record.state === "queued") {
      const index = this.#queue.indexOf(id);
      if (index >= 0) this.#queue.splice(index, 1);
      this.#finish(entry, "cancelled");
      return true;
    }

    entry.cancelRequested = true;
    entry.controller.abort();
    this.#finish(entry, "cancelled");
    return true;
  }

  on(event: "state", listener: StateListener): () => void;
  on(event: "progress", listener: ProgressListener): () => void;
  on(event: "state" | "progress", listener: StateListener | ProgressListener): () => void {
    if (event === "state") {
      const typed = listener as StateListener;
      this.#stateListeners.add(typed);
      return () => this.#stateListeners.delete(typed);
    }
    const typed = listener as ProgressListener;
    this.#progressListeners.add(typed);
    return () => this.#progressListeners.delete(typed);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#queue.length = 0;

    const pending: Array<Promise<SubagentRecord>> = [];
    for (const entry of this.#entries.values()) {
      if (entry.record.state === "queued") {
        this.#finish(entry, "cancelled");
        continue;
      }
      if (entry.record.state === "running") {
        entry.cancelRequested = true;
        entry.controller.abort();
        this.#finish(entry, "cancelled");
      }
      pending.push(entry.done);
    }
    await Promise.allSettled(pending);
  }

  #pump(): void {
    if (this.#closed) return;
    while (this.#active < this.#maxConcurrent && this.#queue.length > 0) {
      const id = this.#queue.shift();
      if (id === undefined) return;
      const entry = this.#entries.get(id);
      if (!entry || entry.record.state !== "queued") continue;
      this.#start(entry);
    }
  }

  #start(entry: InternalEntry): void {
    entry.record.state = "running";
    entry.record.startedAt = this.#now().toISOString();
    this.#active += 1;
    this.#emitState(entry);

    const context: SubagentContext = {
      signal: entry.controller.signal,
      emit: (message: string) => {
        if (typeof message !== "string" || message.length === 0) return;
        entry.record.progress.push(message);
        this.#emitProgress(entry, message);
      },
    };

    Promise.resolve()
      .then(() => entry.handler(entry.record.input, context))
      .then(
        (result) => this.#finish(entry, "succeeded", result),
        (error: unknown) => {
          if (entry.cancelRequested || entry.controller.signal.aborted) {
            this.#finish(entry, "cancelled");
            return;
          }
          const message = error instanceof Error ? error.message : String(error);
          this.#finish(entry, "failed", undefined, message);
        },
      );
  }

  #finish(
    entry: InternalEntry,
    state: SubagentState,
    result?: unknown,
    error?: string,
  ): void {
    if (TERMINAL_STATES.has(entry.record.state)) return;
    if (entry.record.state === "running") this.#active -= 1;

    entry.record.state = state;
    entry.record.finishedAt = this.#now().toISOString();
    if (state === "succeeded") entry.record.result = result;
    if (state === "failed") entry.record.error = error ?? "subagent failed";

    this.#emitState(entry);
    entry.resolve(entry.record);
    this.#pump();
  }

  #emitState(entry: InternalEntry): void {
    // Snapshot listeners: a handler may unsubscribe while the state event is dispatched.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const listener of [...this.#stateListeners]) listener(entry.record);
  }

  #emitProgress(entry: InternalEntry, message: string): void {
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const listener of [...this.#progressListeners]) listener(entry.record, message);
  }
}
