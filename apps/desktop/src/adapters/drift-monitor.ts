import type { AccountMetricSnapshot, PlatformId } from "./platforms.ts";

export const DEFAULT_DRIFT_NULL_RATE_THRESHOLD = 0.5;
export const DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD = 2;

export interface PlatformDriftSummary {
  platform: PlatformId;
  samples: number;
  parseErrors: number;
  nullAccountNameRate: number;
  zeroMetricRate: number;
  drifted: boolean;
  reasons: string[];
  lastSampleAt: string | null;
}

export interface DriftMonitorOptions {
  maxSamplesPerPlatform?: number; // default 20
  nullRateThreshold?: number; // default 0.5
  parseErrorThreshold?: number; // default 2
  now?: () => Date;
}

interface SampleMark {
  nullName: boolean;
  zeroMetrics: boolean;
  at: string;
}

interface PlatformState {
  samples: SampleMark[];
  parseErrors: number;
  lastSampleAt: string | null;
}

const DEFAULT_MAX_SAMPLES = 20;

function rateOf(samples: SampleMark[], predicate: (sample: SampleMark) => boolean): number {
  if (samples.length === 0) return 0;
  return samples.filter(predicate).length / samples.length;
}

export class AdapterDriftMonitor {
  readonly #maxSamples: number;
  readonly #nullRateThreshold: number;
  readonly #parseErrorThreshold: number;
  readonly #states = new Map<PlatformId, PlatformState>();

  constructor(options: DriftMonitorOptions = {}) {
    this.#maxSamples = Math.max(1, Math.floor(options.maxSamplesPerPlatform ?? DEFAULT_MAX_SAMPLES));
    this.#nullRateThreshold = options.nullRateThreshold ?? DEFAULT_DRIFT_NULL_RATE_THRESHOLD;
    this.#parseErrorThreshold = options.parseErrorThreshold ?? DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD;
  }

  recordSnapshot(snapshot: AccountMetricSnapshot): void {
    const state = this.#stateFor(snapshot.platform);
    state.samples.push({
      nullName: !snapshot.accountName || snapshot.accountName.trim().length === 0,
      zeroMetrics: snapshot.followers === 0 && snapshot.viewsLast7d === 0,
      at: snapshot.syncedAt,
    });
    if (state.samples.length > this.#maxSamples) {
      state.samples.splice(0, state.samples.length - this.#maxSamples);
    }
    state.lastSampleAt = snapshot.syncedAt;
  }

  recordParseError(platform: PlatformId, _errorMessage?: string): void {
    this.#stateFor(platform).parseErrors += 1;
  }

  summarize(platform: PlatformId): PlatformDriftSummary {
    const state = this.#states.get(platform) ?? { samples: [], parseErrors: 0, lastSampleAt: null };
    const samples = state.samples;
    const nullAccountNameRate = rateOf(samples, (sample) => sample.nullName);
    const zeroMetricRate = rateOf(samples, (sample) => sample.zeroMetrics);
    const reasons: string[] = [];

    if (state.parseErrors >= this.#parseErrorThreshold) {
      reasons.push(
        `解析错误累计 ${state.parseErrors} 次（阈值 ${this.#parseErrorThreshold}），疑似页面结构或接口字段漂移。`,
      );
    }
    if (samples.length >= 2 && nullAccountNameRate >= this.#nullRateThreshold) {
      reasons.push(
        `账号名为空占比 ${Math.round(nullAccountNameRate * 100)}%（阈值 ${Math.round(this.#nullRateThreshold * 100)}%），疑似关键字段缺失。`,
      );
    }
    if (samples.length >= 2 && zeroMetricRate >= 1) {
      reasons.push(
        `连续 ${samples.length} 个样本均为 0 粉丝且近 7 日 0 播放，疑似指标采集失效。`,
      );
    }

    return {
      platform,
      samples: samples.length,
      parseErrors: state.parseErrors,
      nullAccountNameRate,
      zeroMetricRate,
      drifted: reasons.length > 0,
      reasons,
      lastSampleAt: state.lastSampleAt,
    };
  }

  summarizeAll(): PlatformDriftSummary[] {
    return [...this.#states.keys()].map((platform) => this.summarize(platform));
  }

  hasDrift(): boolean {
    return this.summarizeAll().some((summary) => summary.drifted);
  }

  reset(platform?: PlatformId): void {
    if (platform === undefined) this.#states.clear();
    else this.#states.delete(platform);
  }

  #stateFor(platform: PlatformId): PlatformState {
    let state = this.#states.get(platform);
    if (!state) {
      state = { samples: [], parseErrors: 0, lastSampleAt: null };
      this.#states.set(platform, state);
    }
    return state;
  }
}

let defaultMonitor: AdapterDriftMonitor | null = null;

export function getDefaultDriftMonitor(): AdapterDriftMonitor {
  if (!defaultMonitor) defaultMonitor = new AdapterDriftMonitor();
  return defaultMonitor;
}
