import assert from "node:assert/strict";
import test from "node:test";
import {
  VIRAL_COVER_SIZES,
  buildCoverPrompt,
  buildTopicSynthesisPrompt,
  buildTopicsMarkdown,
  buildViralPlan,
  checkMonidBalance,
  collectViralTopics,
  computeMedian,
  createSampleViralDataset,
  createSampleViralTopics,
  defaultCoverSizeForFormat,
  dedupeAndSortDataset,
  generateViralCover,
  isAllowedMonidOverflowUrl,
  normalizePlatformOutput,
  parseViralTopics,
  runMonidEndpoint,
  splitChannelByDuration,
  splitInputList,
  synthesizeViralTopics,
  translateMonidError,
  type MonidOptions,
  type ViralJobSpec,
  type ViralTopicForm,
} from "../packages/core/src/viral-topics/index.ts";

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const FULL_FORM: ViralTopicForm = {
  me: "AI 视频频道",
  keywords: "AI video, ai editing",
  tiktokRange: "this-week",
  youtubeChannel: "@TheoreticallyMedia",
  subreddits: "r/aivideo, videography",
  xHandles: "@alpha, beta",
  xhsKeywords: "AI 视频",
  douyinKeywords: "AI 视频, 数字人",
  deepTranscripts: true,
};

type FetchImpl = NonNullable<MonidOptions["fetchImpl"]>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function runBody(output: unknown): Response {
  return jsonResponse({ id: "run_1", status: "completed", output });
}

function fetchFrom(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  log?: { url: string; init?: RequestInit }[],
): FetchImpl {
  return (async (input: Parameters<FetchImpl>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    log?.push({ url, init });
    return handler(url, init);
  }) as unknown as FetchImpl;
}

function jobFor(src: ViralJobSpec["src"]): ViralJobSpec {
  return { src, label: "", provider: "sft", endpoint: "", input: {} };
}

test("viral plan counts jobs, deep calls and exact paid budget", () => {
  const plan = buildViralPlan(FULL_FORM);
  assert.equal(plan.jobs.length, 12);
  assert.equal(plan.deepCalls, 6);
  assert.equal(plan.paidCalls, 5);
  assert.equal(plan.freeCalls, 13);
  assert.equal(plan.maxUsd, 0.0325);
  const douyin = plan.jobs.find((job) => job.src === "dy");
  assert.equal(douyin?.endpoint, "/api/v1/douyin/search/fetch_general_search_v2");
  const channel = plan.jobs.find((job) => job.src === "ch");
  assert.equal(channel?.handle, "@TheoreticallyMedia");
  assert.equal(channel?.input.body && typeof channel.input.body === "object", true);

  const empty = buildViralPlan({ ...FULL_FORM, keywords: "", youtubeChannel: "", subreddits: "", xHandles: "", xhsKeywords: "", douyinKeywords: "", deepTranscripts: false });
  assert.equal(empty.jobs.length, 0);
  assert.equal(empty.freeCalls, 0);
  assert.equal(empty.paidCalls, 0);
  assert.equal(empty.maxUsd, 0);

  assert.deepEqual(splitInputList("a, b、c\nd"), ["a", "b", "c", "d"]);
  assert.deepEqual(splitInputList("  "), []);
});

test("median and channel duration split use the 400s threshold", () => {
  assert.equal(computeMedian([]), 0);
  assert.equal(computeMedian([5]), 5);
  assert.equal(computeMedian([3, 1]), 2);
  assert.equal(computeMedian([9, 1, 4]), 4);
  const videos = [100, 399, 400, 700].map((durationSec, index) => ({
    kind: "video" as const,
    src: "ch" as const,
    id: `v${index}`,
    title: `t${index}`,
    url: `https://www.youtube.com/watch?v=v${index}`,
    views: (index + 1) * 10,
    likes: 0,
    comments: 0,
    durationSec,
    channel: "Demo",
    publishedAt: "",
  }));
  const split = splitChannelByDuration(videos);
  assert.equal(split.shortCount, 2);
  assert.equal(split.longCount, 2);
  assert.equal(split.shortMedianViews, 15);
  assert.equal(split.longMedianViews, 35);
});

