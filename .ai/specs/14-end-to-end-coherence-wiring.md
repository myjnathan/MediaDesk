# Phase 14: End-to-End Creator Workflow Coherence Wiring (All 9 Audit Disconnects)

> Source: PAI Product Evaluation (`LOCAL-AI-DEV-WORKFLOW.md` §4 & `product-evaluation.md`) end-to-end audit of MediaDesk `21cd9ab`.
> Goal: Weld all 9 siloed feature seams into ONE coherent creator loop without breaking any existing test or adding any IPC channel.

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190` and `createMediaDeskTools(host).length === 12` (zero new IPC channels!).
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO raw hex/rgb/rgba/hsl/hsla colors in `apps/desktop/src/renderer-react/`; ZERO JSX `style={{}}`; ZERO nested `.bento-card`; ZERO empty `catch {}`; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).
- Draft-First & Pull-Only strictly preserved (`autoPublish = false`).

---

## 2. Shared `activePlatform` Grounding (Disconnect #1)

### 2.1 `apps/desktop/src/renderer-react/app-state.ts`
Add minimal shared platform state to `ShellState`:
- `activePlatform: DraftTargetPlatform;` (default `"wechat-mp"`)
- `setActivePlatform(platform: DraftTargetPlatform): void;`
(Import `type DraftTargetPlatform` from `../shared/ipc-contract.ts`.)

### 2.2 Sync `activePlatform` across Workshop & Agent
- **`apps/desktop/src/renderer-react/components/workshop/UnifiedReviewDrawer.tsx`**:
  - Replace local `const [platform, setPlatform] = useState<DraftTargetPlatform>("wechat-mp")` with `useShellStore((s) => s.activePlatform)` / `setActivePlatform`.
- **`apps/desktop/src/renderer-react/components/workshop/StudioPanel.tsx`**:
  - Replace local `const [pushPlatform, setPushPlatform] = useState<DraftTargetPlatform>("wechat-mp")` with `useShellStore((s) => s.activePlatform)` / `setActivePlatform`.
- **`apps/desktop/src/renderer-react/stores/workshop-agent-slice.ts`**:
  - Inside `sendAgentChat(text)` (line 133 `context: { ... }`), pass `targetPlatform: shell.activePlatform`!
  - Now switching platform in Workshop Review or Studio automatically grounds Pi Agent's prompt with that exact platform's editorial rules & char limits!

---

## 3. Render `hookSummary` in Workshop Review UI (Disconnect #2)

### 3.1 `apps/desktop/src/renderer-react/stores/workshop-store.ts` (keep `<= 400` LOC!)
- Import `type OpeningHookReport` from `../../shared/ipc-studio-types.ts` (or `../../../../../packages/core/src/studio/hook-check.ts` if not re-exported — check `ipc-studio-types.ts`).
- Add `hookSummary: OpeningHookReport | null;` to `WorkshopState` (initial `null`, reset to `null` when clearing/changing draft).
- In `runStyleCheck()`: store `hookSummary: result.hookSummary ?? null`.

### 3.2 `apps/desktop/src/renderer-react/components/workshop/StyleCheckPanel.tsx` (`<= 115` LOC)
- Add optional prop `hookSummary?: OpeningHookReport | null;` to `StyleCheckPanelProps`.
- When `hookSummary` is non-null, render a compact `#style-hook-summary` card row at the top of `#style-check-panel`:
  - Class: `style-hook-summary` with `data-verdict={hookSummary.verdict}`
  - Display: `前 110 字钩子分：${hookSummary.score}/100` (`strong`→`强`, `moderate`→`中`, `weak`→`弱`), `张力信号：${hookSummary.hasTensionSignal ? "有" : "缺"}`, and when `hookSummary.suggestedCutPct > 0`: `建议删减约 ${hookSummary.suggestedCutPct}% 冗余`.
  - Render concise `hookSummary.suggestions` list when non-empty.
