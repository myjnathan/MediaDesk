import { dedupeAndSortDataset } from "./normalize.ts";
import { emptyViralDataset } from "./types.ts";
import type {
  ViralCnSocialItem,
  ViralCommentItem,
  ViralDataset,
  ViralPlatformKey,
  ViralRedditItem,
  ViralTopicSuggestion,
  ViralVideoItem,
  ViralXItem,
} from "./types.ts";

const CHANNEL = "TheoreticallyMedia";
const PUBLISHED_AT = "2026-11-20";

const LONG_TITLES = [
  "AI 视频工作流全解析：从脚本到成片",
  "我用一条提示词做完 10 分钟纪录片",
  "2026 年最值得用的 8 个 AI 剪辑工具",
  "为什么 AI 短片总像塑料？拆解质感来源",
  "从零搭建本地 AI 视频生成工作站",
  "评测：五款文字生成视频模型正面硬刚",
  "AI 配音如何听起来不像机器人",
  "把长视频拆成 30 条短视频的自动化流程",
  "AI 数字人真正能用的三个场景",
  "一个人做频道的完整生产流水线",
  "开源视频模型实战：本地跑通 Wan",
  "AI 生成素材的版权边界在哪里",
  "如何用 AI 把播客变成视频",
  "色彩管理：让 AI 画面看起来像电影",
  "我用 AI 重制了十年前的短片",
  "AI 视频工作流的五个隐藏成本",
  "从数据看：观众为什么划走 AI 内容",
  "混合剪辑：实拍与 AI 素材怎么衔接",
  "自动化字幕与多语言配音实战",
  "AI 时代的频道定位与选题策略",
  "评测：开源唇形同步模型横评",
  "十分钟搭好你的 AI 素材库",
  "AI 视频生成中的镜头语言设计",
  "为什么创作者需要理解扩散模型",
  "从脚本到分镜：AI 辅助叙事结构",
  "我的一平米 AI 工作室搭建记录",
  "AI 短片入围电影节的真实经验",
  "内容团队的 AI 协作流程复盘",
  "2027 年 AI 视频会走向哪里",
] as const;

const SHORT_TITLES = [
  "30 秒看懂 AI 视频工作流",
  "这个 AI 剪辑技巧太省时间了",
  "用一句话生成电影感运镜",
  "AI 工具周报：本周三个更新",
] as const;

function urlFor(src: ViralPlatformKey, id: string): string {
  if (src === "tt") return `https://www.tiktok.com/@demo/video/${id}`;
  if (src === "xhs") return `https://www.xiaohongshu.com/explore/${id}`;
  if (src === "dy") return `https://www.douyin.com/video/${id}`;
  return `https://www.youtube.com/watch?v=${id}`;
}

function video(
  src: ViralPlatformKey,
  id: string,
  title: string,
  views: number,
  likes: number,
  comments: number,
  durationSec: number,
  channel: string,
): ViralVideoItem {
  return {
    kind: "video",
    src,
    id,
    title,
    url: urlFor(src, id),
    views,
    likes,
    comments,
    durationSec,
    channel,
    publishedAt: PUBLISHED_AT,
  };
}

function reddit(
  id: string,
  title: string,
  subreddit: string,
  score: number,
  comments: number,
  selftext: string,
): ViralRedditItem {
  return {
    kind: "reddit",
    id,
    title,
    subreddit,
    score,
    comments,
    url: `https://www.reddit.com/r/${subreddit}/comments/${id}`,
    selftext,
  };
}

function tweet(id: string, text: string, likes: number, retweets: number, replies: number): ViralXItem {
  return {
    kind: "x",
    id,
    text,
    likes,
    retweets,
    replies,
    url: `https://x.com/i/web/status/${id}`,
  };
}

function cn(
  src: "xhs" | "dy",
  id: string,
  title: string,
  author: string,
  likes: number,
  collects: number,
  comments: number,
): ViralCnSocialItem {
  return { kind: "cn", src, id, title, author, likes, collects, comments, url: urlFor(src, id) };
}

function comment(src: ViralPlatformKey, id: string, videoId: string, text: string, likes: number): ViralCommentItem {
  return { kind: "comment", src, id, videoId, text, likes, author: "demo_viewer" };
}

