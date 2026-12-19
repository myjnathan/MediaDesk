# Spec 06: MediaDesk Pi Agent Multimodal Generation & Chinese Self-Media Creator Harness

- **Status**: Approved for Implementation
- **Target Repo**: `/Users/beansmac/Documents/Codemylife/creatorhub-desktop`
- **Architecture Pattern**: Draft-First · Pull-Only · CLI-First · Zero New IPC Channels · Disjoint Multi-Worker Delivery
- **Constraints**: 8-Gate `scripts/verify.sh`, Craft Floor (`design-tokens.css` only), CSP (`connect-src 'none'`, `img-src 'self' data: file: blob:`, `media-src 'self' blob:`, `style-src 'self'`), `erasableSyntaxOnly: true`, zero Electron imports in `packages/core/**`, `createMediaDeskTools()` frozen at 12 read-only tools.

---

## 1. Executive Summary & Architectural Invariants

This specification upgrades MediaDesk's embedded Pi Agent ("Pi Harness") along two orthogonal axes that converge cleanly in Phase 4:

1. **Track A — Chinese Self-Media Creator Harness (`CreatorProfile` + `PLATFORM_EDITORIAL_RULES` + 8-Layer Prompt + Playbooks + CLI)**
   - Introduces a versioned, structured `CreatorProfile` stored at `studio/CREATOR_PROFILE.json` (canonical constant `CREATOR_PROFILE_KEY`) and managed via `mediadesk profile get|set|reset` (reusing existing `cli:exec` IPC — zero new IPC channels).
   - Adds deterministic 2025–2026 Chinese self-media platform editorial norms & compliance redlines (`wechat-mp`, `xiaohongshu`, `douyin`, `wechat-channels`, `zhihu`, `sspai`, `x`) plus universal Chinese Anti-AI-Slop rules.
   - Upgrades `buildHarnessSystemPrompt()` to an 8-layer budgeted prompt (~2,800–4,000 CJK chars max) and enriches `agent-workspace-summary.ts` with `CreatorProfile` digest, `analyticsStore.overview()` performance feedback loop, `mediaLibrary.listAssets()` summary, and multimodal capability hints.
   - Upgrades `CREATOR_PLAYBOOKS` (including a new `repurpose-multiplatform` workshop playbook and profile-aware `optimize-style` / `pick-viral` / `title-ideas` / `compliance-check` / `plan-week`).

2. **Track B — Real Multimodal Generation Engine & Inline Chat Media Gallery**
   - Adds a multi-provider BYOK AI Image Client (`packages/core/src/media/ai-image-client.ts`) supporting OpenAI `gpt-image-1` (omits `response_format`), SiliconFlow `FLUX.1-schnell` / `Kolors` (`image_size` + immediate server-side fetch of expiring S3 URLs), Google Gemini `gemini-2.5-flash-image` (`:generateContent` + `responseModalities: ["TEXT", "IMAGE"]`), OpenAI-compatible relays (`302.ai`, `aihubmix`, `newapi`, `openrouter`), and Monid fallback (`monid_api_key`).
   - Adds 4 multimodal Pi Agent tools in a **separate** factory `createMediaDeskMultimodalTools(host)` (`packages/core/src/agent/multimodal-tools.ts`):
     1. `generate_card_images` — paginated 1080×1440 (`3:4`) card PNGs via local `buildCardPages` + `renderCardHtmlPages` + `captureCardHtml`
     2. `generate_cover_images` — paired WeChat MP hero (`1080×460`, `2.35:1`) + square (`1080×1080`, `1:1`) covers via `buildWechatCover` + `renderWechatCoverHtml` + `captureCardHtml` (optional AI or MediaLibrary base image, deterministic gradient fallback)
     3. `generate_ai_image` — BYOK image cascade with **guaranteed non-throwing local typographic card fallback** when the active model is text-only (e.g., DeepSeek-only) or upstream fails
     4. `compose_video_storyboard` — renders 2–12 ordered storyboard PNG frames ready for 1-click renderer `.webm` synthesis
   - **Zero Session Bloat / Zero Context Bloat**: Tool `content[0].text` and persisted `toolResult.details` in `agent/sessions/<sessionId>.json` **NEVER** contain base64 or `dataUrl`. Binary assets are written to `<dataDir>/agent-previews/<sha256>.<ext>` (LRU cap = 100 files, keeping MediaLibrary unpolluted until explicit user action). `extractAgentAttachments()` in Main hydrates `dataUrl` **strictly on the transient IPC `AgentPromptResponse.attachments`** payload (capped at 2 MB per image, 12 items per turn).
   - **Zero New IPC Channels & Strict CSP Compliance**:
     - Renderer `ChatMediaGallery.tsx` displays images via `dataUrl || fileUrl` (`img-src 'self' data: file: blob:`).
     - "存到素材库" calls existing `"media:import"` IPC with base64 stripped from `dataUrl`.
     - "下载 PNG" decodes base64 in pure JS (`atob` → `Uint8Array` → `Blob` → `URL.createObjectURL`, **zero `fetch()`** for `connect-src 'none'`).
     - "合成 .webm 短视频" feeds untainted `dataUrl` frames into existing `renderCardsToVideoReel()` (`HTMLCanvasElement` + `canvas.captureStream` + `MediaRecorder`), avoiding `file://` canvas taint, renders `<video controls playsInline muted preload="metadata" src={reel.blobUrl} />` (`media-src 'self' blob:`), and revokes all Object URLs on regenerate/unmount.

### Non-Negotiable Invariants

| Gate / Contract | Enforcement Rule |
|---|---|
| `createMediaDeskTools(host)` | **100% UNTOUCHED** — must remain exact 12 read-only tools for `tests/mediadesk-tools.test.ts`. |
| IPC Channel Count | **0 new IPC channels, 0 new error codes** — `IPC_CHANNELS.length === 190`, `IPC_ERROR_CODES.length === 81` unchanged (`apps/desktop/src/shared/ipc-channels.ts` and `tests/ipc-contract.test.ts` stay untouched). |
| LOC Ratchet | Production `.ts/.tsx/.mjs`: `<= 400` lines (`packages/core/src/agent/*.ts`: `<= 399` lines so `content.split("\n").length <= 400`). Test files: `<= 500` lines. |
| Electron Boundary | Zero `electron` imports (`from "electron"`, `import("electron")`, `require("electron")`) anywhere in `packages/core/**`. |
| Craft Floor | Zero raw hex (`#...`), zero `rgb/rgba/hsl/hsla`, zero banned orange, zero JSX `style={}` in `apps/desktop/src/renderer-react/**`; zero nested `.liquid-surface` / `.bento-card` / `.studio-section`. |
| TypeScript / Oxlint / Knip | `erasableSyntaxOnly: true` (no `enum`, no parameter properties, no runtime `namespace`), explicit `.ts`/`.tsx` relative imports (`NodeNext`), zero empty `catch {}` blocks, every exported value consumed (knip), fake API keys in tests `< 20` chars after `sk-` (e.g. `sk-test-demo`). |
| `StudioTheme` | Exact codebase union: `"apple" | "paper" | "ink"` (default `"apple"`). Never invent `"editorial"`. |

---

## 2. Strictly Disjoint File Ownership & Parallel Execution Plan

### Phase 3 — Worker A (Self-Media Creator Context & Platform Rules)
Worker A **ONLY** creates/edits these 5 files (zero overlap with Worker B or Phase 4):

| File Path | Action | LOC Budget |
|---|---|---|
| `packages/core/src/agent/creator-profile.ts` | Create | `<= 220` |
| `packages/core/src/agent/platform-rules.ts` | Create | `<= 220` |
| `packages/core/src/agent/harness-prompt.ts` | Edit | `<= 280` |
| `packages/core/src/agent/playbooks.ts` | Edit | `<= 280` |
| `packages/core/src/cli/commands-profile.ts` | Create | `<= 120` |

### Phase 3 — Worker B (Multimodal Generation Engine & Inline Chat Gallery)
Worker B **ONLY** creates these 4 files (zero overlap with Worker A or Phase 4):

| File Path | Action | LOC Budget |
|---|---|---|
| `packages/core/src/media/ai-image-client.ts` | Create | `<= 220` |
| `packages/core/src/agent/multimodal-tools.ts` | Create | `<= 280` |
| `apps/desktop/src/main/agent-multimodal-host.ts` | Create | `<= 220` |
| `apps/desktop/src/renderer-react/components/workshop/ChatMediaGallery.tsx` | Create | `<= 180` |