test("normalizers cover YouTube, Reddit, X, comments and nested Douyin", () => {
  const videoJob = jobFor("yt");
  const videos = normalizePlatformOutput(videoJob, {
    data: [
      {
        videoId: "yt1",
        title: "AI video",
        channelTitle: "AI Film",
        viewCount: "1.2万",
        duration: "PT5M10S",
      },
    ],
  });
  assert.equal(videos.videos[0]?.views, 12_000);
  assert.equal(videos.videos[0]?.durationSec, 310);
  assert.equal(videos.videos[0]?.channel, "AI Film");
  assert.equal(videos.videos[0]?.url, "https://www.youtube.com/watch?v=yt1");

  const reddit = normalizePlatformOutput(jobFor("rd"), {
    data: [{ id: "r1", title: "Cinematic AI", subreddit: "aivideo", score: 420, permalink: "/r/aivideo/comments/r1" }],
  });
  assert.equal(reddit.reddit[0]?.url, "https://www.reddit.com/r/aivideo/comments/r1");
  assert.equal(reddit.reddit[0]?.score, 420);

  const tweets = normalizePlatformOutput(jobFor("x"), {
    data: [
      {
        id_str: "9",
        full_text: "Taste is the bottleneck",
        public_metrics: { like_count: 5, retweet_count: 2, reply_count: 1 },
      },
    ],
  });
  assert.equal(tweets.x[0]?.likes, 5);
  assert.equal(tweets.x[0]?.url, "https://x.com/i/web/status/9");

  const douyin = normalizePlatformOutput(jobFor("dy"), {
    data: [
      {
        business_data: {
          aweme_info: {
            aweme_id: "d1",
            desc: "抖音标题",
            share_url: "https://www.douyin.com/video/d1",
            statistics: { digg_count: 9, comment_count: 2, collect_count: 4 },
            author: { nickname: "作者" },
          },
        },
      },
    ],
  });
  const dy = douyin.cn[0];
  assert.equal(dy?.id, "d1");
  assert.equal(dy?.title, "抖音标题");
  assert.equal(dy?.likes, 9);
  assert.equal(dy?.comments, 2);
  assert.equal(dy?.collects, 4);
  assert.equal(dy?.author, "作者");

  const xhs = normalizePlatformOutput(jobFor("xhs"), {
    data: [
      {
        note_card: {
          note_id: "n1",
          display_title: "小红书标题",
          user: { nickname: "影像手记" },
          interact_info: { liked_count: "1.5万", collected_count: 300, comment_count: 12 },
        },
        share_url: "https://www.xiaohongshu.com/explore/n1",
      },
    ],
  });
  assert.equal(xhs.cn[0]?.likes, 15_000);
  assert.equal(xhs.cn[0]?.author, "影像手记");

  const comments = normalizePlatformOutput(jobFor("cm"), {
    data: [{ id: "c1", text: "求模板", likes: 4, author: { name: "阿凯" } }],
  });
  assert.equal(comments.comments[0]?.text, "求模板");
  assert.equal(comments.comments[0]?.author, "阿凯");
});

test("dedupe keeps one item per id and sorts by engagement", () => {
  const job = jobFor("yt");
  const raw = normalizePlatformOutput(job, {
    data: [
      { videoId: "same", title: "Low", url: "https://y/watch?v=same", viewCount: 10 },
      { videoId: "same", title: "High", url: "https://y/watch?v=same", viewCount: 90 },
      { videoId: "other", title: "Mid", url: "https://y/watch?v=other", viewCount: 50 },
    ],
  });
  const deduped = dedupeAndSortDataset(raw);
  assert.equal(deduped.videos.length, 2);
  assert.deepEqual(deduped.videos.map((item) => item.views), [90, 50]);
});

test("translateMonidError maps provider failures to Chinese guidance", () => {
  assert.match(translateMonidError("rate limit, retry in 5 minute"), /5 分钟/);
  assert.match(translateMonidError("429 Too Many Requests"), /过于频繁/);
  assert.match(translateMonidError("service temporarily unavailable"), /暂时不可用/);
  assert.match(translateMonidError("request timeout"), /超时/);
  assert.match(translateMonidError("nothing found"), /没有找到/);
  assert.equal(translateMonidError("custom failure"), "custom failure");
  assert.match(translateMonidError(""), /请求失败/);
});

