import type { BriefingByokConfig, LlmClient } from "../agent/llm-contract.ts";
import {
  MonidError,
  outputText,
  runMonidEndpoint,
  type MonidOptions,
} from "./monid-http.ts";
import { dedupeAndSortDataset, normalizePlatformOutput, translateMonidError } from "./normalize.ts";
import { buildViralPlan } from "./plan.ts";
import { buildTopicDigest, buildTopicSynthesisPrompt, parseViralTopics } from "./topic.ts";
import { emptyViralDataset } from "./types.ts";
import type {
  ViralDataset,
  ViralJobSpec,
  ViralRunRecord,
  ViralTopicForm,
  ViralTopicSuggestion,
} from "./types.ts";

const COLLECT_CONCURRENCY = 3;
const DEEP_SAMPLE_SIZE = 3;

const VIRAL_SYNTHESIS_ENDPOINTS = [
  { endpoint: "/mrscraper/gemini/ask", provider: "monid-mrscraper" },
  { endpoint: "/cloro/ask", provider: "monid-cloro" },
] as const;

interface JobOutcome {
  job: ViralJobSpec;
  dataset: ViralDataset;
  run: ViralRunRecord;
}

function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function matchesHandle(channel: string, handle: string): boolean {
  const wanted = normalizeHandle(handle);
  return wanted.length > 0 && normalizeHandle(channel).includes(wanted);
}

function countItems(dataset: ViralDataset): number {
  return (
    dataset.videos.length +
    dataset.comments.length +
    dataset.reddit.length +
    dataset.x.length +
    dataset.cn.length
  );
}

function mergeInto(target: ViralDataset, source: ViralDataset): void {
  target.videos.push(...source.videos);
  target.comments.push(...source.comments);
  target.reddit.push(...source.reddit);
  target.x.push(...source.x);
  target.cn.push(...source.cn);
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Monid 请求失败。";
  return translateMonidError(raw);
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let cursor = 0;
  const run = async (): Promise<void> => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!, index);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

export async function collectViralTopics(
  apiKey: string,
  form: ViralTopicForm,
  options: MonidOptions = {},
): Promise<ViralDataset> {
  const plan = buildViralPlan(form);
  const outcomes = await mapWithConcurrency(
    plan.jobs,
    COLLECT_CONCURRENCY,
    async (job): Promise<JobOutcome> => {
      try {
        const output = await runMonidEndpoint(apiKey, job.endpoint, job.input, options);
        const dataset = normalizePlatformOutput(job, output);
        return {
          job,
          dataset,
          run: {
            src: job.src,
            label: job.label,
            provider: job.provider,
            endpoint: job.endpoint,
            ok: true,
            costUsd: job.paid ?? 0,
            itemCount: countItems(dataset),
          },
        };
      } catch (error) {
        return {
          job,
          dataset: emptyViralDataset(),
          run: {
            src: job.src,
            label: job.label,
            provider: job.provider,
            endpoint: job.endpoint,
            ok: false,
            costUsd: 0,
            itemCount: 0,
            error: errorMessage(error),
          },
        };
      }
    },
  );

  const merged = emptyViralDataset();
  for (const outcome of outcomes) {
    mergeInto(merged, outcome.dataset);
    merged.runs.push(outcome.run);
  }

  await applyChannelFallbacks(apiKey, outcomes, merged, options);
  if (form.deepTranscripts) await collectDeepSignals(apiKey, merged, options);

  return dedupeAndSortDataset(merged);
}

async function applyChannelFallbacks(
  apiKey: string,
  outcomes: readonly JobOutcome[],
  merged: ViralDataset,
  options: MonidOptions,
): Promise<void> {
  for (const outcome of outcomes) {
    const handle = outcome.job.handle;
    if (outcome.job.src !== "ch" || !handle) continue;
    const matched = outcome.dataset.videos.some((item) => matchesHandle(item.channel, handle));
    if (outcome.run.ok && matched) continue;
    try {
      const output = await runMonidEndpoint(
        apiKey,
        "/free/youtube/search",
        { body: { query: handle, limit: 10 } },
        options,
      );
      const searchJob: ViralJobSpec = {
        src: "ch",
        label: `对标频道兜底 · ${handle}`,
        provider: "sft",
        endpoint: "/free/youtube/search",
        input: {},
        handle,
      };
      const dataset = normalizePlatformOutput(searchJob, output);
      const filtered = dataset.videos.filter((item) => matchesHandle(item.channel, handle));
      const videos = filtered.length > 0 ? filtered : dataset.videos;
      mergeInto(merged, { ...dataset, videos });
      merged.runs.push({
        src: "ch",
        label: searchJob.label,
        provider: "sft",
        endpoint: "/free/youtube/search",
        ok: true,
        costUsd: 0,
        itemCount: videos.length,
      });
    } catch (error) {
      merged.runs.push({
        src: "ch",
        label: `对标频道兜底 · ${handle}`,
        provider: "sft",
        endpoint: "/free/youtube/search",
        ok: false,
        costUsd: 0,
        itemCount: 0,
        error: errorMessage(error),
      });
    }
  }
}