### Phase 4 — Integration Engineer
Phase 4 runs **after** Workers A and B finish and wires both tracks into CLI, IPC types, Main, Renderer, CSS, unit tests, and live eval:

| File Path | Action | LOC Budget / Headroom Note |
|---|---|---|
| `packages/core/src/cli/types.ts` | Edit | `<= 100` (optional `profileKey?: string` on `CliHost`) |
| `packages/core/src/cli/dispatcher.ts` | Edit | `<= 150` (add `case "profile":` + help line) |
| `apps/desktop/src/shared/ipc-agent-types.ts` | Edit | `<= 115` (re-export attachment types, add `attachments?` & `targetPlatform?`) |
| `apps/desktop/src/main/agent-bootstrap.ts` | Edit | `<= 240` (pass `multimodalHost` -> compose `createMediaDeskMultimodalTools`) |
| `apps/desktop/src/main/handlers-agent.ts` | Edit | `<= 365` (currently 323 LOC; call `extractAgentAttachments` + pass `creatorProfile` & `userMessage` / `targetPlatform`) |
| `apps/desktop/src/main/agent-workspace-summary.ts` | Edit | `<= 185` (add creatorProfile digest, analytics overview, mediaLibrary summary, multimodal hints) |
| `apps/desktop/src/renderer-react/domain/chat.ts` | Edit | `<= 155` (add `attachments?: AgentAttachment[]` to `ChatMessage`) |
| `apps/desktop/src/renderer-react/stores/workshop-agent-slice.ts` | Edit | `<= 280` (preserve `response.attachments`, reload profile on mutation, pass optional `targetPlatform`) |
| `apps/desktop/src/renderer-react/components/workshop/ChatPanel.tsx` | Edit | `<= 399` (**currently 392 LOC!** Add `<= 6` lines to render `<ChatMediaGallery>` + friendly tool label map via helper) |
| `apps/desktop/src/renderer-react/components/accounts/CreatorProfileCard.tsx` | Create | `<= 240` (structured Creator Profile editor backed by `cli:exec profile get|set|reset`) |
| `apps/desktop/src/renderer-react/panes/AccountsPane.tsx` | Edit | `<= 220` (render `<CreatorProfileCard />` above `STYLE.md` editor in `section === "style"`) |
| `apps/desktop/src/renderer-react/styles/chat-markdown.css` | Edit | CSS (no LOC cap; **ZERO** raw hex/rgb/hsl colors; tokens only) |
| `tests/creator-context.test.ts` | Create | `<= 450` (hard cap 500) |
| `tests/multimodal-tools.test.ts` | Create | `<= 450` (hard cap 500) |
| `scripts/eval-deepseek-live.mjs` | Edit | `<= 360` (add CreatorProfile + multimodal tool scenarios) |

> **Self-Containment Guarantee for Parallel Phase 3**:
> - Worker A files only import from each other and existing files (`draft-first.ts`, `argv.ts`, `types.ts`, `storage-driver.ts`).
> - Worker B files define `AgentAttachment` & friends inside `packages/core/src/agent/multimodal-tools.ts`, so `agent-multimodal-host.ts` and `ChatMediaGallery.tsx` import directly from `multimodal-tools.ts` with zero dependency on Phase 4's edit to `ipc-agent-types.ts`.

---

## 3. Worker A Specification — Self-Media Creator Context & Platform Rules

### 3.1 `packages/core/src/agent/platform-rules.ts` (`<= 220` LOC)

Pure deterministic module (zero I/O, zero Electron, zero LLM) defining Chinese self-media platform editorial specifications and universal Anti-AI-Slop rules.

#### Exact Types & Exports

```ts
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export type EditorialPlatformId = DraftTargetPlatform | "zhihu";

export const EDITORIAL_PLATFORMS = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "zhihu",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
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

export const ANTI_AI_SLOP_BANNED_PHRASES: readonly string[]; // e.g. 赋能, 抓手, 闭环, 底层逻辑, 组合拳, 降维打击, 综上所述, 总而言之, 值得注意的是, 不可否认
export const ANTI_AI_SLOP_RULES: readonly string[];          // 5 concise executable Chinese writing rules

export const PLATFORM_EDITORIAL_RULES: Readonly<Record<EditorialPlatformId, PlatformEditorialRule>>;

export function isEditorialPlatform(value: unknown): value is EditorialPlatformId;

export function resolvePlatformIds(input: string | readonly string[] | undefined): EditorialPlatformId[];

export interface PlatformRuleSelectionInput {
  explicitPlatform?: string | null;
  promptText?: string;
  draftScheduledPlatforms?: readonly string[];
  primaryPlatforms?: readonly EditorialPlatformId[];
  maxPlatforms?: number; // default 2, clamped 1..3
}

export function selectPlatformRulesForTurn(input: PlatformRuleSelectionInput): PlatformEditorialRule[];

export function renderPlatformRulesPrompt(
  rules: readonly PlatformEditorialRule[],
  maxChars?: number, // default 1100
): string;
```

#### Platform Coverage (Exact Rules Required)
1. **`wechat-mp` (公众号)**: Title `<=64` (ideal 16–28, benefit/counter-consensus/pain hook), Body `1,500–3,500` chars (or 小绿书 300–600 chars + multi-image cards), Visual `2.35:1 首图 + 1:1 方形封面`, Metrics `分享率 / 完读率 / 划线率`, Redlines: 严禁正文与评论区留个人微信号/二维码/非公众号外链、严禁纯 AI 糊弄文、按《人工智能生成合成内容标识办法》标注 AIGC、禁用广告法极限词（最/第一/唯一/顶级/天花板）.
2. **`xiaohongshu` (小红书)**: Title `<=20` (痛点/数字/场景强点击), Body `<=1,000` (ideal 300–700, 单行 `<=18` 字留白 + 克制 emoji), Visual `3:4 竖版封面与信息图卡 (1080×1440)`, Metrics `点击率 CTR / 藏赞比 / 评论互动`, Redlines: 严禁留联系方式及谐音变体（`v❤/薇信/zui` 会被 OCR 实时识别）、严禁未报备蒲公英商单软广、严禁极限词与医疗/收益承诺.
3. **`douyin` (抖音)**: Title `<=55`, Body/Script `<=1,000`, Visual `9:16 竖屏图文短视频`, Metrics `3 秒留存 / 完播率 / 评论率`, Hook `黄金前 3 秒（15–30 字）视听冲突或反常识结论`, Rhythm `口语短句，每 5–8 秒一个信息/情绪转折`, Redlines: 字幕/口播/画面手势实时 ASR+OCR 审核、严禁口播“加微信”（须用企业号官方组件）、医疗金融无资质禁承诺疗效与收益.
4. **`wechat-channels` (视频号)**: Title `<=30`, Body `<=1,000`, Visual `9:16 或 3:4 真诚叙事卡片/短视频`, Metrics `好友推荐转发 / 完播率 / 私域承接`, Tone `克制、真诚、适合 28–55 岁熟人社交转发`, Redlines: 严禁站外平台导流与诱导分享、合规转化走微信小店/企微/公众号关联.
5. **`zhihu` (知乎)**: Title/Question anchored, Body `1,200–4,000`, Visual `信息图/对比表格/实测截图`, Metrics `赞同 / 收藏 / 搜索与 AI(GEO) 引用密度`, Hook `黄金前三行直接亮结论或反共识判断`, Rhythm `金字塔结构 + H2/H3 + 一手实测数据`, Redlines: 严禁 SEO 堆砌与空洞 AI 总结.
6. **`sspai` (少数派)**: Title `<=40` (克制精准零标题党), Body `2,000–5,000`, Visual `真实软件截图/对比表/工作流图`, Metrics `精选/首页推荐率 / 收藏率`, Rhythm `真实痛点 → 可复现工作流 → 客观优缺点`, Redlines: 符合《少数派审阅规则》与首发偏好，严禁纯 AI 编造评测.
7. **`x` (X / Twitter)**: Single post `<=280` weighted chars (CJK=2), Thread structure: Tweet 1 Hook（强观点/数据/反常识）→ 每条 1 个核心论点/配图/代码块 → 末条或回复放链接与 CTA; Metrics `转推 Retweet / 深度回复 Reply`, Redlines: 避免首条裸外链限流与互动诱导垃圾帖.
8. **`woshipm` (人人都是产品经理)** & **`uisdc` (优设)**: Concise fallback rules (product case-study structure & design-breakdown visual evidence).