export function createSampleViralDataset(): ViralDataset {
  const dataset = emptyViralDataset();

  LONG_TITLES.forEach((title, index) => {
    const id = `demo-ch-long-${String(index + 1).padStart(2, "0")}`;
    dataset.videos.push(
      video(
        "ch",
        id,
        title,
        42_000 + index * 1_900,
        1_100 + index * 90,
        70 + index * 6,
        600 + index * 40,
        CHANNEL,
      ),
    );
  });

  SHORT_TITLES.forEach((title, index) => {
    const id = `demo-ch-short-${String(index + 1).padStart(2, "0")}`;
    dataset.videos.push(
      video("ch", id, title, 128_000 + index * 21_000, 9_400 + index * 1_500, 210 + index * 30, 42 + index * 9, CHANNEL),
    );
  });

  dataset.videos.push(
    video("yt", "demo-yt-01", "AI 视频工具年度横评：12 款实测", 420_000, 18_000, 1_200, 780, "AI Film Academy"),
    video("tt", "demo-tt-01", "一条提示词生成整支预告片", 880_000, 92_000, 3_100, 38, "@promptcuts"),
    video("tt", "demo-tt-02", "AI 转绘让老照片动起来", 640_000, 61_000, 2_400, 27, "@motionlab"),
  );

  dataset.reddit.push(
    reddit("demo-rd-01", "What actually makes AI video look cinematic?", "aivideo", 4_200, 380, "Lighting and lens language still matter more than the model."),
    reddit("demo-rd-02", "My fully local text-to-video pipeline cost breakdown", "StableDiffusion", 3_100, 260, "A practical breakdown of GPU hours, storage and iteration time."),
    reddit("demo-rd-03", "Clients keep asking for AI avatars. How do you price it?", "videography", 1_800, 190, "Looking for real freelance pricing benchmarks."),
  );

  dataset.x.push(
    tweet("demo-x-01", "The bottleneck in AI video is no longer generation. It is taste.", 12_400, 1_600, 420),
    tweet("demo-x-02", "I replaced my entire b-roll workflow with one local model. Thread.", 8_900, 1_100, 310),
    tweet("demo-x-03", "Short-form rewards hooks. Long-form rewards structure. AI changes neither.", 6_300, 740, 180),
  );

  dataset.cn.push(
    cn("xhs", "demo-xhs-01", "3 个提示词让 AI 画面有电影感", "影像手记", 48_000, 21_000, 1_800),
    cn("xhs", "demo-xhs-02", "一人团队做视频的自动化清单", "效率研究所", 36_000, 18_000, 1_200),
    cn("dy", "demo-dy-01", "AI 数字人口播的正确打开方式", "老王的AI实验室", 210_000, 32_000, 4_600),
    cn("dy", "demo-dy-02", "我把播客自动剪成了 30 条短视频", "剪辑师阿凯", 168_000, 27_000, 3_900),
  );

  dataset.comments.push(
    comment("cm", "demo-cm-01", "demo-ch-long-01", "最需要的是端到端流程，不是又一个模型。", 1_420),
    comment("cm", "demo-cm-02", "demo-ch-long-02", "求一份可复现的提示词模板。", 980),
    comment("cm", "demo-cm-03", "demo-ch-long-03", "本地部署这段能单独出一期吗？", 760),
    comment("cm", "demo-cm-04", "demo-ch-short-01", "30 秒讲清楚了别人 30 分钟没说清的事。", 2_100),
  );

  dataset.runs.push(
    { src: "yt", label: "YouTube 搜索 · AI video", provider: "sft", endpoint: "/free/youtube/search", ok: true, costUsd: 0, itemCount: 1 },
    { src: "tt", label: "TikTok 搜索 · AI video", provider: "sft", endpoint: "/free/tiktok/search", ok: true, costUsd: 0, itemCount: 2 },
    { src: "ch", label: `对标频道 · @${CHANNEL}`, provider: "sft", endpoint: "/free/youtube/channel-videos", ok: true, costUsd: 0, itemCount: 33 },
    { src: "rd", label: "Reddit · r/aivideo", provider: "sft", endpoint: "/free/reddit/subreddit-posts", ok: true, costUsd: 0, itemCount: 3 },
    { src: "x", label: "X · @demo_creator", provider: "twitterdata.io", endpoint: "/users/tweets", ok: true, costUsd: 0.00025, itemCount: 3 },
    { src: "xhs", label: "小红书 · AI 视频", provider: "anyapi", endpoint: "/rednote.search", ok: true, costUsd: 0.012, itemCount: 2 },
    { src: "dy", label: "抖音 · AI 视频", provider: "tikhub", endpoint: "/api/v1/douyin/search/fetch_general_search_v2", ok: true, costUsd: 0.01, itemCount: 2 },
    { src: "cm", label: "YouTube 评论", provider: "sft", endpoint: "/free/youtube/comments", ok: true, costUsd: 0, itemCount: 4 },
  );

  return dedupeAndSortDataset(dataset);
}

export function createSampleViralTopics(): ViralTopicSuggestion[] {
  return [
    {
      title: "我用一条提示词做完了整支预告片",
      why: "TikTok 预告片样本 88 万播放，短视频对「一句话成片」的完播反馈最强。",
      format: "抖音 / TikTok 竖屏短视频，45 秒",
    },
    {
      title: "AI 短片为什么一眼假：三个质感开关",
      why: "Reddit 与 YouTube 头部内容都在讨论「塑料感」，痛点明确且可演示。",
      format: "YouTube 长视频，8-12 分钟",
    },
    {
      title: "把 1 小时播客自动剪成 30 条短视频",
      why: "抖音同类内容 16.8 万赞，且工作流可复用，适合建立专业信任。",
      format: "小红书图文 + B 站长视频",
    },
    {
      title: "本地部署视频模型到底要花多少钱",
      why: "本地部署帖持续获得高互动，成本清单是收藏型内容。",
      format: "公众号长文 + YouTube 实测",
    },
    {
      title: "一人团队的 AI 视频生产流水线",
      why: "对标频道长视频中位播放 6.8 万，流程类内容具备长尾价值。",
      format: "YouTube 长视频 + 流程图",
    },
    {
      title: "数字人口播真正能用的三个场景",
      why: "抖音数字人样本 21 万赞，但多数内容只讲工具，缺少边界讨论。",
      format: "抖音口播 + 小红书拆解",
    },
    {
      title: "实拍和 AI 素材怎么无缝衔接",
      why: "混合剪辑是创作者从玩具走向商单的关键门槛，搜索需求稳定。",
      format: "B 站教程，10 分钟",
    },
    {
      title: "AI 配音去机器味的五个细节",
      why: "配音问题高频出现在评论与 Reddit 讨论中，适合做对比演示。",
      format: "YouTube 短视频 + 图文",
    },
    {
      title: "2027 年 AI 视频会走向哪里",
      why: "趋势判断类内容互动高，适合作为年终盘点建立观点。",
      format: "长视频 + X 推文串",
    },
    {
      title: "AI 生成素材的版权边界",
      why: "客户与平台合规焦虑上升，专业解释能带来商单咨询。",
      format: "公众号深度文章 + 视频摘要",
    },
  ];
}