- Pass `hookSummary={useWorkshopStore((s) => s.hookSummary)}` from `UnifiedReviewDrawer.tsx` into `<StyleCheckPanel ... />`.
- Add token-only CSS rules for `.style-hook-summary` in `apps/desktop/src/renderer-react/styles/chat-media.css`.

---

## 4. Workshop -> Schedule 1-Click Handoff (Disconnect #3)

### 4.1 `apps/desktop/src/renderer-react/components/workshop/StudioPanel.tsx` (`<= 245` LOC)
- Read `selectedDraftId = useWorkshopStore((s) => s.selectedDraftId)`.
- Right beside `#btn-push-drafts`（「推入草稿箱」）, add a compact button:
  ```tsx
  <button
    id="btn-workshop-schedule"
    type="button"
    className="btn small"
    disabled={!selectedDraftId}
    onClick={() => void scheduleCurrentDraft()}
  >
    加入排期
  </button>
  ```
- `scheduleCurrentDraft()` invokes `useScheduleStore.getState().createSchedule({ draftId: selectedDraftId, platform: pushPlatform, plannedAt: null })` and sets a clear status line on `push-status` (or shows `已加入 ${platformLabel(pushPlatform)} 排期（不自动发布）` via `useWorkspaceStore.getState().setStatus(...)`), with a compact link/button or switch: if user clicks again or we provide `查看排期`, it navigates cleanly via `useShellStore.getState().setActiveTab("schedule")`.

---

## 5. Pi Generated Media -> Insert Into Current Draft (Disconnect #4)

### 5.1 `apps/desktop/src/renderer-react/components/workshop/ChatMediaGallery.tsx` (`<= 305` LOC)
- After `saveOne(item)` succeeds with `media:import`, call `void useMediaStore.getState().refresh()` so the Workshop Media Library drawer immediately shows the new image!
- Add a helper `insertIntoDraft(item: AgentImageAttachment)` that:
  1. Ensures the asset is saved into the media library (calling `media:import` if not yet imported, reading `res.asset`),
  2. Inserts the markdown image ref (`![${escapeAltText(asset.alt || item.title)}](${asset.ref})`) into the currently selected draft via `useWorkshopStore.getState()` (`updateEditor`), keeping `editorContent` intact and appending on a new line if no textarea caret is focused!
  3. Shows inline status `"已插入当前草稿"`.
- Render a compact button `插入草稿` (class `chat-media-btn`, `data-testid="btn-chat-media-insert"`, disabled when `!item.dataUrl || !selectedDraftId`) on each image card in `ChatMediaGallery.tsx`.
- Note: Do NOT break any existing buttons (`存到素材库`, `下载 PNG`, `合成 .webm 短视频`).

---

## 6. Idea Inbox Platform Picker Before Schedule (Disconnect #5)

### 6.1 `apps/desktop/src/renderer-react/components/today/IdeaInboxPanel.tsx` (`<= 165` LOC)
- Read `platform = useIdeasStore((s) => s.platform)` and `setPlatform = useIdeasStore((s) => s.setPlatform)`.
- Inside `.idea-quick-bar` or `.section-head` of `#idea-inbox`, add a compact `<select id="idea-platform-select" className="select" aria-label="排期目标平台">` listing all 8 `DraftTargetPlatform` values with Chinese labels (`platformLabel(id)`).
- Clicking `排期` on any idea row now schedules directly to the selected platform (instead of hardcoded `"wechat-mp"`!).

---

## 7. Schedule Item -> Jump Back to Workshop Draft (Disconnect #6)

### 7.1 `apps/desktop/src/renderer-react/panes/SchedulePane.tsx` (keep `<= 400` LOC!)
- In `ScheduleItemRow`, add an optional `onOpenDraft?: (draftId: string) => void;` callback.
- When `item.draftId` matches a draft in `drafts`, render a compact button `改稿` (`className="btn small ghost"`, `data-action="open-draft"`, `data-schedule-id={item.id}`) inside `.schedule-actions` (and make the title clickable when not compact) that calls:
  ```ts
  const draft = drafts.find((d) => d.id === id);
  if (draft) {
    useWorkshopStore.getState().chooseDraft(draft);
    useShellStore.getState().setActiveTab("workshop");
  }
  ```