#### Resolution Priority in `selectPlatformRulesForTurn`
1. Explicit `explicitPlatform` (if valid via `resolvePlatformIds`).
2. Platforms mentioned in `promptText` (alias scan, case-insensitive, matching Chinese/English names e.g. `小红书`, `xhs`, `公众号`, `抖音`, `视频号`, `知乎`, `少数派`, `推特`, `twitter`, `x`).
3. `draftScheduledPlatforms`.
4. `primaryPlatforms` from `CreatorProfile`.
5. Deduplicate preserving priority order, slice to `maxPlatforms` (default `2`, clamped `1..3`).

---

### 3.2 `packages/core/src/agent/creator-profile.ts` (`<= 220` LOC)

Single source of truth for structured Creator Profile schema, storage key, normalization, patching, and compact prompt serialization.

#### Exact Types & Exports

```ts
import type { StorageDriver } from "../storage/storage-driver.ts";
import type { EditorialPlatformId } from "./platform-rules.ts";

export const CREATOR_PROFILE_KEY = "studio/CREATOR_PROFILE.json";
export const CREATOR_PROFILE_SCHEMA_VERSION = 1;

export type AudienceSophistication = "beginner" | "practitioner" | "executive" | "mixed";
export type VoicePerspective = "first-person-singular" | "first-person-plural" | "editorial-third";
export type SentenceRhythm = "punchy-short" | "mixed-asymmetrical" | "analytical-measured";
export type ComplianceProfile = "general" | "finance" | "medical" | "education" | "ecommerce";
export type PillarGoal = "reach" | "trust" | "conversion";

export interface CreatorIdentity {
  creatorName: string;
  brandName: string;
  role: string;
  niche: string;
  positioning: string;
  credibilityProofs: string[];    // max 5 items, <= 80 chars each
  signatureViewpoints: string[];  // max 5 items, <= 100 chars each
}

export interface CreatorAudience {
  primaryPersona: string;
  sophistication: AudienceSophistication;
  corePainPoints: string[];       // max 6
  desiredOutcomes: string[];      // max 6
  readerContext: string;          // <= 120 chars
}

export interface ContentPillar {
  id: string;
  name: string;
  weightPct: number;              // 0..100
  coreAngle: string;
  typicalFormats: string[];       // max 4
  goal: PillarGoal;
}

export interface GoldenVoiceSample {
  title: string;
  platform?: EditorialPlatformId;
  excerpt: string;                // <= 240 chars
}

export interface CreatorVoice {
  comparativeAnchors: string[];   // max 4, e.g. "像少数派老编辑和朋友喝咖啡聊天"
  perspective: VoicePerspective;
  sentenceRhythm: SentenceRhythm;
  colloquialLevel: 1 | 2 | 3 | 4 | 5;
  preferredLexicon: string[];     // max 12
  goldenSamples: GoldenVoiceSample[]; // max 3
}

export interface TabooGuardrails {
  bannedWords: string[];          // max 30
  bannedStructures: string[];     // max 10
  offLimitTopics: string[];       // max 10
  complianceProfile: ComplianceProfile;
  privateDomainPolicy: string;    // <= 140 chars
  requireAigcDisclosure: boolean;
}

export interface PlatformMatrixNote {
  roleInMatrix: string;
  frequency: string;
  defaultCta: string;
  extraNotes?: string;
}

export interface PlatformStrategy {
  primaryPlatforms: EditorialPlatformId[];
  perPlatform: Partial<Record<EditorialPlatformId, PlatformMatrixNote>>;
}

export interface CreatorProfile {
  schemaVersion: 1;
  updatedAt: string;
  identity: CreatorIdentity;
  audience: CreatorAudience;
  contentPillars: ContentPillar[]; // max 6
  voice: CreatorVoice;
  tabooGuardrails: TabooGuardrails;
  platformStrategy: PlatformStrategy;
}

export interface CreatorProfilePatch {
  identity?: Partial<CreatorIdentity>;
  audience?: Partial<CreatorAudience>;
  contentPillars?: ContentPillar[];
  voice?: Partial<CreatorVoice>;
  tabooGuardrails?: Partial<TabooGuardrails>;
  platformStrategy?: Partial<PlatformStrategy>;
}

export interface CreatorProfileDigest {
  configured: boolean;
  creatorName: string;
  niche: string;
  primaryPlatforms: EditorialPlatformId[];
  pillarNames: string[];
  bannedWordsCount: number;
}

export function createEmptyCreatorProfile(now?: Date): CreatorProfile;
export function normalizeCreatorProfile(raw: unknown, now?: Date): CreatorProfile;
export function isCreatorProfileConfigured(profile: CreatorProfile): boolean;
export function mergeCreatorProfilePatch(
  base: CreatorProfile,
  patch: CreatorProfilePatch,
  now?: Date,
): CreatorProfile;
export function summarizeCreatorProfile(profile: CreatorProfile): CreatorProfileDigest;
export function renderCreatorProfileSection(
  profile: CreatorProfile,
  maxChars?: number, // default 1200
): string | null;
export async function readCreatorProfile(
  storage: Pick<StorageDriver, "readJson">,
  key?: string, // default CREATOR_PROFILE_KEY
): Promise<CreatorProfile | null>;
export async function writeCreatorProfile(
  storage: Pick<StorageDriver, "writeJson">,
  profile: CreatorProfile,
  key?: string, // default CREATOR_PROFILE_KEY
): Promise<CreatorProfile>;
```

#### Normalization & Prompt Rendering Rules
- `isCreatorProfileConfigured(profile)` returns `true` iff at least one of `identity.creatorName`, `identity.brandName`, `identity.niche`, `identity.positioning`, `audience.primaryPersona`, `contentPillars.length > 0`, `platformStrategy.primaryPlatforms.length > 0`, `voice.comparativeAnchors.length > 0`, or `tabooGuardrails.bannedWords.length > 0` is non-empty.
- `renderCreatorProfileSection(profile, maxChars = 1200)` returns `null` when `!isCreatorProfileConfigured(profile)`. Otherwise emits compact Chinese Markdown bullet lines covering Identity, Audience & Pain Points, Content Pillars (`名称(权重%)`), Voice Anchors + up to 2 Golden Samples (clipped), Taboo Redlines (`bannedWords`, `complianceProfile`, `requireAigcDisclosure`), and Primary Platform Matrix, clipped cleanly to `maxChars`.

---

### 3.3 `packages/core/src/agent/harness-prompt.ts` (`<= 280` LOC)

Extend existing exports **backwards-compatibly** (do NOT break any existing fields or tests importing `HarnessDraftContext`, `HarnessWorkspaceSummary`, `HarnessPromptContext`, `buildHarnessSystemPrompt`).

#### Extended Interfaces

```ts
import type { CreatorProfile, CreatorProfileDigest } from "./creator-profile.ts";
import type { EditorialPlatformId } from "./platform-rules.ts";

export interface HarnessAnalyticsSummary {
  totalRecords: number;
  topPosts: Array<{
    title: string;
    platform: string;
    engagementRatePct: number;
    views: number;
    likes: number;
    saves: number;
    comments: number;
  }>;
  bestBuckets: Array<{
    platform: string;
    slotLabel: string; // e.g. "周三 20:00"
    medianEngagementRatePct: number;
    sampleCount: number;
  }>;
}

export interface HarnessMediaSummary {
  totalCount: number;
  topFolders: Array<{ name: string; count: number }>;
  topTags: string[];
  recentAssets: Array<{
    fileName: string;
    dimensions: string; // e.g. "1080x1440"
    ref: string;        // "asset://<sha256>"
    hasAlt: boolean;
  }>;
}

export interface HarnessMultimodalHints {
  localCardsReady: boolean;
  localCoverReady: boolean;
  aiImageReady: boolean;
  aiImageProviderLabel?: string;
  storyboardReady: boolean;
  activeLlmSupportsVision?: boolean;
}

export interface HarnessWorkspaceSummary {
  goals?: { todayWords: number; dailyTarget: number; streak: number };
  recentDrafts?: Array<{ id: string; title: string; words: number; status?: string }>;
  recentIdeas?: Array<{ id: string; title: string; tags: string[] }>;
  upcomingSchedule?: Array<{
    id: string;
    draftId: string;
    platform: string;
    plannedAt: string | null;
    status: string;
  }>;
  activeLlm?: { name: string; model: string } | null;
  // NEW optional fields:
  creatorProfile?: CreatorProfileDigest;
  analytics?: HarnessAnalyticsSummary;
  mediaLibrary?: HarnessMediaSummary;
  multimodalHints?: HarnessMultimodalHints;
}

export interface HarnessPromptContext {
  now?: Date;
  activeTab?: string;
  selectedDraft?: HarnessDraftContext | null;
  styleMarkdown?: string;
  cliAvailable?: boolean;
  workspaceSummary?: HarnessWorkspaceSummary;
  // NEW optional fields:
  creatorProfile?: CreatorProfile | null;
  targetPlatform?: EditorialPlatformId | string | null;
  userMessage?: string;
  multimodalAvailable?: boolean;
}
```

