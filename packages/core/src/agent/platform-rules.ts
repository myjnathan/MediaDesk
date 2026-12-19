import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export type EditorialPlatformId = DraftTargetPlatform | "zhihu";

export const EDITORIAL_PLATFORMS = [
  "wechat-mp", "xiaohongshu", "douyin", "wechat-channels", "zhihu", "sspai", "woshipm", "uisdc", "x",
] as const satisfies readonly EditorialPlatformId[];

export interface PlatformEditorialRule {
  id: EditorialPlatformId;
  label: string;
  aliases: readonly string[];
  titleRange: string;
  bodyRange: string;
  visualFormat: string;
  coreMetrics: readonly string[];
  hookFormula: string;
  rhythmGuidance: string;
  complianceRedlines: readonly string[];
}

export const ANTI_AI_SLOP_BANNED_PHRASES: readonly string[] = [
  "赋能", "抓手", "闭环", "底层逻辑", "组合拳", "降维打击",
  "综上所述", "总而言之", "值得注意的是", "不可否认", "不言而喻", "显而易见", "颠覆性",
];

export const ANTI_AI_SLOP_RULES: readonly string[] = [
  "严禁空洞黑话（赋能/抓手/闭环/底层逻辑/组合拳/降维打击）与翻译腔连接词（综上所述/总而言之/值得注意的是/不可否认）。",
  "禁止工整三段式排比和「不仅……而且……」「与其说……不如说……」假对比模板，改用长短句交错的自然表达。",
  "首句直接抛出反共识结论、具体痛点或真实场景，禁止「随着时代/AI 的发展」式宏大铺垫。",
  "论点必须落地到一手实测、具体数字、步骤或真实案例，拒绝空泛总结与正确废话。",
  "结尾不强行拔高升华或机械复述全文，只留一个可执行动作、真诚提问或锋利余味。",
];

