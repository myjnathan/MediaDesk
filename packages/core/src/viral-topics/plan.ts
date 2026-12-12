import type {
  ViralJobSpec,
  ViralPlanEstimate,
  ViralPlatformKey,
  ViralTopicForm,
  ViralVideoItem,
} from "./types.ts";

const X_HANDLE_COST = 0.00025;
const XHS_KEYWORD_COST = 0.012;
const DOUYIN_KEYWORD_COST = 0.01;

export function splitInputList(raw: string): string[] {
  if (typeof raw !== "string") return [];
  return raw
    .split(/[,，、\n]/u)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function freeJob(
  src: ViralPlatformKey,
  label: string,
  endpoint: string,
  input: Record<string, unknown>,
  extra: Pick<ViralJobSpec, "query" | "handle"> = {},
): ViralJobSpec {
  return { src, label, provider: "sft", endpoint, input, ...extra };
}

export function buildViralPlan(form: ViralTopicForm): ViralPlanEstimate {
  const jobs: ViralJobSpec[] = [];

  for (const query of splitInputList(form.keywords)) {
    jobs.push(
      freeJob(
        "yt",
        `YouTube 搜索 · ${query}`,
        "/free/youtube/search",
        { body: { query, limit: 10 } },
        { query },
      ),
    );
    jobs.push(
      freeJob(
        "tt",
        `TikTok 搜索 · ${query}`,
        "/free/tiktok/search",
        {
          body: {
            query,
            limit: 20,
            sortBy: "most-liked",
            ...(form.tiktokRange ? { postedWithin: form.tiktokRange } : {}),
          },
        },
        { query },
      ),
    );
  }

  const channel = form.youtubeChannel.trim();
  if (channel.length > 0) {
    jobs.push(
      freeJob(
        "ch",
        `对标频道 · ${channel}`,
        "/free/youtube/channel-videos",
        { body: { channel, limit: 10 } },
        { handle: channel },
      ),
    );
  }

  for (const raw of splitInputList(form.subreddits)) {
    const subreddit = raw.replace(/^r\//i, "");
    jobs.push(
      freeJob(
        "rd",
        `Reddit · r/${subreddit}`,
        "/free/reddit/subreddit-posts",
        { body: { subreddit, sort: "top", postedWithin: "this-month", limit: 15 } },
        { query: subreddit },
      ),
    );
  }

  for (const raw of splitInputList(form.xHandles)) {
    const handle = raw.replace(/^@/, "");
    jobs.push({
      src: "x",
      label: `X · @${handle}`,
      provider: "twitterdata.io",
      endpoint: "/users/tweets",
      input: { queryParams: { username: handle, filter: "original", limit: 50 } },
      paid: X_HANDLE_COST,
      handle,
    });
  }

  for (const query of splitInputList(form.xhsKeywords)) {
    jobs.push({
      src: "xhs",
      label: `小红书 · ${query}`,
      provider: "anyapi",
      endpoint: "/rednote.search",
      input: { body: { query, sort: "general", max_cost_usd: XHS_KEYWORD_COST } },
      paid: XHS_KEYWORD_COST,
      query,
    });
  }

  for (const query of splitInputList(form.douyinKeywords)) {
    jobs.push({
      src: "dy",
      label: `抖音 · ${query}`,
      provider: "tikhub",
      endpoint: "/api/v1/douyin/search/fetch_general_search_v2",
      input: {
        body: {
          keyword: query,
          sort_type: "1",
          content_type: "1",
          publish_time: "0",
          filter_duration: "0",
          cursor: 0,
          search_id: "",
          backtrace: "",
        },
      },
      paid: DOUYIN_KEYWORD_COST,
      query,
    });
  }

  const deepCalls = form.deepTranscripts ? 6 : 0;
  const paidJobs = jobs.filter((job) => typeof job.paid === "number");
  const maxUsd = paidJobs.reduce((sum, job) => sum + (job.paid ?? 0), 0);
  return {
    jobs,
    deepCalls,
    freeCalls: jobs.length - paidJobs.length + deepCalls,
    paidCalls: paidJobs.length,
    maxUsd: Math.round(maxUsd * 1e8) / 1e8,
  };
}

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle]!;
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export interface ChannelDurationSplit {
  shortCount: number;
  longCount: number;
  shortMedianViews: number;
  longMedianViews: number;
}

export function splitChannelByDuration(
  items: readonly ViralVideoItem[],
  thresholdSec = 400,
): ChannelDurationSplit {
  const shorts = items.filter((item) => item.durationSec < thresholdSec);
  const longs = items.filter((item) => item.durationSec >= thresholdSec);
  return {
    shortCount: shorts.length,
    longCount: longs.length,
    shortMedianViews: computeMedian(shorts.map((item) => item.views)),
    longMedianViews: computeMedian(longs.map((item) => item.views)),
  };
}