#### 8-Layer DeepSeek-Harness Prompt Assembly (`buildHarnessSystemPrompt`)
Assemble sections in exact priority order (total prompt budget ~2,800–4,000 CJK chars):
1. **Role & Mindset**: 资深中文自媒体内容主理人兼工作台操作助手（Pi Harness）.
2. **Output Quality, Anti-Filler & Anti-AI-Slop Discipline**: Retain existing rules 1–4 + inject concise `ANTI_AI_SLOP_RULES` (ban `赋能/抓手/闭环/底层逻辑/综上所述/值得注意的是/不可否认`, symmetrical parallelisms, fake-contrast templates; require asymmetrical cadence & first-hand concrete details).
3. **Structured Creator Profile & Taboo Guardrails** (omitted if unconfigured): `renderCreatorProfileSection(context.creatorProfile, 1200)`.
4. **Scoped Platform Editorial & Compliance Rules** (when resolved platforms > 0): `selectPlatformRulesForTurn({ explicitPlatform: context.targetPlatform, promptText: context.userMessage, draftScheduledPlatforms, primaryPlatforms: context.creatorProfile?.platformStrategy.primaryPlatforms, maxPlatforms: 2 })` → `renderPlatformRulesPrompt(rules, 1100)`.
5. **Multimodal & CLI Capabilities**:
   - When `context.multimodalAvailable === true`, add a crisp `## 内置多模态视觉与短视频生成工具` section documenting `generate_card_images`, `generate_cover_images`, `generate_ai_image`, `compose_video_storyboard` and explicitly instructing the model: *"当用户要求做配图、小红书/公众号卡片、封面图、分镜或短视频素材时，必须直接调用上述多模态工具生成真实图片与分镜，严禁只输出 ASCII 占位图或口头描述。未配置远端生图模型时工具会自动降级为本地高质量排版卡片，绝不报错。"*
   - When `context.cliAvailable !== false`, keep existing `mediadesk_cli` cheat sheet AND add `- 创作者档案：\`profile get\` / \`profile set --niche "..." --platforms wechat-mp,xiaohongshu --banned-words 赋能,闭环\` / \`profile reset\``.
6. **Current Page & Selected Draft Context**: Retain `now`, `activeTab`, `selectedDraft` (excerpt clipped to 500 chars).
7. **Live Workspace Snapshot (`renderWorkspaceSummary`)**: Retain goals, recentDrafts, recentIdeas, upcomingSchedule, activeLlm + render compact bullets for:
   - `analytics` (if `totalRecords > 0`: top 3 posts with real draft title + engagementRate%, top 2 best time buckets; if `totalRecords === 0`: 1-line note *"尚无历史发布数据记录，严禁编造阅读量或互动率"*).
   - `mediaLibrary` (total count, top folders/tags, up to 3 recent assets with `asset://<id>` refs).
   - `multimodalHints` (1-line summary of available local card/cover/storyboard rendering + AI image readiness + whether active LLM supports vision).
8. **`STYLE.md` Voice Appendix + Closing Sandwich Self-Check**:
   - Clip `styleMarkdown` to `800` chars when `CreatorProfile` is configured, else `1400` chars.
   - Closing self-check includes: 简体中文零寒暄、零 AI 腔陈词滥调、遵守对应平台合规红线、真实工具核验。

---

### 3.4 `packages/core/src/agent/playbooks.ts` (`<= 280` LOC)

Keep all 11 existing playbook IDs intact (`pick-viral`, `workspace-status`, `today-plan`, `polish-opening`, `more-colloquial`, `title-ideas`, `compliance-check`, `plan-week`, `best-times`, `optimize-style`, `check-llm`) and add **2 new Workshop playbooks**:
- `repurpose-multiplatform` (`tab: "workshop"`, `label: "多平台改写"`): 一稿拆解为公众号/小红书/抖音口播/知乎/X 对应结构、标题与配图建议，严格套用 `PLATFORM_EDITORIAL_RULES` 与 `CreatorProfile`.
- `make-visual-cards` (`tab: "workshop"`, `label: "生成配图卡片"`): 调用 `generate_card_images` 或 `generate_cover_images` 为当前草稿直接生成 3:4 信息图卡或公众号双尺寸封面，并汇报视觉要点。

Upgrade instructions on existing playbooks:
- `pick-viral`: explicitly anchor to `CreatorProfile` pillars/audience + `analytics` top-post feedback + zero AI-slop angles.
- `title-ideas`: align with platform title caps (`小红书 <=20`, `公众号 16-28`, `知乎/少数派零标题党`) + `score_headline`.
- `compliance-check`: check `run_style_check`, `run_guardrail`, `CreatorProfile.tabooGuardrails`, Chinese AI-slop phrases, homophone/OCR risks, and AIGC labeling.
- `plan-week`: combine `CreatorProfile` platform matrix + `analytics` best buckets + `schedule next-slot`.
- `optimize-style`: inspect `profile get`, `style get`, and `list_drafts`; output both a structured `mediadesk profile set --json '...'` suggestion and a `STYLE.md` markdown block.

---

### 3.5 `packages/core/src/cli/commands-profile.ts` (`<= 120` LOC)

Implements `runProfileCommand(sub, args, host)` matching `commands-workspace.ts` conventions.

#### Exact Export Signature

```ts
import type { CliHost, CliResult, ParsedCliArgs } from "./types.ts";

export async function runProfileCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult>;
```

#### Supported Subcommands
- `profile get [--section identity|audience|pillars|voice|taboo|platforms]`:
  - Reads `CREATOR_PROFILE_KEY` (using `(host as { profileKey?: string }).profileKey ?? CREATOR_PROFILE_KEY`) via `readCreatorProfile(host.storage, key)`.
  - Returns normalized `CreatorProfile` (empty template if missing) plus `configured: isCreatorProfileConfigured(profile)` and `digest: summarizeCreatorProfile(profile)`. If `--section` is given, returns `{ section, configured, value }`.
- `profile set [--json '<partial-or-full-json>'] [--name ...] [--brand ...] [--role ...] [--niche ...] [--positioning ...] [--audience ...] [--pain-points a,b] [--platforms wechat-mp,xiaohongshu] [--banned-words 赋能,闭环] [--tone "..."] [--compliance general|finance|medical|education|ecommerce] [--aigc-disclosure true|false] [--add-pillar "名称:权重:切入点"] [--add-sample "标题|平台|节选"]`:
  - Loads existing profile (or `createEmptyCreatorProfile(now)`).
  - Applies `--json` patch first (validated via `JSON.parse`; returns `cliErr("profile set", "INVALID_ARGS", ...)` on malformed JSON), then overlays any ergonomic CLI flags.
  - Rejects if neither `--json` nor any recognized flag was supplied (`INVALID_ARGS`).
  - Merges via `mergeCreatorProfilePatch`, writes via `writeCreatorProfile`, returns `cliOk("profile set", { profile, configured, digest }, { message: "已更新创作者档案。", mutated: true })`.
- `profile reset`:
  - Writes `createEmptyCreatorProfile(now)` to `CREATOR_PROFILE_KEY`, returns `cliOk("profile reset", { profile, configured: false }, { message: "已重置创作者档案。", mutated: true })`.
- Unknown subcommand → `cliErr(\`profile ${sub}\`, "UNKNOWN_SUBCOMMAND", ...)`.

---

## 4. Worker B Specification — Multimodal Generation Engine & Inline Chat Gallery

### 4.1 `packages/core/src/media/ai-image-client.ts` (`<= 220` LOC)

Pure Node/TypeScript BYOK multimodal image generation client (zero Electron imports, injectable `fetchImpl` for deterministic unit tests).

#### Exact Types & Exports