export const PLATFORM_EDITORIAL_RULES: Readonly<Record<EditorialPlatformId, PlatformEditorialRule>> = {
  "wechat-mp": {
    id: "wechat-mp", label: "微信公众号",
    aliases: ["wechat-mp", "wechat", "weixin", "mp", "公众号", "微信公众号", "微信公号", "小绿书"],
    titleRange: "≤64 字（建议 16–28 字）",
    bodyRange: "长文 1,500–3,500 字（小绿书 300–600 字）",
    visualFormat: "2.35:1 首图（1080×460）+ 1:1 方形封面（1080×1080）",
    coreMetrics: ["分享率", "完读率", "划线率"],
    hookFormula: "前 3 行用反共识判断、具体利益点或痛点场景留住读者，直接点出全文价值。",
    rhythmGuidance: "每 300–450 字设小标题或金句引用，短段落控制 2–4 句，留足移动端呼吸感。",
    complianceRedlines: [
      "严禁正文与评论区留个人微信号/二维码/非公众号外链",
      "严禁纯 AI 糊弄文，按《人工智能生成合成内容标识办法》标注 AIGC",
      "禁用广告法极限词（最/第一/唯一/顶级/天花板）",
    ],
  },
  xiaohongshu: {
    id: "xiaohongshu", label: "小红书",
    aliases: ["xiaohongshu", "xhs", "redbook", "red", "小红书"],
    titleRange: "≤20 字（痛点/数字/场景强点击）",
    bodyRange: "≤1,000 字（建议 300–700 字）",
    visualFormat: "3:4 竖版封面与信息图卡（1080×1440）",
    coreMetrics: ["点击率 CTR", "藏赞比", "评论互动"],
    hookFormula: "首图大字报 + 标题直击痛点或反差数字，首句 20 字内亮出实测结果。",
    rhythmGuidance: "单行尽量 ≤18 字、多空行留白，克制 Emoji 分点，结尾自然提问促评论。",
    complianceRedlines: [
      "严禁留联系方式及谐音变体（v❤/薇信/zui 会被 OCR 实时识别限流）",
      "严禁未报备蒲公英商单软广",
      "严禁极限词与医疗疗效/理财收益承诺",
    ],
  },
  douyin: {
    id: "douyin", label: "抖音",
    aliases: ["douyin", "dy", "tiktok", "抖音"],
    titleRange: "≤55 字",
    bodyRange: "口播脚本/图文 ≤1,000 字",
    visualFormat: "9:16 竖屏图文短视频（1080×1920）",
    coreMetrics: ["3 秒留存", "完播率", "评论率"],
    hookFormula: "黄金前 3 秒（15–30 字）给视听冲突、反常识结论或具体数字结果。",
    rhythmGuidance: "全口语短句、去书面语，每 5–8 秒一个信息/情绪转折或案例钩子。",
    complianceRedlines: [
      "字幕/口播/画面手势实时 ASR+OCR 审核",
      "严禁口播“加微信”（须用企业号官方组件）",
      "医疗金融无资质严禁承诺疗效与收益",
    ],
  },
  "wechat-channels": {
    id: "wechat-channels", label: "微信视频号",
    aliases: ["wechat-channels", "channels", "shipinhao", "sph", "视频号", "微信视频号"],
    titleRange: "≤30 字", bodyRange: "≤1,000 字",
    visualFormat: "9:16 或 3:4 真诚叙事卡片/短视频",
    coreMetrics: ["好友推荐转发", "完播率", "私域承接"],
    hookFormula: "克制真诚开场，讲清与 28–55 岁熟人社交圈相关的真实经验或避坑提醒。",
    rhythmGuidance: "情绪稳重不浮夸，字幕大字清晰，适合无心理负担转发给朋友或家人。",
    complianceRedlines: ["严禁站外平台导流与诱导分享", "合规转化仅走微信小店/企业微信/公众号关联"],
  },
  zhihu: {
    id: "zhihu", label: "知乎", aliases: ["zhihu", "zh", "知乎"],
    titleRange: "紧扣问题核心（结论式/实测式）", bodyRange: "1,200–4,000 字",
    visualFormat: "信息图、对比表格、一手实测截图",
    coreMetrics: ["赞同", "收藏", "搜索与 AI(GEO) 引用密度"],
    hookFormula: "黄金前三行直接亮结论或反共识判断，并给出核心事实支撑。",
    rhythmGuidance: "金字塔结构 + H2/H3 清晰层级，多用对比表与一手实测数据。",
    complianceRedlines: ["严禁 SEO 堆砌与空洞 AI 总结", "引用数据须标明来源与前提边界"],
  },
  sspai: {
    id: "sspai", label: "少数派", aliases: ["sspai", "少数派"],
    titleRange: "≤40 字（克制精准、零标题党）", bodyRange: "2,000–5,000 字",
    visualFormat: "真实软件截图、对比表、可复现工作流图",
    coreMetrics: ["精选/首页推荐率", "收藏率"],
    hookFormula: "从真实工作流痛点切入，不夸大效果，先交代版本、环境与适用条件。",
    rhythmGuidance: "真实痛点 → 可复现工作流 → 客观优缺点与替代方案，中英文规范空格。",
    complianceRedlines: ["遵循《少数派审阅规则》与首发偏好", "严禁纯 AI 编造评测结论"],
  },
  woshipm: {
    id: "woshipm", label: "人人都是产品经理", aliases: ["woshipm", "人人都是产品经理", "产品经理"],
    titleRange: "≤45 字（问题/拆解导向）", bodyRange: "2,000–4,500 字",
    visualFormat: "产品流程图、交互对比截图、指标拆解表",
    coreMetrics: ["收藏率", "专业评论", "专栏推荐"],
    hookFormula: "交代业务背景与核心矛盾，直接抛出可迁移的产品方法论或复盘结论。",
    rhythmGuidance: "按「业务背景 → 关键决策拆解 → 指标验证 → 适用边界」推进。",
    complianceRedlines: ["严禁泄露未公开商业机密", "案例须注明观察时间与业务前提"],
  },
  uisdc: {
    id: "uisdc", label: "优设", aliases: ["uisdc", "优设", "优设网"],
    titleRange: "≤40 字（技法/案例导向）", bodyRange: "1,500–3,500 字",
    visualFormat: "高分辨率 Before/After 视觉对比图与标注拆解",
    coreMetrics: ["收藏率", "案例转发", "首页精选"],
    hookFormula: "先亮视觉成果或典型反面案例，再拆解背后的设计原则与实操步骤。",
    rhythmGuidance: "图文紧密对应，每个设计判断附可复用参数、网格或版式依据。",
    complianceRedlines: ["严禁未授权商用素材充当原创", "须标明参考案例来源"],
  },
  x: {
    id: "x", label: "X / Twitter", aliases: ["x", "twitter", "tweet", "thread", "推特"],
    titleRange: "单条 ≤280 加权字符（中文按 2 计）", bodyRange: "单条精炼或 4–8 条 Thread 串推",
    visualFormat: "高信息密度截图、代码片段、16:9 信息卡片",
    coreMetrics: ["转推 Retweet", "深度回复 Reply"],
    hookFormula: "Tweet 1 用强观点、一手实测数据或反常识观察打穿信息流。",
    rhythmGuidance: "Thread 每条 1 个核心论点配图/代码块，链接与 CTA 放末条或回复。",
    complianceRedlines: ["避免首条裸外链限流", "严禁互动诱导垃圾帖"],
  },
};

