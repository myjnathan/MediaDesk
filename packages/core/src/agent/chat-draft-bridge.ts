// Chat → Workshop draft bridge. Classifies an explicit creation request, an
// explicit edit request, or an ordinary question so chat turns never rewrite a
// selected draft unless the user actually asked to change it. Also owns the
// creation prompt and the parser that keeps explanations, reasoning traces and
// tool logs out of persisted draft content.

import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import { normalizeAssistantReply } from "./output-normalizer.ts";

export interface ChatBridgeTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatDraftCreateIntent {
  kind: "create";
  topic: string;
  platform: DraftTargetPlatform | null;
  separate: boolean;
}

export type ChatDraftIntent =
  | ChatDraftCreateIntent
  | { kind: "edit" }
  | { kind: "question" };

export type ChatTurnRoute = "create" | "rewrite" | "agent";

export interface ChatTurnRouteInput {
  message: string;
  forceAgent?: boolean;
  forceRewrite?: boolean;
  selectedDraftId?: string | null;
  activeTab?: string | null;
}

const DRAFT_PLATFORM_LABELS: Record<DraftTargetPlatform, string> = {
  "wechat-mp": "微信公众号",
  xiaohongshu: "小红书",
  douyin: "抖音",
  "wechat-channels": "微信视频号",
  sspai: "少数派",
  woshipm: "人人都是产品经理",
  uisdc: "UI 中国",
  x: "X（推特）",
};

const DRAFT_PLATFORM_GUIDANCE: Record<DraftTargetPlatform, string> = {
  "wechat-mp": "微信公众号长文：标题 16–28 字，正文结构清晰、有小标题，800–1500 字，适合深度阅读。",
  xiaohongshu: "小红书图文：标题不超过 20 字、直击痛点或场景，正文 300–700 字，短句分段留白，可附少量话题标签。",
  douyin: "抖音口播：前 3 秒给出强钩子，口语化分镜脚本，逐段节奏紧凑，结尾有明确互动引导。",
  "wechat-channels": "微信视频号：短口播或图文配文，真实生活化表达，简洁直接。",
  sspai: "少数派：克制、信息密度高的效率或数字生活文章，标题精准不标题党。",
  woshipm: "人人都是产品经理：结构化的产品/运营分析文章，论点与案例清晰。",
  uisdc: "UI 中国：设计实践与案例解析，专业克制，条理分明。",
  x: "X（推特）：简短有力的主帖（≤280 字符）或短线程，观点鲜明。",
};

const PLATFORM_PATTERNS: ReadonlyArray<[DraftTargetPlatform, RegExp]> = [
  ["wechat-channels", /视频号/],
  ["xiaohongshu", /小红书|红薯/],
  ["wechat-mp", /公众号|微信(?!视频号)/],
  ["douyin", /抖音/],
  ["sspai", /少数派|sspai/i],
  ["woshipm", /人人都是产品经理|woshipm/i],
  ["uisdc", /ui\s*中国|uisdc/i],
  ["x", /推特|twitter|(?:^|[\s，,。])[xX](?:$|[\s，,。])/i],
];

const PLATFORM_SUFFIX = "(?:小红书|红薯|公众号|微信公众平台|微信公众号|微信|抖音|视频号|少数派|人人都是产品经理|ui\\s*中国|推文|文章|图文|笔记|文案|稿子|帖子|长文|短文|内容|草稿)";

const QUANTIFIER = "(?:一篇|一份|一条|一则|一版|一个|篇|份|条|则|个)";
const CREATE_VERB = "(?:撰写|创作|生成|起草|拟写|写|做|来|出|拟)";
const CREATE_PREFIX =
  "(?:(?:另外|另|再|重新|新|单独|额外|顺手|帮我|帮忙|请|麻烦|给我|替我|为我|你|您|能不能|可以|能否)\\s*)*";
const CREATE_RE = new RegExp(
  `${CREATE_PREFIX}(?:(?:撰写|创作|生成|起草|拟写|(?<!改|续|描)写|做|来|出|拟)\\s*(?:${QUANTIFIER}|(?:小红书|公众号|抖音|视频号|文章|图文|笔记|文案|稿子|帖子|推文|长文|短文|内容)))`,
);
const SEPARATE_RE =
  /(?:另写|另起|另外写|另外来|再写|再来一篇|再给我写|新写|重新写|重新创作|单独写|换一篇|换一个)/;