```ts
export type ImageAspectRatio = "1:1" | "3:4" | "4:3" | "9:16" | "16:9";

export type ImageProviderProtocol =
  | "openai"
  | "siliconflow"
  | "gemini"
  | "openai-compatible"
  | "monid";

export interface ImageProviderCandidate {
  id: string;
  presetId: string;
  name: string;
  protocol: ImageProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  customHeaders?: Record<string, string>;
}

export interface AiImageRequest {
  prompt: string;
  aspectRatio?: ImageAspectRatio; // default "3:4"
  style?: string;
  modelOverride?: string;
  timeoutMs?: number;             // default 45_000
}

export interface AiImageSuccess {
  ok: true;
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  providerId: string;
  providerLabel: string;
  model: string;
}

export interface AiImageFailure {
  ok: false;
  reason: string;
  attempts: Array<{ providerLabel: string; error: string }>;
}

export type AiImageResult = AiImageSuccess | AiImageFailure;

export interface AiImageClientOptions {
  fetchImpl?: typeof fetch;
}

export function inferImageProtocol(presetId: string, baseUrl: string, apiFormat?: string): ImageProviderProtocol | null;
export function defaultImageModelForProtocol(protocol: ImageProviderProtocol, presetId?: string): string;
export function mapAspectToSize(aspect: ImageAspectRatio, protocol: ImageProviderProtocol): string;
export async function generateAiImageWithCascade(
  candidates: readonly ImageProviderCandidate[],
  request: AiImageRequest,
  options?: AiImageClientOptions,
): Promise<AiImageResult>;
```

#### Protocol Normalization Details (Must Follow Exactly)
1. **Protocol inference (`inferImageProtocol`)**:
   - `presetId === "deepseek"` or `baseUrl` containing `api.deepseek.com`: return `null` (text-only — skip!).
   - `presetId === "anthropic"` or `presetId === "packycode"` or `apiFormat === "anthropic-messages"`: return `null` (text-only — skip!).
   - `presetId === "siliconflow"` or `baseUrl` containing `siliconflow`: `"siliconflow"`, default model `"black-forest-labs/FLUX.1-schnell"`.
   - `presetId === "google"` or `apiFormat === "google-generative-ai"` or `baseUrl` containing `generativelanguage.googleapis.com`: `"gemini"`, default model `"gemini-2.5-flash-image"`.
   - `presetId === "openai"` or `baseUrl` containing `api.openai.com`: `"openai"`, default model `"gpt-image-1"`.
   - `presetId === "monid"`: `"monid"`, delegates to `generateViralCover` from `../viral-topics/cover-client.ts`.
   - `presetId` in `["302ai", "aihubmix", "newapi", "openrouter", "custom"]` (when `baseUrl` is non-empty): `"openai-compatible"`, default model `"gpt-image-1"`.
2. **OpenAI (`protocol === "openai"`)**:
   - `POST ${baseUrl.replace(/\/+$/, "")}/images/generations` (append `/v1/images/generations` if `baseUrl` has no `/v1`).
   - Body: `{ model, prompt, n: 1, size }` — **NEVER send `response_format`** when model starts with `gpt-image-` (`gpt-image-1` rejects `response_format` with `unknown_parameter`).
   - Sizes: `"1:1" -> "1024x1024"`, `"3:4" | "9:16" -> "1024x1536"`, `"4:3" | "16:9" -> "1536x1024"`.
   - Decode `data[0].b64_json` (or fallback URL download via recursive extractor).
3. **SiliconFlow (`protocol === "siliconflow"`)**:
   - `POST ${baseUrl}/images/generations`.
   - Body: `{ model, prompt, image_size, batch_size: 1 }`.
   - Sizes: `"1:1" -> "1024x1024"`, `"3:4" -> "768x1024"`, `"4:3" -> "1024x768"`, `"9:16" -> "576x1024"`, `"16:9" -> "1024x576"`.
   - Response `{ images: [{ url }] }`: **immediately download bytes server-side** using `fetchImpl(url)` because S3 URLs expire in ~1 hour.
4. **Google Gemini (`protocol === "gemini"`)**:
   - `POST ${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent` with header `x-goog-api-key: apiKey`.
   - Body: `{ contents: [{ parts: [{ text: fullPrompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio } } }`.
   - Read first `part.inlineData` (`{ mimeType, data }`) inside `candidates[0].content.parts`, decode base64 into `Uint8Array`.
5. **OpenAI-Compatible Relay (`protocol === "openai-compatible"`)**:
   - `POST ${baseUrl}/images/generations`, Bearer auth + `customHeaders`.
   - Omit `response_format` if model starts with `gpt-image-`; recursively locate `b64_json` / `data:image/*` / `url` across `data[]`, `images[]`, `output`, `result` (same robust traversal as `cover-client.ts`), immediately fetching URL bytes if URL-based.
6. **Image Validation**:
   - Run `parseImageMeta(bytes)` from `./image-meta.ts` to validate real PNG/JPEG/WebP header and extract exact `width`, `height`, and `mime`. Reject corrupt/empty payloads and advance to next cascade candidate.
7. **Non-Throwing Cascade**:
   - Try each candidate in order; abort each attempt via `AbortSignal.timeout(timeoutMs)` (or manual `AbortController` timer). Never throw on upstream failure — return `{ ok: false, reason, attempts }` so the caller seamlessly triggers local visual fallback.

---

### 4.2 `packages/core/src/agent/multimodal-tools.ts` (`<= 280` LOC)

Defines the canonical attachment types AND `createMediaDeskMultimodalTools(host)` (separate from `createMediaDeskTools`, zero Electron imports).

#### Canonical Attachment Types (Single Source of Truth)

```ts
import type { AgentTool } from "@mariozechner/pi-agent-core";
import type { StudioTheme } from "../studio/tokens.ts";
import type { ImageAspectRatio } from "../media/ai-image-client.ts";

export type AgentImageSource = "local-card" | "local-cover" | "ai-image" | "local-fallback";
export type AgentVideoAspectId = "9:16" | "3:4" | "16:9";

export interface AgentImageAttachment {
  id: string;
  kind: "image";
  title: string;
  subtitle?: string;
  previewPath: string;
  fileUrl: string;
  /** Hydrated ONLY on transient IPC response; NEVER persisted in session JSON or LLM content. */
  dataUrl?: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  aspectLabel?: string;
  source: AgentImageSource;
  providerLabel?: string;
  prompt?: string;
  fallbackReason?: string;
  suggestedFileName: string;
  suggestedFolder?: string;
  suggestedTags?: string[];
}

export interface AgentStoryboardSlide {
  index: number;
  heading: string;
  voiceover?: string;
  previewPath: string;
  fileUrl: string;
  /** Hydrated ONLY on transient IPC response; NEVER persisted in session JSON or LLM content. */
  dataUrl?: string;
  width: number;
  height: number;
}

export interface AgentStoryboardAttachment {
  id: string;
  kind: "storyboard";
  title: string;
  aspect: AgentVideoAspectId;
  secondsPerSlide: number;
  slides: AgentStoryboardSlide[];
  source: "local-storyboard" | "hybrid-ai";
  fallbackReason?: string;
}

export type AgentAttachment = AgentImageAttachment | AgentStoryboardAttachment;

export const AGENT_MULTIMODAL_TOOL_NAMES = [
  "generate_card_images",
  "generate_cover_images",
  "generate_ai_image",
  "compose_video_storyboard",
] as const;

export type AgentMultimodalToolName = (typeof AGENT_MULTIMODAL_TOOL_NAMES)[number];
```

#### Host Interface & Factory

```ts
export interface AgentMultimodalToolDetails {
  summary: string;
  attachments: AgentAttachment[];
  fallbackReason?: string;
}

export interface MediaDeskMultimodalHost {
  generateCardImages(input: {
    draftId?: string;
    markdown?: string;
    title?: string;
    subtitle?: string;
    theme: StudioTheme;
    maxPages: number;
  }): Promise<AgentMultimodalToolDetails>;

  generateCoverImages(input: {
    title: string;
    subtitle?: string;
    theme: StudioTheme;
    align: "left" | "center" | "right";
    focus: { x: number; y: number };
    scrimStrength: number;
    baseImageId?: string;
    useAiBackground: boolean;
    backgroundPrompt?: string;
  }): Promise<AgentMultimodalToolDetails>;

  generateAiImage(input: {
    prompt: string;
    aspectRatio: ImageAspectRatio;
    style?: string;
    model?: string;
    fallbackTitle?: string;
    fallbackSubtitle?: string;
    fallbackTheme: StudioTheme;
  }): Promise<AgentMultimodalToolDetails>;

  composeVideoStoryboard(input: {
    title: string;
    aspect: AgentVideoAspectId;
    theme: StudioTheme;
    secondsPerSlide: number;
    slides: Array<{
      heading: string;
      body: string;
      voiceover?: string;
      visualPrompt?: string;
      useAiVisual?: boolean;
    }>;
  }): Promise<AgentMultimodalToolDetails>;
}

export function createMediaDeskMultimodalTools(
  host: MediaDeskMultimodalHost,
): AgentTool<any, AgentMultimodalToolDetails>[];
```