test("cover sizes, defaults and SSRF allowlist are exact", () => {
  assert.deepEqual(VIRAL_COVER_SIZES["16:9"], { key: "16:9", label: "横版 16:9", width: 1536, height: 864 });
  assert.deepEqual(VIRAL_COVER_SIZES["9:16"], { key: "9:16", label: "竖版 9:16", width: 864, height: 1536 });
  assert.deepEqual(VIRAL_COVER_SIZES["3:4"], { key: "3:4", label: "小红书 3:4", width: 1152, height: 1536 });
  assert.deepEqual(VIRAL_COVER_SIZES["4:3"], { key: "4:3", label: "方屏 4:3", width: 1536, height: 1152 });
  assert.deepEqual(VIRAL_COVER_SIZES["1:1"], { key: "1:1", label: "方形 1:1", width: 1024, height: 1024 });
  assert.deepEqual(VIRAL_COVER_SIZES["2.35:1"], { key: "2.35:1", label: "电影 2.35:1", width: 1888, height: 800 });
  assert.deepEqual(VIRAL_COVER_SIZES["5:2"], { key: "5:2", label: "长横幅 5:2", width: 2000, height: 800 });

  assert.equal(defaultCoverSizeForFormat("小红书图文"), "3:4");
  assert.equal(defaultCoverSizeForFormat("抖音竖屏"), "9:16");
  assert.equal(defaultCoverSizeForFormat("YouTube 长视频"), "16:9");
  assert.equal(defaultCoverSizeForFormat("长图横幅"), "5:2");
  assert.equal(defaultCoverSizeForFormat("电影感"), "2.35:1");
  assert.equal(defaultCoverSizeForFormat("方形头像"), "1:1");
  assert.equal(defaultCoverSizeForFormat("4:3 方屏"), "4:3");

  assert.equal(isAllowedMonidOverflowUrl("https://sfs.monid.ai/out.json"), true);
  assert.equal(isAllowedMonidOverflowUrl("https://sfs.us-east.monid.ai/out.json"), true);
  assert.equal(isAllowedMonidOverflowUrl("http://sfs.monid.ai/out.json"), false);
  assert.equal(isAllowedMonidOverflowUrl("https://monid.ai/out.json"), false);
  assert.equal(isAllowedMonidOverflowUrl("https://sfs.monid.ai.evil.com/out.json"), false);
  assert.equal(isAllowedMonidOverflowUrl("https://evilmonid.ai/out.json"), false);
  assert.equal(isAllowedMonidOverflowUrl(""), false);
  assert.equal(isAllowedMonidOverflowUrl("not a url"), false);

  const prompt = buildCoverPrompt({ title: "标题", why: "理由", format: "形式" }, VIRAL_COVER_SIZES["9:16"]);
  assert.match(prompt, /864x1536/);
  assert.match(buildTopicSynthesisPrompt("定位", "摘要"), /"title"/);
});

test("parseViralTopics handles fences, aliases, single quotes and caps at 10", () => {
  const fenced = parseViralTopics(
    '```json\n[{"title":"A","why":"w","format":"f"},{"name":"B","reason":"r","type":"t"}]\n```',
  );
  assert.deepEqual(fenced[0], { title: "A", why: "w", format: "f" });
  assert.deepEqual(fenced[1], { title: "B", why: "r", format: "t" });

  assert.deepEqual(parseViralTopics("[{'title':'C','why':'w2','format':'f2'}]"), [
    { title: "C", why: "w2", format: "f2" },
  ]);
  assert.deepEqual(parseViralTopics('["One","Two"]'), [
    { title: "One", why: "", format: "" },
    { title: "Two", why: "", format: "" },
  ]);
  assert.deepEqual(parseViralTopics("not json"), []);
  const many = Array.from({ length: 12 }, (_, index) => ({ title: `T${index}` }));
  assert.equal(parseViralTopics(JSON.stringify(many)).length, 10);
  assert.match(buildTopicsMarkdown([{ title: "A", why: "w", format: "f" }]), /1\. \*\*A\*\*/);
});

test("checkMonidBalance reads nested wallet balance with bearer auth", async () => {
  let seen: RequestInit | undefined;
  const fetchImpl = fetchFrom((url, init) => {
    assert.equal(url, "https://api.monid.ai/v1/wallet/balance");
    seen = init;
    return jsonResponse({ data: { wallet: { balance_usd: 12.5 } } });
  });
  const balance = await checkMonidBalance("sk-live", { fetchImpl });
  assert.equal(balance, 12.5);
  assert.ok(seen);
  const auth = (seen.headers ?? {}) as Record<string, string>;
  assert.equal(auth.Authorization, "Bearer sk-live");
});

