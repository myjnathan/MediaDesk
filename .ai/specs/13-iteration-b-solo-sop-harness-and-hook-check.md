# Phase 13 (Iteration B): Phase-Gated Solo SOP Harness, 4 Solo SOP Playbooks & First-110-Char Hook Check

> Source: `videohot_and_solo_sop_research_report.md` Section 5.2 (Iteration B)
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh` + live DeepSeek Golden Eval)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190` and `createMediaDeskTools(host).length === 12` (zero new IPC channels!).
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO raw hex/rgb/rgba/hsl/hsla colors in `apps/desktop/src/renderer-react/`; ZERO JSX `style={{}}`; ZERO nested `.bento-card`; ZERO empty `catch {}`; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).

---

## 2. B1 — `CreatorProfile` Phase-Gated Solo SOP (`zero-to-one` vs `one-to-n`)

### 2.1 `packages/core/src/agent/creator-profile.ts` (keep `<= 320` LOC)
Extend schema cleanly (100% backward-compatible with existing v1 profiles!):
```ts
export type CreatorStage = "zero-to-one" | "one-to-n";
```
- Add to `CreatorProfile`:
  - `creatorStage: CreatorStage;` (default `"zero-to-one"` in `createEmptyCreatorProfile` & `normalizeCreatorProfile`)
  - `monetizationMvp: string;` (default `""`, max 120 chars)
  - `opponentBenchmarks: string[];` (default `[]`, max 5 items, 60 chars each)
- Add matching optional fields to `CreatorProfilePatch`:
  - `creatorStage?: CreatorStage; monetizationMvp?: string; opponentBenchmarks?: string[];`
- In `mergeCreatorProfilePatch`: merge `creatorStage`, `monetizationMvp`, `opponentBenchmarks` when present.
- In `isCreatorProfileConfigured`: keep existing check PLUS return `true` if `monetizationMvp` or `opponentBenchmarks.length > 0`.
- In `renderCreatorProfileSection(profile, maxChars = 1200)`:
  - Include concise stage line:
    - If `profile.creatorStage === "zero-to-one"`: `"商业阶段：0→1 冷启动验证（保质量与付费闭环，抑制低质日更铺量）"`
    - If `profile.creatorStage === "one-to-n"`: `"商业阶段：1→100 超级个体放大（人 20% 决策 + AI 80% 复用提效）"`
  - Include `变现 MVP：${profile.monetizationMvp}` when non-empty, and `对标对手：${profile.opponentBenchmarks.join(" / ")}` when non-empty.

### 2.2 `packages/core/src/agent/harness-prompt.ts` (keep `<= 310` LOC)
- When `creatorProfile` is present and configured (or explicitly carries `creatorStage`):
  - Inject a compact **Solo SOP Stage Gate** rule right after the CreatorProfile layer:
    - `zero-to-one`: `"阶段门禁（0→1）：严守内容不可能三角与幂律涨粉规律；若用户要求高频盲目日更，优先提醒放弃低质铺量，聚焦单条 10x 高密度精品与 1v1 付费需求验证，不跳步过度自动化。"`
    - `one-to-n`: `"阶段门禁（1→100）：已跑通 0→1 闭环，聚焦人 20% 核心判断 + AI 80% 结构化复制（多平台改写、配图卡片、排期节奏），始终保留人工最终发布把关（Draft-First）。"`

### 2.3 `packages/core/src/cli/commands-profile.ts` (keep `<= 165` LOC)
- Support ergonomic CLI flags on `profile set`:
  - `--stage zero-to-one|one-to-n` (validate value; reject invalid stage with `INVALID_ARGS`)
  - `--mvp "<string>"`
  - `--opponents "a,b"` (split by `,，、;；`)
- Support `--section stage` on `profile get` returning `{ creatorStage, monetizationMvp, opponentBenchmarks }`.

### 2.4 `apps/desktop/src/renderer-react/components/accounts/CreatorProfileCard.tsx` (keep `<= 270` LOC)
- Extend `ProfileForm` & `ProfileRecord` with `creatorStage: "zero-to-one" | "one-to-n"` and `monetizationMvp: string`.
- Render two compact fields inside `.profile-form-grid`:
  - `<select id="profile-stage" className="text-input">` with options:
    - `"zero-to-one"` → `"0→1 冷启动验证（保精品、防盲目日更）"`
    - `"one-to-n"` → `"1→100 超级个体（AI Skill 规模放大）"`
  - `<ProfileField id="profile-mvp" label="变现 MVP" placeholder="例：1v1 咨询 ¥199 / 专栏资料包" ... />`