async function collectDeepSignals(
  apiKey: string,
  merged: ViralDataset,
  options: MonidOptions,
): Promise<void> {
  const tiktok = merged.videos.filter((item) => item.src === "tt").slice(0, DEEP_SAMPLE_SIZE);
  for (const video of tiktok) {
    try {
      const output = await runMonidEndpoint(
        apiKey,
        "/free/tiktok/transcript",
        { body: { url: video.url } },
        options,
      );
      const transcript = outputText(output).slice(0, 4000);
      if (transcript.length > 0) video.transcript = transcript;
      merged.runs.push({
        src: "tt",
        label: `TikTok 转写 · ${video.title.slice(0, 24)}`,
        provider: "sft",
        endpoint: "/free/tiktok/transcript",
        ok: true,
        costUsd: 0,
        itemCount: transcript.length > 0 ? 1 : 0,
      });
    } catch (error) {
      merged.runs.push({
        src: "tt",
        label: `TikTok 转写 · ${video.title.slice(0, 24)}`,
        provider: "sft",
        endpoint: "/free/tiktok/transcript",
        ok: false,
        costUsd: 0,
        itemCount: 0,
        error: errorMessage(error),
      });
    }
  }

  const youtube = merged.videos
    .filter((item) => item.src === "yt" || item.src === "ch")
    .slice(0, DEEP_SAMPLE_SIZE);
  const commentJob: ViralJobSpec = {
    src: "cm",
    label: "YouTube 评论",
    provider: "sft",
    endpoint: "/free/youtube/comments",
    input: {},
  };
  for (const video of youtube) {
    try {
      const output = await runMonidEndpoint(
        apiKey,
        "/free/youtube/comments",
        { body: { videoId: video.id, limit: 50 } },
        options,
      );
      const dataset = normalizePlatformOutput(commentJob, output);
      merged.comments.push(...dataset.comments);
      merged.runs.push({
        src: "cm",
        label: `YouTube 评论 · ${video.title.slice(0, 24)}`,
        provider: "sft",
        endpoint: "/free/youtube/comments",
        ok: true,
        costUsd: 0,
        itemCount: dataset.comments.length,
      });
    } catch (error) {
      merged.runs.push({
        src: "cm",
        label: `YouTube 评论 · ${video.title.slice(0, 24)}`,
        provider: "sft",
        endpoint: "/free/youtube/comments",
        ok: false,
        costUsd: 0,
        itemCount: 0,
        error: errorMessage(error),
      });
    }
  }
}

export interface ViralSynthesisInput {
  me: string;
  dataset: ViralDataset;
  youtubeChannel?: string;
}

export interface ViralSynthesisOptions extends MonidOptions {
  apiKey?: string;
  llm?: { client: LlmClient; config: BriefingByokConfig };
}

export interface ViralSynthesisResult {
  topics: ViralTopicSuggestion[];
  provider: string;
}

export async function synthesizeViralTopics(
  input: ViralSynthesisInput,
  options: ViralSynthesisOptions = {},
): Promise<ViralSynthesisResult> {
  const digest = buildTopicDigest(input.dataset, input.youtubeChannel ?? "");
  if (digest.length === 0) {
    throw new MonidError("empty_dataset", "还没有采集到数据，请先采集或载入演示数据。");
  }
  const prompt = buildTopicSynthesisPrompt(input.me, digest);
  let lastError: unknown = null;

  const apiKey = typeof options.apiKey === "string" ? options.apiKey.trim() : "";
  if (apiKey.length > 0) {
    for (const candidate of VIRAL_SYNTHESIS_ENDPOINTS) {
      try {
        const output = await runMonidEndpoint(
          apiKey,
          candidate.endpoint,
          { body: { prompt } },
          options,
        );
        const topics = parseViralTopics(outputText(output));
        if (topics.length > 0) return { topics, provider: candidate.provider };
        lastError = new MonidError("invalid_response", "Monid 未返回可解析的选题。");
      } catch (error) {
        lastError = error;
      }
    }
  }

  if (options.llm) {
    const raw = await options.llm.client.complete(prompt, options.llm.config);
    const topics = parseViralTopics(raw);
    if (topics.length === 0) {
      throw new MonidError("invalid_response", "AI 未返回可解析的选题。");
    }
    return { topics, provider: "byok" };
  }

  if (lastError instanceof MonidError) throw lastError;
  throw new MonidError("missing_key", "请配置 Monid API Key 或 BYOK 模型。");
}