const EDIT_VERB_RE =
  /(?:修改|改写|改为|改成|改短|改长|改得|改一下|改下|改一改|改改|改通顺|改标题|改|润色|重写|重做|缩写|缩短|压短|精简|压缩|删减|删短|删掉|删除|删去|去掉|替换|换成|换掉|补充|补上|续写|扩写|拉长|展开|优化|打磨|精炼|调整|调短|调长|合并|拆分|加上|加个|添加|增加|减少)/;

const NEGATED_EDIT_RE =
  /(?:不要|别|不用|无需|不需要|禁止|不能|勿).{0,6}(?:改|修改|动|删|优化|润色|调整|覆盖)/;

const QUESTION_HINT_RE =
  /(?:怎么|如何|为什么|为何|是什么|什么|哪些|哪个|哪里|多少|是否|有没有|能否告诉我|建议|意见|看法|吗[？?]|呢[？?])/;

function normalizeMessage(message: unknown): string {
  return (typeof message === "string" ? message : "").replace(/\s+/g, " ").trim();
}

function detectDraftPlatform(message: string): DraftTargetPlatform | null {
  const text = normalizeMessage(message);
  for (const [platform, pattern] of PLATFORM_PATTERNS) {
    if (pattern.test(text)) return platform;
  }
  return null;
}