- Persist both via `--stage` and `--mvp` in `save()` (`cli:exec profile set ...`). Zero raw colors, zero inline `style={{}}`.

---

## 3. B2 — 4 High-Leverage Solo SOP Playbooks (`packages/core/src/agent/playbooks.ts`)

Keep ALL 13 existing playbooks 100% untouched and append these exact 4 playbooks (total = 17, keep `playbooks.ts <= 310` LOC):

1. `id: "opponent-scorecard"`, `tab: "today"`, `label: "对手3硬标准"`:
   - `displayPrompt`: `"对手 3 硬标准：按体格对等、变现信号、单点超越评估对标账号并生成 6 维拆解表。"`
   - `instruction`: Guides Pi to score 1–3 candidate benchmark accounts on **3 Hard Criteria** (1v1 solo parity, 3 public monetization signals: live/showcase, recurring brand tags, public-to-private funnel, and concrete single-point superiority), output a `<= 4`-col Markdown scorecard + **6-Dimension Pixel Breakdown Table** (平台载体 / 选题钩子 / 更新频率 / 变现 MVP / 定价梯队 / 私域链路). Explicitly notes: if external VideoHot MCP tools (`mcp_*_get_velocity_radar` / `mcp_*_list_accounts`) are connected, call them first for real data; otherwise work from user-provided accounts without fabricating metrics.
2. `id: "funnel-diagnosis"`, `tab: "today"`, `label: "漏斗生死诊断"`:
   - `displayPrompt`: `"漏斗生死诊断：用四层漏斗（10000→1000→100→10）与 3% 预售红线定位变现卡点。"`
   - `instruction`: Guides Pi to diagnose conversion across the 4-layer funnel (`曝光 → 互动 10% → 关注 1% → 私域 0.1%` + private-domain presale rate), enforce the **`<3%` presale iron law** (explicitly flag product-direction mismatch instead of blaming traffic/copy, recommend 1v1 consulting + 30–50 sample frequency attribution to rebuild MVP), and output a `<= 4`-col diagnostic table + concrete next action.
3. `id: "polish-7day-10x"`, `tab: "workshop"`, `label: "7天10x打磨"`:
   - `displayPrompt`: `"7 天 10x 打磨：把当前草稿按 7 天精品中长内容 SOP 升级钩子、删 20% 废话并规划视觉分镜。"`
   - `instruction`: Calls `run_style_check` (to inspect real opening ~110-char hook score & redundancy!) on the current draft, then outputs: (1) 前 ~110 字（≈5 秒）钩子诊断与 2 版强化开头，(2) 建议删减 20% 冗余铺垫句清单，(3) 静音可懂度 ≥ 70% 的视觉结构卡/分镜建议，(4) 7 天打磨验收表（`<= 4` 列）。
4. `id: "consult-poster"`, `tab: "workshop"`, `label: "5分钟咨询海报"`:
   - `displayPrompt`: `"5 分钟咨询海报：生成 1v1 付费诊断海报文案（标价+3痛点+流程）并直接出图。"`
   - `instruction`: Reads `CreatorProfile` (niche, audience, monetizationMvp), drafts crisp 3-element 1v1 consulting poster copy (① 明确标价：体验价/标准价，② 精准解决的 3 个具体痛点，③ 极简 60 分钟交付流程 + 文字总结清单), AND **directly calls `generate_card_images`** (theme `"apple"`, `maxPages: 1`) so the user immediately gets a real 1080×1440 consulting poster PNG right inside chat!

- Update `tests/creator-context.test.ts` line 420 to assert `CREATOR_PLAYBOOKS.length === 17` and check the 4 new playbook IDs.

---

## 4. B3 — First ~110 Chars (≈5s) Opening Hook & 20% Redundancy Check

