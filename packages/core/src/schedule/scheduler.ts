import type {
  ScheduleScanResult,
} from "./types.ts";
import type { ScheduleStore } from "./schedule-store.ts";

export interface ScheduleNotification {
  title: string;
  body: string;
  dueCount: number;
  itemIds: string[];
}

export interface ScheduleSchedulerOptions {
  store: ScheduleStore;
  notify: (notification: ScheduleNotification) => void | Promise<void>;
  intervalMs?: number;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  now?: () => Date;
  onError?: (error: unknown) => void;
}

const DEFAULT_INTERVAL_MS = 60_000;

export class ScheduleScheduler {
  readonly #store: ScheduleStore;
  readonly #notify: (notification: ScheduleNotification) => void | Promise<void>;
  readonly #intervalMs: number;
  readonly #setInterval: typeof setInterval;
  readonly #clearInterval: typeof clearInterval;
  readonly #now: () => Date;
  readonly #onError: (error: unknown) => void;
  #timer: ReturnType<typeof setInterval> | null = null;
  #current: Promise<ScheduleScanResult> | null = null;

  constructor(options: ScheduleSchedulerOptions) {
    this.#store = options.store;
    this.#notify = options.notify;
    this.#intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.#setInterval = options.setIntervalFn ?? setInterval;
    this.#clearInterval = options.clearIntervalFn ?? clearInterval;
    this.#now = options.now ?? (() => new Date());
    this.#onError = options.onError ?? ((error) => console.warn("Schedule tick failed.", error));
  }

  start(): void {
    if (this.#timer !== null) return;
    void this.tick().catch((error) => this.#onError(error));
    this.#timer = this.#setInterval(() => {
      void this.tick().catch((error) => this.#onError(error));
    }, this.#intervalMs);
    (this.#timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.#timer === null) return;
    this.#clearInterval(this.#timer);
    this.#timer = null;
  }

  tick(now?: Date): Promise<ScheduleScanResult> {
    if (this.#current) return this.#current;
    const run = this.#run(now ?? this.#now());
    this.#current = run;
    return run.finally(() => {
      this.#current = null;
    });
  }

  async #run(now: Date): Promise<ScheduleScanResult> {
    const scan = await this.#store.scan(now);
    if (scan.catchUp.length === 0) return scan;
    const notification: ScheduleNotification = {
      title: "创作排期提醒",
      body: scan.summary.message ?? "",
      dueCount: scan.catchUp.length,
      itemIds: scan.catchUp.map((item) => item.id),
    };
    try {
      await this.#notify(notification);
      await this.#store.markReminded(notification.itemIds);
    } catch (error) {
      this.#onError(error);
    }
    return scan;
  }
}
