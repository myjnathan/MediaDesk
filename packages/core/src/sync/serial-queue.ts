export interface SerialQueueResult<R> {
  ok: boolean;
  value?: R;
  error?: unknown;
}

export interface SerialQueueOptions {
  minDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onResult?: (result: SerialQueueResult<unknown>, index: number) => void;
}

export interface SerialQueueItemResult<T, R> {
  item: T;
  result: SerialQueueResult<R>;
}

export interface SerialQueueRun<T, R> {
  results: SerialQueueItemResult<T, R>[];
  succeeded: number;
  failed: number;
  delaysMs: number[];
}

export class SerialQueueError extends Error {
  readonly code: string;

  constructor(code: string, message?: string) {
    super(`SerialQueueError: ${code}${message ? `: ${message}` : ""}`);
    this.name = "SerialQueueError";
    this.code = code;
  }
}

const DEFAULT_MIN_DELAY_MS = 800;
const DEFAULT_MAX_DELAY_MS = 1500;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertDelay(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new SerialQueueError("invalid_delay", `${label} must be a non-negative integer`);
  }
  return value;
}

export async function runSerial<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: SerialQueueOptions = {},
): Promise<SerialQueueRun<T, R>> {
  const minDelayMs = assertDelay(options.minDelayMs ?? DEFAULT_MIN_DELAY_MS, "minDelayMs");
  const maxDelayMs = assertDelay(options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS, "maxDelayMs");
  if (maxDelayMs < minDelayMs) {
    throw new SerialQueueError("invalid_delay", "maxDelayMs must be >= minDelayMs");
  }
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  const results: SerialQueueItemResult<T, R>[] = [];
  const delaysMs: number[] = [];
  let succeeded = 0;
  let failed = 0;

  for (const [index, item] of items.entries()) {
    if (index > 0 && (minDelayMs > 0 || maxDelayMs > 0)) {
      const span = maxDelayMs - minDelayMs + 1;
      const jitter = minDelayMs + Math.floor(random() * span);
      const delay = Math.min(maxDelayMs, Math.max(minDelayMs, jitter));
      delaysMs.push(delay);
      await sleep(delay);
    }

    let result: SerialQueueResult<R>;
    try {
      result = { ok: true, value: await worker(item, index) };
      succeeded += 1;
    } catch (error) {
      result = { ok: false, error };
      failed += 1;
    }
    results.push({ item, result });
    options.onResult?.(result, index);
  }

  return { results, succeeded, failed, delaysMs };
}