#### TypeBox Schemas & LLM Context Protection (`defineMediaTool`)
Inside `multimodal-tools.ts`, implement an internal `defineMediaTool` helper that:
1. Executes `host.<method>(normalizedArgs)` returning `AgentMultimodalToolDetails`.
2. **Strips any `dataUrl`** defensively from `details.attachments` before returning `{ content, details }` (guaranteeing `agent/sessions/<sessionId>.json` NEVER stores base64).
3. Serializes ONLY a compact text JSON summary into `content[0].text` for the LLM:
   ```ts
   JSON.stringify({
     ok: true,
     summary: details.summary,
     count: details.attachments.length,
     items: details.attachments.map((att) =>
       att.kind === "image"
         ? { kind: "image", title: att.title, width: att.width, height: att.height, source: att.source }
         : { kind: "storyboard", title: att.title, aspect: att.aspect, slideCount: att.slides.length, source: att.source },
     ),
     ...(details.fallbackReason ? { fallbackReason: details.fallbackReason } : {}),
   })
   ```
4. **Exact Tool Parameter Bounds**:
   - `generate_card_images`: `draftId?`, `markdown?`, `title?`, `subtitle?`, `theme?: "apple" | "paper" | "ink"` (default `"apple"`), `maxPages?: number` (`1..12`, default `6`).
   - `generate_cover_images`: `title` (required, `1..120`), `subtitle?`, `theme?: "apple" | "paper" | "ink"` (default `"apple"`), `align?: "left" | "center" | "right"` (default `"left"`), `focus?: { x: 0..1, y: 0..1 }` (default `{ x: 0.5, y: 0.5 }`), `scrimStrength?: 0..0.85` (default `0.45`), `baseImageId?`, `useAiBackground?: boolean` (default `false`), `backgroundPrompt?`.
   - `generate_ai_image`: `prompt` (required, `1..2000`), `aspectRatio?: "1:1" | "3:4" | "4:3" | "9:16" | "16:9"` (default `"3:4"`), `style?`, `model?`, `fallbackTitle?`, `fallbackSubtitle?`, `fallbackTheme?: "apple" | "paper" | "ink"` (default `"apple"`).
   - `compose_video_storyboard`: `title` (required, `1..120`), `aspect?: "9:16" | "3:4" | "16:9"` (default `"9:16"`), `theme?: "apple" | "paper" | "ink"` (default `"apple"`), `secondsPerSlide?: number` (`1..6`, default `2.0`), `slides` (array of `2..12` items: `{ heading, body, voiceover?, visualPrompt?, useAiVisual? }`).

---

### 4.3 `apps/desktop/src/main/agent-multimodal-host.ts` (`<= 220` LOC)

Main-process implementation of `MediaDeskMultimodalHost`, preview file cache manager (`<dataDir>/agent-previews/`), BYOK image candidate resolver, and IPC attachment hydrator `extractAgentAttachments()`.

#### Exact Exports

```ts
import type { PiAgentProgressEvent } from "../../../../packages/core/src/agent/pi-agent-runtime.ts";
import type {
  AgentAttachment,
  MediaDeskMultimodalHost,
} from "../../../../packages/core/src/agent/multimodal-tools.ts";
import type { ImageProviderCandidate } from "../../../../packages/core/src/media/ai-image-client.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";

export const AGENT_PREVIEWS_DIRNAME = "agent-previews";
export const MAX_AGENT_PREVIEW_FILES = 100;
export const MAX_IPC_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IPC_ATTACHMENTS = 12;

export function resolveImageProviderCandidates(
  vault: DesktopIpcDependencies["vault"],
): { candidates: ImageProviderCandidate[]; activeProviderName: string | null };

export function createAgentMultimodalHost(
  deps: DesktopIpcDependencies,
  options?: { fetchImpl?: typeof fetch },
): MediaDeskMultimodalHost;

/**
 * Extracts AgentAttachment[] from multimodal tool_end events and hydrates
 * untainted `dataUrl` strictly for the transient IPC response (validating every
 * previewPath stays strictly inside `<dataDir>/agent-previews/`).
 */
export async function extractAgentAttachments(
  events: readonly PiAgentProgressEvent[],
  dataDir: string | undefined,
): Promise<AgentAttachment[]>;
```

#### Behavioral Specifications
1. **Preview Cache (`<dataDir>/agent-previews/`)**:
   - Directory resolves to `path.resolve(deps.dataDir ?? os.tmpdir(), AGENT_PREVIEWS_DIRNAME)`.
   - Writes bytes atomically (`<sha256>.<ext>`), returns `{ previewPath, fileUrl: pathToFileURL(previewPath).href }`.
   - After write, runs best-effort LRU cleanup keeping newest `MAX_AGENT_PREVIEW_FILES` (100) files by `mtimeMs` (no empty `catch {}` — log or ignore with comment).
2. **BYOK Cascade Order in `resolveImageProviderCandidates(vault)`**:
   - Reads `listLlmProviders(vault)` + `getProviderSecret(vault, provider.id)`.
   - Priority 1: Active provider if `inferImageProtocol(presetId, baseUrl, apiFormat)` is non-null and has non-empty secret.
   - Priority 2: All other saved image-capable providers in `llm:providers:index` order (so a DeepSeek chat user who also saved SiliconFlow/OpenAI/Gemini/302.ai gets real AI images automatically!).
   - Priority 3: `monid_api_key` from vault if non-empty (`protocol: "monid"`).
3. **Graceful Local Fallback**:
   - In `generateAiImage`: if `candidates.length === 0` or `generateAiImageWithCascade()` returns `{ ok: false }`, NEVER throw. Render a crisp local typographic visual card via `buildCardPages` + `renderCardHtmlPages` + `captureCardHtml` (or if `captureCardHtml` is unavailable in headless unit tests, generate a valid minimal PNG fallback buffer via deterministic helper so tests and headless CLI never crash).
   - Set `source: "local-fallback"` and clear Chinese `fallbackReason`: e.g. `"当前激活模型（${activeProviderName}）不支持生图，已改用本地排版引擎渲染；在「账号 → AI 与密钥」添加硅基流动 / OpenAI / Gemini / 302.AI 即可开启 AI 绘画。"`
4. **Local Card, Cover, and Storyboard Rendering**:
   - `generateCardImages`: resolves draft by `draftId` (via `deps.runtime.getDraft`) or uses `markdown`, loads theme tokens via `loadThemeTokens(deps.rendererDir ?? defaultRendererDir(), theme)`, calls `buildCardPages` + `renderCardHtmlPages` (clamped to `maxPages`), captures PNG via `deps.captureCardHtml`, saves to preview dir, returns `AgentImageAttachment[]` (`source: "local-card"`, `aspectLabel: "3:4 卡片"`).
   - `generateCoverImages`: if `useAiBackground` and candidates exist, generates AI base image (`16:9`); else if `baseImageId`, resolves from `deps.mediaLibrary` + `deps.readMediaAsset`; else uses deterministic gradient fallback. Calls `buildWechatCover` + `renderWechatCoverHtml` for both `"hero"` (`1080×460`, `2.35:1`) and `"square"` (`1080×1080`, `1:1`), captures PNGs, returns 2 `AgentImageAttachment`s (`source: "local-cover"`).
   - `composeVideoStoryboard`: renders each slide into a clean PNG frame (using `buildCardPages` cover/body layout or AI visual when `useAiVisual` succeeds) and returns 1 `AgentStoryboardAttachment` ready for 1-click `.webm` synthesis.
5. **Security in `extractAgentAttachments(events, dataDir)`**:
   - Strictly verifies `path.resolve(previewPath).startsWith(previewRoot + path.sep)` before reading bytes from disk to hydrate `dataUrl` (`data:${mime};base64,...`).
   - Skips hydrating `dataUrl` if file size `> MAX_IPC_IMAGE_BYTES` (2 MB), preserving `fileUrl` for display.
   - Caps total returned attachments to `MAX_IPC_ATTACHMENTS` (12).