---

## 8. Cold-Start Setup Banner on `TodayPane` (Disconnect #7)

### 8.1 `apps/desktop/src/renderer-react/components/today/TodayHealthBanner.tsx` (NEW, `<= 75` LOC)
A calm, single-row non-intrusive banner rendered at the top of `TodayPane.tsx` ONLY when `mediadesk doctor` reports `readyCount < totalCount`:
- Calls `call<CliExecResponse>("cli:exec", { command: "doctor" })` on mount (fail-soft: renders `null` on error or when `readyCount === totalCount`).
- Exact DOM ID: `#today-health-banner`.
- Shows: `环境就绪 ${readyCount}/${totalCount} 项，尚有 ${totalCount - readyCount} 项待配置` + compact 1-click button `#btn-today-open-doctor`（「去体检配置」）calling `useShellStore.getState().openAccountsSection("platforms")`.
- Token-only CSS in `chat-media.css` (zero raw hex/rgb/hsl, zero inline `style={{}}`, zero nested `.bento-card` — use `.today-health-banner` subtle flat strip).

### 8.2 `apps/desktop/src/renderer-react/panes/TodayPane.tsx` (`<= 90` LOC)
- Render `<TodayHealthBanner />` cleanly right above `.today-bento-top`.

---

## 9. `CreatorProfileCard` Opponent Benchmarks Field (Disconnect #8)

### 9.1 `apps/desktop/src/renderer-react/components/accounts/CreatorProfileCard.tsx` (keep `<= 270` LOC)
- Add `opponents: string` to `ProfileForm`, `opponentBenchmarks?: string[]` to `ProfileRecord`.
- Load `(record?.opponentBenchmarks ?? []).join(LIST_SEPARATOR)` into `form.opponents`.
- Render `<ProfileField id="profile-opponents" label="对标对手" placeholder="1v1 单人变现账号，逗号分隔" {...bind("opponents")} />` inside `.profile-form-grid`.
- Persist via `push("opponents", form.opponents)` in `save()`.

---

## 10. `CommandPalette` (`⌘K`) Complete CLI Domain Coverage (Disconnect #9)

### 10.1 `apps/desktop/src/renderer-react/components/CommandPalette.tsx` (keep `<= 400` LOC!)
- Add `"profile"`, `"doctor"`, `"media"` to `CLI_DOMAINS`.
- Add 3 high-signal entries to `CLI_PRESETS`:
  - `{ command: "doctor", label: "一键环境诊断" }`
  - `{ command: "profile get", label: "查看创作者档案" }`
  - `{ command: "media stats", label: "查看临时预览缓存" }`

---

## 11. Verification: Coherence E2E Smoke Script + Unit Checks
- Update `scripts/smoke-pi-agent-flow.mjs` (or create a compact focused `scripts/smoke-coherence-flow.mjs` `<= 180` LOC and call it from `package.json` `"smoke:coherence"` or `smoke-react-e2e.mjs` — keep every file `<= 400` LOC!) verifying ALL 9 wired seams on the real Electron app:
  1. Cold-start `#today-health-banner` visible on `今日`, clicking `#btn-today-open-doctor` lands on `#doctor-health-card`.
  2. `#profile-opponents` saves and reloads cleanly on `CreatorProfileCard`.
  3. `#idea-platform-select` changes from default `wechat-mp` to `xiaohongshu` and schedules an idea to `xiaohongshu`.
  4. `⌘K` Command Palette recognizes `doctor`, `profile get`, `media stats`.
  5. Workshop `#btn-workshop-schedule` queues the active draft directly to the selected `activePlatform` (`#push-platform` stays synced with `#guardrail-platform`).
  6. Clicking `改稿` on the newly created schedule row jumps back to Workshop with that draft selected.
  7. Running `#btn-unified-review` renders `#style-hook-summary` with score & tension info.
  8. `tests/coherence-wiring.test.ts` (`<= 200` LOC) verifies `activePlatform` sync and `sendAgentChat` forwarding `targetPlatform`.