test("runMonidEndpoint submits, polls and resolves allowlisted overflow", async () => {
  const log: { url: string; init?: RequestInit }[] = [];
  const polls: unknown[] = [];
  const fetchImpl = fetchFrom((url, init) => {
    if (url.endsWith("/v1/run")) {
      const body = JSON.parse(String(init?.body)) as { endpoint: string };
      assert.equal(body.endpoint, "/free/youtube/search");
      return jsonResponse({ id: "job-1", status: "queued" });
    }
    assert.equal(url, "https://api.monid.ai/v1/runs/job-1");
    polls.push(1);
    return jsonResponse({ status: "completed", output: { text: "ready" } });
  }, log);

  const output = await runMonidEndpoint(
    "sk-live",
    "/free/youtube/search",
    { body: { query: "AI" } },
    { fetchImpl, sleep: async () => {}, pollIntervalMs: 5, maxWaitMs: 10 },
  );
  assert.deepEqual(output, { text: "ready" });
  assert.equal(polls.length, 1);
  assert.equal(log.length, 2);
  const firstPost = log[0];
  assert.ok(firstPost);
  const postAuth = (firstPost.init?.headers ?? {}) as Record<string, string>;
  assert.equal(postAuth.Authorization, "Bearer sk-live");

  const overflowCalls: string[] = [];
  const overflowFetch = fetchFrom((url) => {
    overflowCalls.push(url);
    if (url.endsWith("/v1/run")) {
      return runBody({ overflow_url: "https://sfs.monid.ai/out.json" });
    }
    return jsonResponse({ value: 42 });
  });
  const overflow = await runMonidEndpoint("sk-live", "/x", {}, { fetchImpl: overflowFetch, sleep: async () => {} });
  assert.deepEqual(overflow, { value: 42 });
  assert.deepEqual(overflowCalls, ["https://api.monid.ai/v1/run", "https://sfs.monid.ai/out.json"]);
});

test("runMonidEndpoint retries once on transient 503", async () => {
  let posts = 0;
  const sleeps: number[] = [];
  const fetchImpl = fetchFrom(() => {
    posts += 1;
    if (posts === 1) return jsonResponse({ message: "temporarily unavailable" }, 503);
    return jsonResponse({ status: "failed", error: "give up" });
  });
  await assert.rejects(
    runMonidEndpoint("sk-live", "/x", {}, { fetchImpl, sleep: async (ms) => { sleeps.push(ms); }, retryDelayMs: 7 }),
    /give up/,
  );
  assert.equal(posts, 2);
  assert.deepEqual(sleeps, [7]);
});

test("collectViralTopics merges platform runs and falls back for channel misses", async () => {
  const form: ViralTopicForm = { ...FULL_FORM, keywords: "AI video", youtubeChannel: "@Wanted", subreddits: "", xHandles: "", xhsKeywords: "", douyinKeywords: "", deepTranscripts: false };
  const fetchImpl = fetchFrom((_url, init) => {
    const body = JSON.parse(String(init?.body)) as { endpoint: string };
    if (body.endpoint === "/free/youtube/search") {
      return runBody({ data: [{ id: "yt1", title: "AI", url: "https://y/watch?v=yt1", viewCount: 1000, channel: "Other" }] });
    }
    if (body.endpoint === "/free/tiktok/search") {
      return runBody({ data: [{ id: "tt1", title: "Short", url: "https://t/x", playCount: 5000, duration: 30 }] });
    }
    if (body.endpoint === "/free/youtube/channel-videos") {
      return runBody({ data: [{ id: "ch1", title: "Long", url: "https://y/watch?v=ch1", channel: "Other", viewCount: 900, duration: "PT12M" }] });
    }
    return runBody({ data: [{ id: "f1", title: "Fallback", url: "https://y/watch?v=f1", channel: "@Wanted Channel", viewCount: 700, duration: "PT2M" }] });
  });
  const dataset = await collectViralTopics("sk-live", form, { fetchImpl, sleep: async () => {} });
  assert.equal(dataset.videos.length, 4);
  assert.equal(dataset.runs.length, 4);
  const fallback = dataset.runs.find((run) => run.label.startsWith("对标频道兜底"));
  assert.equal(fallback?.ok, true);
  assert.equal(dataset.videos[0]?.views, 5000);
});