---

### 4.4 `apps/desktop/src/renderer-react/components/workshop/ChatMediaGallery.tsx` (`<= 180` LOC)

Sidebar-friendly inline Generative UI gallery for Pi Agent multimodal attachments.

#### Exact Props & Exports

```tsx
import type {
  AgentAttachment,
  AgentImageAttachment,
  AgentStoryboardAttachment,
} from "../../../../../../packages/core/src/agent/multimodal-tools.ts";

export interface ChatMediaGalleryProps {
  attachments: readonly AgentAttachment[];
  onOpenAiConfig?: () => void;
}

export function ChatMediaGallery(props: ChatMediaGalleryProps): JSX.Element | null;
```

#### Exact UI Behavior, DOM IDs & Craft Floor Compliance
1. **Layout**:
   - Responsive grid container `.chat-media-gallery` (1-col by default in narrow sidebar `<430px`, 2-col via `@container` or `.chat-panel[data-wide="true"]` / media width — **zero inline `style={}`**!).
   - Never wraps inside `.bento-card` or `.liquid-surface` (zero nested card violations).
2. **Image Attachments (`kind === "image"`)**:
   - Renders `.chat-media-card` with `<img className="chat-media-thumb" src={item.dataUrl ?? item.fileUrl} alt={item.title} loading="lazy" />`.
   - Clicking image opens a lightweight `.chat-media-lightbox` dialog (`role="dialog"`, `aria-modal="true"`, Esc key or backdrop click closes).
   - Shows compact header/meta (`item.title`, `${item.width}×${item.height}`, source badge e.g. `本地卡片` / `AI 绘画` / `本地降级`).
   - Per-item action buttons:
     - `存到素材库` (class `chat-media-btn`): strips base64 from `item.dataUrl`, invokes `call<{ asset: { id: string } }>("media:import", { fileName: item.suggestedFileName, base64, folder: item.suggestedFolder ?? "Pi助手生成", tags: item.suggestedTags ?? ["Pi助手"], alt: item.title })`. Once saved, flips to disabled `已入库 ✓`.
     - `下载 PNG` (class `chat-media-btn`): converts base64 from `item.dataUrl` to `Blob` in pure JS (`atob` → `Uint8Array` → `new Blob([bytes], { type: item.mime })`), creates `URL.createObjectURL(blob)`, triggers `<a download={item.suggestedFileName}>`, revokes Object URL immediately. (**Zero `fetch()`**!)
   - Batch action bar when `imageItems.length >= 2`:
     - `全部存到素材库` button + `合成 .webm 短视频` button (triggers renderer `renderCardsToVideoReel` directly on the batch's `dataUrl`s!).
3. **Storyboard Attachment (`kind === "storyboard"`)**:
   - Renders `.chat-storyboard-card` showing title, slide count strip (horizontal thumbnails with slide index & heading), aspect `<select>` (`9:16` / `3:4` / `16:9`), and `合成 .webm 短视频` button (`data-testid="btn-synthesize-storyboard"`).
   - Clicking synthesizes via `renderCardsToVideoReel(slideDataUrls, aspect, setProgress)` from `../../domain/video-reel.ts` with inline progress percentage.
   - Displays `<video className="chat-media-video" controls playsInline muted preload="metadata" src={reel.blobUrl} />` + `<a className="chat-media-btn" href={reel.blobUrl} download="mediadesk-storyboard.webm">下载 .webm</a>`.
   - Strictly revokes previous `reel.blobUrl` on regeneration and on component unmount (`useEffect` cleanup).
4. **Fallback Banner**:
   - Whenever any attachment has `fallbackReason`, render `.chat-media-fallback-banner` displaying `fallbackReason` and a 1-click button `去配置生图模型` calling `onOpenAiConfig?.()`.
5. **Craft Floor Guarantee**:
   - Zero raw hex/rgb/rgba/hsl/hsla colors, zero `style={}` JSX attributes, Lucide icons (`Image`, `Download`, `FolderPlus`, `Film`, `Check`, `X`, `Sparkles`).

---

## 5. Phase 4 Integration Specification

Phase 4 connects Worker A and Worker B cleanly without breaking any of the 8 `verify.sh` gates.

### 5.1 CLI Registration (`packages/core/src/cli/types.ts`, `dispatcher.ts`)
- `packages/core/src/cli/types.ts`: add optional `profileKey?: string;` to `CliHost`.
- `packages/core/src/cli/dispatcher.ts`:
  - Import `runProfileCommand` from `./commands-profile.ts`.
  - Add `"  mediadesk profile get | set | reset                     读取/更新创作者档案"` to `MEDIADESK_CLI_HELP`.
  - Add `case "profile": return await runProfileCommand(sub, parsed, host);` in `runMediaDeskCli()`.

### 5.2 Shared IPC Types (`apps/desktop/src/shared/ipc-agent-types.ts`)
- Re-export attachment types from `../../../../packages/core/src/agent/multimodal-tools.ts`:
  `AgentAttachment`, `AgentImageAttachment`, `AgentStoryboardAttachment`, `AgentImageSource`, `AgentStoryboardSlide`, `AgentVideoAspectId`.
- Extend `AgentPromptContext`: add `targetPlatform?: string | null;`.
- Extend `AgentPromptResponse`: add `attachments?: AgentAttachment[];`.
- **Zero changes to `ipc-channels.ts` or `ipc-contract.test.ts`.**

### 5.3 Main Process Wiring (`agent-bootstrap.ts`, `handlers-agent.ts`, `agent-workspace-summary.ts`)
1. **`apps/desktop/src/main/agent-bootstrap.ts`**:
   - Add optional `multimodalHost?: MediaDeskMultimodalHost | null;` to `AgentBootstrapDeps`.
   - In `AgentRuntimeCache.get()`, keep `baseTools = this.#deps.tools ?? createMediaDeskTools(createToolHost(this.#deps))` intact!
   - When `!this.#deps.tools`:
     - Append `createMediaDeskCliTool(this.#deps.cliHost)` if `this.#deps.cliHost`.
     - Append `...createMediaDeskMultimodalTools(this.#deps.multimodalHost)` if `this.#deps.multimodalHost`.
   - Pass `multimodalAvailable: Boolean(this.#deps.multimodalHost)` into initial `buildHarnessSystemPrompt(...)`.
2. **`apps/desktop/src/main/handlers-agent.ts`** (keep `<= 365` LOC):
   - Instantiate `const multimodalHost = deps.runtime && deps.storage ? createAgentMultimodalHost(deps) : null;` inside `createAgentHandlers(deps)` and pass to `AgentRuntimeCache`.
   - Update `resolveTurnSystemPrompt(deps, payload, message, cliAvailable, multimodalAvailable)`:
     - In parallel with draft & summary, read `creatorProfile` via `readCreatorProfile(deps.storage)` (fail-soft).
     - Extract optional `targetPlatform` from `payload.context?.targetPlatform`.
     - Pass `creatorProfile`, `targetPlatform`, `userMessage: message`, `multimodalAvailable` into `buildHarnessSystemPrompt(...)`.
   - After `runtime.prompt(...)` completes, call `const attachments = await extractAgentAttachments(events, deps.dataDir);` and set `if (attachments.length > 0) response.attachments = attachments;`.
3. **`apps/desktop/src/main/agent-workspace-summary.ts`** (keep `<= 185` LOC):
   - Add parallel fail-soft lookups inside `Promise.allSettled`:
     - `readCreatorProfile(deps.storage)` → `summary.creatorProfile = summarizeCreatorProfile(profile)`
     - `deps.analyticsStore?.overview()` → join `TOP_POST` takeaways against `draftList` by `draftId` for real titles (top 3), plus top 2 `BEST_BUCKET` takeaways formatted as `"周一..周日 HH:00"` → `summary.analytics`
     - `deps.mediaLibrary?.listAssets()` → `totalCount`, top 4 `topFolders`, top 6 `topTags`, latest 3 `recentAssets` (`fileName`, `${width}x${height}`, `ref`, `hasAlt`) → `summary.mediaLibrary`
     - `resolveImageProviderCandidates(deps.vault)` + `Boolean(deps.captureCardHtml)` → `summary.multimodalHints` (`localCardsReady`, `localCoverReady`, `aiImageReady`, `aiImageProviderLabel`, `storyboardReady`).

### 5.4 Renderer Wiring (`chat.ts`, `workshop-agent-slice.ts`, `ChatPanel.tsx`, `CreatorProfileCard.tsx`, `AccountsPane.tsx`, `chat-markdown.css`)
1. **`apps/desktop/src/renderer-react/domain/chat.ts`**:
   - Add `attachments?: AgentAttachment[];` to `ChatMessage`.
2. **`apps/desktop/src/renderer-react/stores/workshop-agent-slice.ts`**:
   - On `agent:prompt` success, attach `...(response.attachments && response.attachments.length > 0 ? { attachments: response.attachments } : {})` onto `ChatMessage`.
3. **`apps/desktop/src/renderer-react/components/workshop/ChatPanel.tsx`** (**strict LOC guard: currently 392/400 LOC!**):
   - Import `ChatMediaGallery` (1 line).
   - Inside `messages.map(...)`, right below `<ChatMessageBody ... />` and above `message.action` / `message.trace`, add compact 5-line JSX:
     ```tsx
     {message.attachments && message.attachments.length > 0 ? (
       <ChatMediaGallery
         attachments={message.attachments}
         onOpenAiConfig={() => useShellStore.getState().openAccountsSection("ai")}
       />
     ) : null}
     ```
   - Keep total line count `<= 399` LOC (compress any multi-line prop if needed; preserve ALL E2E selectors: `#chat-input`, `#btn-chat-send`, `#chat-log`, `#chat-diff`, `#btn-apply-diff`, `#btn-discard-diff`).
4. **`apps/desktop/src/renderer-react/components/accounts/CreatorProfileCard.tsx`** (new, `<= 240` LOC):
   - Renders `<section className="pane-section bento-card accounts-config-card" id="creator-profile-card">` (sibling of `#style-editor`, NOT nested inside it!).
   - Loads initial state on mount via `call<CliResult<...>>("cli:exec", { command: "profile get" })`.
   - Compact form fields & DOM IDs:
     - `#profile-creator-name` (创作者/品牌名), `#profile-niche` (垂直赛道), `#profile-positioning` (一句话定位)
     - `#profile-audience` (目标读者画像), `#profile-pain-points` (核心痛点，逗号分隔)
     - `#profile-platforms` (主攻平台多选 chips: 公众号 / 小红书 / 抖音 / 视频号 / 知乎 / 少数派 / X)
     - `#profile-voice-anchor` (声音锚点), `#profile-banned-words` (禁用词/红线，带「一键填入反 AI 腔词库」按钮 `#btn-profile-seed-antislop`)
     - `#btn-profile-save` (calls `cli:exec` `profile set --json '...'`), `#btn-profile-infer` (「用 Pi 助手反推档案」 triggers `useWorkshopStore.getState().runPlaybook("optimize-style")`), `#profile-status` status feedback.
   - Zero raw hex/rgb/hsl, zero inline `style={}`.
5. **`apps/desktop/src/renderer-react/panes/AccountsPane.tsx`**:
   - In `section === "style"`, wrap `<CreatorProfileCard />` and existing `#style-editor` inside `<div className="accounts-style-stack">` (sibling cards, zero nested `.bento-card`).
6. **`apps/desktop/src/renderer-react/styles/chat-markdown.css`**:
   - Append styles for `.chat-media-gallery`, `.chat-media-card`, `.chat-media-thumb`, `.chat-media-actions`, `.chat-media-btn`, `.chat-media-lightbox`, `.chat-storyboard-card`, `.chat-storyboard-strip`, `.chat-media-video`, `.chat-media-fallback-banner`, and `.accounts-style-stack` / `.profile-form-grid` / `.profile-chip`.
   - **Strictly consume existing `design-tokens.css` variables ONLY** (`--glass-card-bg`, `--glass-card-border`, `--glass-muted-section`, `--glass-muted-hover`, `--glass-input-bg`, `--border-soft`, `--border-strong`, `--text-primary`, `--text-secondary`, `--text-muted`, `--brand-blue`, `--brand-blue-soft`, `--brand-blue-strong`, `--status-green`, `--status-green-soft`, `--radius-control`, `--radius-pill`, `--shadow-card`). Zero raw hex/rgb/rgba/hsl/hsla!

---

## 6. Verification & Testing Plan

### 6.1 `tests/creator-context.test.ts` (`<= 450` LOC)
- `CreatorProfile` schema roundtrip: `createEmptyCreatorProfile`, `normalizeCreatorProfile`, `mergeCreatorProfilePatch`, `readCreatorProfile`, `writeCreatorProfile`, `isCreatorProfileConfigured`, `renderCreatorProfileSection` char budget.
- `PLATFORM_EDITORIAL_RULES`: `resolvePlatformIds` Chinese/English aliases (`小红书/xhs`, `公众号/wechat-mp`, `知乎/zhihu`, `抖音/douyin`, `视频号`, `少数派`, `x/twitter`), `selectPlatformRulesForTurn` priority ordering & max cap, `renderPlatformRulesPrompt` char budget, `ANTI_AI_SLOP_BANNED_PHRASES` presence.
- `buildHarnessSystemPrompt`: verifies 8-layer ordering, `CreatorProfile` injection, scoped platform rules injection, `STYLE.md` tighter 800-char cap when profile is active, analytics/media/multimodal workspace summary rendering, and zero regression on legacy callers with minimal context.
- `runMediaDeskCli("profile ...")`: tests `profile get`, `profile set --niche ... --platforms ... --banned-words ...`, `profile set --json '...'`, invalid JSON rejection, `profile reset`, and `Draft-First` enforcement.
- `CREATOR_PLAYBOOKS`: verifies all 13 playbooks (`11` legacy + `repurpose-multiplatform` + `make-visual-cards`) resolve cleanly via `getPlaybooksForTab` and `findPlaybookById`.

### 6.2 `tests/multimodal-tools.test.ts` (`<= 450` LOC)
- **Invariant guard**: explicitly asserts `createMediaDeskTools(host).length === 12` (untouched!).
- `ai-image-client.ts`: mocked `fetchImpl` tests for:
  - OpenAI `gpt-image-1` (asserts `response_format` is NOT sent; decodes `b64_json` PNG header).
  - SiliconFlow (asserts `image_size` + `batch_size: 1` sent; fetches expiring `images[0].url` bytes).
  - Google Gemini (asserts `x-goog-api-key` + `responseModalities: ["TEXT", "IMAGE"]`; decodes `inlineData.data`).
  - Cascade failover: candidate 1 returns HTTP 500 → candidate 2 succeeds.
  - DeepSeek-only returns `inferImageProtocol === null` and empty cascade returns `{ ok: false }` without throwing.
- `createMediaDeskMultimodalTools(host)`:
  - Registers exact 4 tools (`AGENT_MULTIMODAL_TOOL_NAMES`).
  - Verifies `content[0].text` and returned `details` contain **ZERO `data:image/` or base64 strings** (no session/context bloat!).
- `agent-multimodal-host.ts`:
  - Verifies `generateCardImages`, `generateCoverImages`, `generateAiImage` (DeepSeek-only local fallback with `source === "local-fallback"` and Chinese `fallbackReason`), and `composeVideoStoryboard` write real PNGs under `<tempDir>/agent-previews/` and honor LRU eviction.
  - Verifies `extractAgentAttachments()` hydrates `dataUrl` for allowlisted paths inside `<tempDir>/agent-previews/` and **rejects path traversal** outside the preview directory.
  - All fake API keys in tests stay `< 20` chars after `sk-` (e.g. `sk-test-openai`).

### 6.3 `scripts/eval-deepseek-live.mjs` & Full 8-Gate `scripts/verify.sh`
- Add 2 live DeepSeek golden scenarios in `scripts/eval-deepseek-live.mjs` (when `DEEPSEEK_API_KEY` is configured):
  1. `creator-profile-xiaohongshu`: sets a `CreatorProfile` via `mediadesk_cli profile set`, asks for a Xiaohongshu note, verifies title `<= 20` chars, zero AI-slop banned words, and profile alignment.
  2. `multimodal-fallback`: asks Pi Agent to generate a cover/card image under DeepSeek-only config, verifies tool call (`generate_card_images` / `generate_cover_images` / `generate_ai_image`) executes cleanly with real PNG preview files and graceful local fallback (zero unhandled error).
- Final sign-off requires `bash scripts/verify.sh` passing **all 8 gates** (LOC ratchet, lint + erasable + Craft Floor + oxlint, knip + error-codes, `tsc --noEmit`, unit tests, desktop build, Playwright Electron E2E smoke with zero console/page/IPC errors, and secret/NUL scanner).