const ALIAS_LOOKUP = new Map<string, EditorialPlatformId>();
for (const id of EDITORIAL_PLATFORMS) {
  const rule = PLATFORM_EDITORIAL_RULES[id];
  ALIAS_LOOKUP.set(id, id);
  ALIAS_LOOKUP.set(rule.label.toLowerCase(), id);
  for (const alias of rule.aliases) ALIAS_LOOKUP.set(alias.toLowerCase(), id);
}

export function isEditorialPlatform(value: unknown): value is EditorialPlatformId {
  return typeof value === "string" && (EDITORIAL_PLATFORMS as readonly string[]).includes(value);
}

export function resolvePlatformIds(input: string | readonly string[] | undefined): EditorialPlatformId[] {
  if (!input) return [];
  const rawItems = typeof input === "string" ? [input] : input;
  const resolved: EditorialPlatformId[] = [];
  const seen = new Set<EditorialPlatformId>();
  const push = (token: string): void => {
    const id = ALIAS_LOOKUP.get(token.trim().toLowerCase());
    if (id && !seen.has(id)) {
      seen.add(id);
      resolved.push(id);
    }
  };
  for (const item of rawItems) {
    if (typeof item !== "string") continue;
    const direct = ALIAS_LOOKUP.get(item.trim().toLowerCase());
    if (direct) push(direct);
    else for (const part of item.split(/[,，、;；\s/|]+/)) push(part);
  }
  return resolved;
}

function detectPlatformsInText(text: string): EditorialPlatformId[] {
  const lower = text.trim().toLowerCase();
  if (!lower) return [];
  return EDITORIAL_PLATFORMS.filter((id) => {
    const rule = PLATFORM_EDITORIAL_RULES[id];
    return [id, rule.label, ...rule.aliases].some((alias) => {
      const key = alias.toLowerCase();
      if (/^[a-z0-9-]+$/i.test(key)) {
        const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(?:^|[^a-z0-9_-])${esc}(?:$|[^a-z0-9_-])`, "i").test(lower);
      }
      return lower.includes(key);
    });
  });
}

export interface PlatformRuleSelectionInput {
  explicitPlatform?: string | null;
  promptText?: string;
  draftScheduledPlatforms?: readonly string[];
  primaryPlatforms?: readonly EditorialPlatformId[];
  maxPlatforms?: number;
}

export function selectPlatformRulesForTurn(input: PlatformRuleSelectionInput): PlatformEditorialRule[] {
  const rawLimit = input.maxPlatforms ?? 2;
  const limit = Math.min(3, Math.max(1, Math.floor(Number.isFinite(rawLimit) ? rawLimit : 2)));
  const ordered: EditorialPlatformId[] = [];
  const seen = new Set<EditorialPlatformId>();
  const append = (ids: readonly EditorialPlatformId[]): void => {
    for (const id of ids) if (!seen.has(id)) { seen.add(id); ordered.push(id); }
  };
  append(resolvePlatformIds(input.explicitPlatform ?? undefined));
  if (input.promptText) append(detectPlatformsInText(input.promptText));
  if (input.draftScheduledPlatforms) append(resolvePlatformIds(input.draftScheduledPlatforms));
  if (input.primaryPlatforms) append(input.primaryPlatforms.filter((p): p is EditorialPlatformId => isEditorialPlatform(p)));
  return ordered.slice(0, limit).map((id) => PLATFORM_EDITORIAL_RULES[id]);
}

export function renderPlatformRulesPrompt(rules: readonly PlatformEditorialRule[], maxChars = 1100): string {
  if (rules.length === 0) return "";
  const lines: string[] = ["## 目标平台编辑规范与合规红线"];
  for (const rule of rules) {
    lines.push(
      `### ${rule.label}（\`${rule.id}\`）`,
      `- 规格：标题 ${rule.titleRange}｜正文 ${rule.bodyRange}｜视觉 ${rule.visualFormat}`,
      `- 钩子与节奏：${rule.hookFormula}${rule.rhythmGuidance}（指标：${rule.coreMetrics.join("/")}）`,
      `- 合规红线：${rule.complianceRedlines.join("；")}`,
    );
  }
  const output = lines.join("\n");
  return output.length <= maxChars ? output : `${output.slice(0, Math.max(1, maxChars - 1))}…`;
}