test("deep mode adds TikTok transcripts and YouTube comments", async () => {
  const form: ViralTopicForm = { ...FULL_FORM, keywords: "AI", youtubeChannel: "", subreddits: "", xHandles: "", xhsKeywords: "", douyinKeywords: "", deepTranscripts: true };
  const fetchImpl = fetchFrom((_url, init) => {
    const body = JSON.parse(String(init?.body)) as { endpoint: string; input?: { body?: { videoId?: string } } };
    if (body.endpoint === "/free/youtube/search") {
      return runBody({ data: [{ id: "v1", title: "YT", url: "https://y/watch?v=v1", viewCount: 10, duration: 700 }] });
    }
    if (body.endpoint === "/free/tiktok/search") {
      return runBody({ data: [{ id: "t1", title: "TT", url: "https://t/1", playCount: 20, duration: 30 }] });
    }
    if (body.endpoint === "/free/tiktok/transcript") {
      return runBody({ text: "hello transcript" });
    }
    assert.equal(body.input?.body?.videoId, "v1");
    return runBody({ data: [{ id: "c1", text: "nice", likes: 5 }] });
  });
  const dataset = await collectViralTopics("sk-live", form, { fetchImpl, sleep: async () => {} });
  assert.equal(dataset.videos.find((item) => item.src === "tt")?.transcript, "hello transcript");
  assert.equal(dataset.comments.length, 1);
  assert.equal(dataset.runs.length, 4);
  assert.ok(dataset.runs.every((run) => run.ok));
});

test("synthesizeViralTopics prefers Monid and falls back to BYOK", async () => {
  const dataset = createSampleViralDataset();
  const topicsJson = JSON.stringify([{ title: "A", why: "w", format: "f" }, { title: "B", why: "w2", format: "f2" }]);
  const fetchImpl = fetchFrom(() => runBody({ text: topicsJson }));
  const monid = await synthesizeViralTopics(
    { me: "定位", dataset },
    { apiKey: "sk-live", fetchImpl, sleep: async () => {} },
  );
  assert.equal(monid.provider, "monid-mrscraper");
  assert.equal(monid.topics.length, 2);

  const byok = await synthesizeViralTopics(
    { me: "", dataset },
    {
      llm: {
        client: { complete: async () => topicsJson },
        config: { apiKey: "byok", model: "m" },
      },
    },
  );
  assert.equal(byok.provider, "byok");
  assert.equal(byok.topics[0]?.title, "A");

  await assert.rejects(synthesizeViralTopics({ me: "", dataset: { videos: [], comments: [], reddit: [], x: [], cn: [], runs: [] } }), /还没有采集到数据/);
  await assert.rejects(synthesizeViralTopics({ me: "", dataset }), /Monid API Key 或 BYOK/);
});

test("generateViralCover decodes data URLs and rejects non-allowlisted downloads", async () => {
  const fetchImpl = fetchFrom(() => runBody({ data: [{ b64_json: PNG_DATA_URL }] }));
  const cover = await generateViralCover(
    { apiKey: "sk-live", prompt: "p", size: VIRAL_COVER_SIZES["1:1"] },
    { fetchImpl, sleep: async () => {} },
  );
  assert.equal(cover.provider, "monid-openai");
  assert.ok(cover.bytes.length > 8);
  assert.equal(cover.bytes[0], 0x89);

  const blocked = fetchFrom(() => runBody({ data: [{ url: "https://evil.example/x.png" }] }));
  await assert.rejects(
    generateViralCover({ apiKey: "sk-live", prompt: "p", size: VIRAL_COVER_SIZES["1:1"] }, { fetchImpl: blocked, sleep: async () => {} }),
    /允许列表/,
  );
});

test("sample dataset has the documented mix and channel split", () => {
  const dataset = createSampleViralDataset();
  assert.equal(dataset.videos.length, 36);
  assert.equal(dataset.comments.length, 4);
  assert.equal(dataset.reddit.length, 3);
  assert.equal(dataset.x.length, 3);
  assert.equal(dataset.cn.length, 4);
  assert.equal(dataset.runs.length, 8);
  const channel = dataset.videos.filter((item) => item.src === "ch");
  const split = splitChannelByDuration(channel);
  assert.equal(split.shortCount, 4);
  assert.equal(split.longCount, 29);
  assert.ok(split.shortMedianViews > split.longMedianViews);
  assert.equal(createSampleViralTopics().length, 10);
});