function cleanTopic(raw: string | undefined): string {
  if (!raw) return "";
  let topic = raw.replace(/[\r\n]+/g, " ").trim();
  topic = topic
    .replace(/^[「『“"'《【[]+/, "")
    .replace(/[」』”"'》】\]]+$/, "")
    .replace(/^(?:关于|有关|主题(?:是|为|[:：])?|题目(?:是|为|[:：])?|以)\s*/i, "");
  topic = topic.replace(new RegExp(`的?${PLATFORM_SUFFIX}(?:图文|笔记|文章|文案)?$`, "i"), "");
  topic = topic.replace(/^[的\s:：，,。.!！?？]+|[的\s:：，,。.!！?？]+$/g, "");
  return topic.trim();
}

function extractTopic(message: string): string {
  const explicit = /(?:主题|题目)(?:是|为|[:：])?\s*([^，,。.!！?？\n]+)/.exec(message);
  if (explicit) {
    const topic = cleanTopic(explicit[1]);
    if (topic.length > 0) return topic;
  }
  const about = /(?:关于|有关|聊聊|聊一聊|写写|写一下)\s*([^，,。.!！?？\n]+)/.exec(message);
  if (about) {
    const topic = cleanTopic(about[1]);
    if (topic.length > 0) return topic;
  }
  const theme = /以\s*([^，,。.!！?？\n]{1,50}?)\s*为(?:主)?题/.exec(message);
  if (theme) {
    const topic = cleanTopic(theme[1]);
    if (topic.length > 0) return topic;
  }
  const tail = new RegExp(
    `${CREATE_PREFIX}${CREATE_VERB}\\s*(?:${QUANTIFIER})?\\s*([^，,。.!？?\\n]{1,50}?)\\s*的?${PLATFORM_SUFFIX}`,
  ).exec(message);
  if (tail) {
    const topic = cleanTopic(tail[1]);
    if (topic.length > 0) return topic;
  }
  return "";
}

function isEditRequest(text: string): boolean {
  if (!EDIT_VERB_RE.test(text)) return false;
  if (NEGATED_EDIT_RE.test(text)) return false;
  if (QUESTION_HINT_RE.test(text) && !/^(?:请|帮我|麻烦|给我|帮忙)?\s*(?:把|将)/.test(text)) {
    return false;
  }
  return true;
}

export function classifyChatDraftIntent(message: string): ChatDraftIntent {
  const text = normalizeMessage(message);
  if (text.length === 0) return { kind: "question" };
  if (/(?:如何|怎么|怎样|为什么|先别|不要|不用|无需|别急着|不想|不需要).{0,6}(?:写|创作|起草|生成|做)(?:一|个|篇|条|份|图文|文案|稿|小红书|公众号|抖音|视频号)/.test(text)) {
    return { kind: "question" };
  }
  if (CREATE_RE.test(text)) {
    return {
      kind: "create",
      topic: extractTopic(text),
      platform: detectDraftPlatform(text),
      separate: SEPARATE_RE.test(text),
    };
  }
  if (/^(?:按刚才的要求)?再(?:试|来)一次[。！!]*$/.test(text)) return { kind: "edit" };
  if (isEditRequest(text)) return { kind: "edit" };
  return { kind: "question" };
}

export function routeChatTurn(input: ChatTurnRouteInput): {
  route: ChatTurnRoute;
  intent: ChatDraftIntent;
} {
  const intent = classifyChatDraftIntent(input.message);
  if (input.forceAgent === true) return { route: "agent", intent };
  if (intent.kind === "create") return { route: "create", intent };
  const selectedDraftId =
    typeof input.selectedDraftId === "string" && input.selectedDraftId.length > 0
      ? input.selectedDraftId
      : null;
  const inWorkshop = input.activeTab === "workshop";
  if (
    selectedDraftId &&
    ((inWorkshop && intent.kind === "edit") || input.forceRewrite === true)
  ) {
    return { route: "rewrite", intent };
  }
  return { route: "agent", intent };
}

const CREATE_SYSTEM_PROMPT = [
  "你是 CreatorHub 的中文创作助手，负责把创作者的明确创作请求写成一篇可直接编辑的 Markdown 草稿。",
  "输出要求：",
  "1. 只输出文章本身；第一行固定写 `# 标题`，空一行后写正文。",
  "2. 不要输出思考过程、解释说明、工具调用日志、代码围栏或“好的/以下是”等开场白。",
  "3. 内容要完整、具体、可直接阅读，不要写成大纲、占位符或写作建议。",
  "4. 配图与排版由应用完成。不要虚构图片链接、插图占位符或配图说明。话题标签紧跟井号，不使用标题格式。",
  "5. 用户指定的字数、风格优先于平台默认建议。只生成草稿文本，绝不发布、推送或声称已发布。",
].join("\n");

const MAX_STYLE_CHARS = 1400;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_CHARS = 600;

function clampText(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text;
}

export interface DraftCreatePromptInput {
  message: string;
  topic?: string;
  platform?: DraftTargetPlatform | null;
  styleMarkdown?: string;
  history?: readonly ChatBridgeTurn[];
}

export function buildDraftCreateMessages(
  input: DraftCreatePromptInput,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const platform = input.platform ?? detectDraftPlatform(input.message);
  const topic = (input.topic ?? "").trim() || extractTopic(input.message) || "根据创作要求确定";
  const sections = [`【创作要求】\n${input.message}`];
  sections.push(`【主题】\n${topic}`);
  sections.push(`【目标平台】\n${platform ? DRAFT_PLATFORM_LABELS[platform] : "通用图文"}`);
  if (platform) sections.push(`【平台要点】\n${DRAFT_PLATFORM_GUIDANCE[platform]}`);
  const style = (input.styleMarkdown ?? "").trim();
  if (style.length > 0) sections.push(`【写作风格】\n${clampText(style, MAX_STYLE_CHARS)}`);
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: CREATE_SYSTEM_PROMPT },
  ];
  for (const turn of (input.history ?? []).slice(-MAX_HISTORY_TURNS)) {
    if (typeof turn.content !== "string" || turn.content.trim().length === 0) continue;
    messages.push({ role: turn.role, content: clampText(turn.content.trim(), MAX_HISTORY_CHARS) });
  }
  messages.push({ role: "user", content: sections.join("\n\n") });
  return messages;
}

export function flattenChatMessages(
  messages: ReadonlyArray<{ role: string; content: string }>,
): string {
  return messages
    .map((message) => {
      const label = message.role === "system" ? "系统" : message.role === "assistant" ? "助手" : "用户";
      return `【${label}】\n${message.content}`;
    })
    .join("\n\n");
}

const FENCE_RE = /^```[A-Za-z0-9_-]*\s*\n([\s\S]*?)\n```$/;
const META_LEAD_RE =
  /^(?:好的|当然|没问题|明白|收到|以下是|这是|下面|这里|已为你|已为|已生成|已写好|我为你|为你|根据你的要求|按照你的要求|按你的要求|为你生成|已完成|草稿如下)/i;
const TOOL_LOG_RE =
  /^(?:工具(?:调用|结果)?|Tool(?:\s*call|\s*result)?|调用(?:工具)?|执行(?:中|结果)?|思考(?:过程)?|分析)\s*[:：]/i;
const NOTE_LINE_RE =
  /^(?:希望|如需|如果需要|如果需要我|需要我|可以继续|以上是|以上为|全文约|字数|提示|注|备注)\s*[:：]?/;
const META_FILLER_RE =
  /^(?:好的[，,]?\s*|当然[，,]?\s*)?(?:以下|下面|这是|这里)[^。\n]{0,40}(?:一篇|一份|一条|一份关于|关于)[^：:\n]{0,40}[：:]$/;

function cleanTitle(raw: string): string {
  return raw
    .replace(/^[「『“"'《【[]+/, "")
    .replace(/[」』”"'》】\]]+$/, "")
    .replace(/[*_`~]/g, "")
    .replace(/^#+\s*/, "")
    .trim()
    .slice(0, 60);
}

function isHeading(line: string): boolean {
  return /^#{1,6}\s+\S/.test(line.trim());
}

export interface ParsedGeneratedDraft {
  title: string;
  markdown: string;
}

export function parseGeneratedDraft(
  raw: unknown,
  fallbackTopic?: string,
): ParsedGeneratedDraft | null {
  const normalized = normalizeAssistantReply(typeof raw === "string" ? raw : "");
  let text = normalized.reply.trim();
  if (text.length === 0) return null;
  const unwrapFence = (value: string): string => {
    const fenced = FENCE_RE.exec(value.trim());
    return fenced ? fenced[1]!.trim() : value;
  };
  text = unwrapFence(text);

  const lines = text.split("\n");
  while (lines.length > 0) {
    const first = lines[0]!.trim();
    if (
      first.length === 0 ||
      TOOL_LOG_RE.test(first) ||
      META_FILLER_RE.test(first) ||
      (META_LEAD_RE.test(first) && !isHeading(first))
    ) {
      lines.shift();
      continue;
    }
    break;
  }
  while (lines.length > 0) {
    const last = lines[lines.length - 1]!.trim();
    if (last.length === 0 || (NOTE_LINE_RE.test(last) && last.length <= 90)) {
      lines.pop();
      continue;
    }
    break;
  }
  text = unwrapFence(lines.join("\n"));
  lines.length = 0;
  lines.push(...text.split("\n"));

  const cleaned = lines.filter((line) => !TOOL_LOG_RE.test(line.trim()));
  let markdown = cleaned.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (markdown.length === 0) return null;

  const workLines = markdown.split("\n");
  let title = "";
  const firstIndex = workLines.findIndex((line) => line.trim().length > 0);
  if (firstIndex >= 0) {
    const first = workLines[firstIndex]!.trim();
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(first);
    const labelled = /^(?:\*\*)?(?:标题|题目)(?:\*\*)?\s*[:：]\s*(.+?)(?:\*\*)?$/.exec(first);
    if (heading) {
      title = cleanTitle(heading[1]!.replace(/^[「『“"'《【[]+/, "").replace(/[」』”"'》】\]]+$/, ""));
    } else if (labelled) {
      title = cleanTitle(labelled[1]!);
      workLines.splice(firstIndex, 1);
    }
  }

  if (title.length === 0) {
    const fallback = cleanTopic(fallbackTopic);
    title = fallback.length > 0 ? fallback : "未命名草稿";
  }
  markdown = workLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const bodyText = workLines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !isHeading(line) && !/^(?:[-*_]{3,})$/.test(line))
    .join("");
  if (bodyText.length < 2) return null;

  return { title, markdown };
}