### 4.1 `packages/core/src/studio/hook-check.ts` (NEW, `<= 140` LOC)
Deterministic, zero-LLM, zero-Electron opening hook evaluator inspired by VideoHot's ~110-char 5-second hook window + Solo SOP Day-3 20% fluff cut:
```ts
export const HOOK_WINDOW_CHARS = 110;

export type HookVerdict = "strong" | "moderate" | "weak";

export interface OpeningHookReport {
  preview: string;
  charCount: number;
  score: number;
  hasTensionSignal: boolean;
  hasGenericOpener: boolean;
  redundancyCount: number;
  suggestedCutPct: number;
  verdict: HookVerdict;
  suggestions: string[];
}

export function evaluateOpeningHook(markdown: string): OpeningHookReport;
```
Exact deterministic scoring rules:
1. Strip fenced code blocks, markdown image syntax, URLs, and leading H1/H2 heading lines (`^#{1,6}\s+.*$`) to isolate the actual opening spoken/body prose.
2. Slice the first `HOOK_WINDOW_CHARS` (110) non-whitespace characters into `preview` (with `charCount`). If `charCount === 0`, return `score: 0, verdict: "weak"`.
3. `hasTensionSignal`: matches concrete numbers/percentages/prices (`/\d+(?:\.\d+)?\s*(?:%|倍|万|千|元|块|天|小时|分钟|秒|条|个|字|年)/`), question (`/[?？]/`), or contrast/pain hook markers (`/(?:为什么|怎么|别再|千万别|真相|反常识|踩坑|不是[^，。]{1,12}而是|却|竟然|直接省|年费|免费|破圈|卡在)/`).
4. `hasGenericOpener`: matches weak/AI-slop openings (`/(?:众所周知|随着[^，。]{0,20}发展|在当今|大家好|今天我们来聊|毋庸置疑|近年来|总的来说|赋能|抓手|闭环)/`).
5. `redundancyCount`: counts matches of filler/fluff phrases inside `preview` (`/(?:其实|基本上|在一定程度上|不得不说|某种意义上|可以说|非常简单|大家知道|众所周知|的话|来进行)/g`).
6. `suggestedCutPct`: `Math.min(30, redundancyCount * 8 + (hasGenericOpener ? 10 : 0))`.
7. `score`: start at `60`:
   - `+25` if `hasTensionSignal`
   - `+10` if `charCount >= 40` (sufficient density to evaluate)
   - `-25` if `hasGenericOpener`
   - `-Math.min(25, redundancyCount * 8)`
   - Clamp to `0..100`.
8. `verdict`: `score >= 70 ? "strong" : score >= 45 ? "moderate" : "weak"`.
9. Populate actionable Chinese `suggestions` (missing tension hook, generic opener detected, fluff words to trim toward 20% cut).

### 4.2 Wire into `packages/core/src/studio/style-check.ts` (keep `<= 295` LOC)
- Import and re-export `HOOK_WINDOW_CHARS`, `evaluateOpeningHook`, `type OpeningHookReport`, `type HookVerdict` from `./hook-check.ts`.
- Add optional `hookSummary?: OpeningHookReport;` to `StyleCheckReport`.
- In `runStyleCheck(markdown)`: set `hookSummary: evaluateOpeningHook(markdown)` when `characters > 0`.
- Keep all existing `findings` & `stats` behavior 100% unchanged!

---

## 5. Verification Tests (`tests/iteration-b-solo-sop-and-hook.test.ts`, `<= 360` LOC)
Create `tests/iteration-b-solo-sop-and-hook.test.ts` testing:
1. `CreatorProfile` stage & MVP roundtrip:
   - Default `creatorStage === "zero-to-one"`, `profile set --stage one-to-n --mvp "1v1 咨询 ¥199" --opponents "账号A,账号B"` persists & roundtrips cleanly; invalid `--stage` returns `INVALID_ARGS`.
   - `buildHarnessSystemPrompt` injects `zero-to-one` anti-daily-grind guardrail when `creatorStage === "zero-to-one"`, and switches to `one-to-n` 20%/80% guardrail when `creatorStage === "one-to-n"`.
2. 4 new Solo SOP Playbooks:
   - `findPlaybookById` resolves `"opponent-scorecard"`, `"funnel-diagnosis"`, `"polish-7day-10x"`, `"consult-poster"`, and `getPlaybooksForTab("today")` / `getPlaybooksForTab("workshop")` include them.
3. `evaluateOpeningHook` & `runStyleCheck`:
   - Strong concrete hook (`"年费 2988 的数据会员别再买了？我用开源本地工具 2.45 秒转写完 12 秒口播，直接省下 90% 成本。"`) scores `>= 75`, `verdict === "strong"`, `hasTensionSignal === true`, `hasGenericOpener === false`.
   - Weak AI-slop opener (`"大家好，随着人工智能的快速发展，众所周知其实我们在一定程度上基本上可以说需要赋能内容闭环。"`) scores `< 45`, `verdict === "weak"`, `hasGenericOpener === true`, `redundancyCount >= 3`, `suggestedCutPct >= 20`.
   - `runStyleCheck(markdown).hookSummary` is populated on non-empty prose and respects `HOOK_WINDOW_CHARS === 110`.
