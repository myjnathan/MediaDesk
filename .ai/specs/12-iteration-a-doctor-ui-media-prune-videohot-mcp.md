# Phase 12 (Iteration A): GUI Environment Health Card, Non-Destructive `media prune` & VideoHot Read-Only MCP Preset

> Source: `videohot_and_solo_sop_research_report.md` Section 5.2 (Iteration A)
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh`)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190` and `createMediaDeskTools(host).length === 12` (zero new IPC channels — reuse `cli:exec`!).
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO raw hex/rgb/rgba/hsl/hsla colors in `apps/desktop/src/renderer-react/`; ZERO JSX `style={{}}` attributes; ZERO nested `.bento-card` or `.liquid-surface`.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).

---

## 2. A1 — Non-Destructive Media Prune CLI (`mediadesk media stats | prune`)

### 2.1 `packages/core/src/cli/types.ts` & `apps/desktop/src/main/cli-host.ts`
- Add optional `dataDir?: string;` to `CliHost` in `packages/core/src/cli/types.ts`.
- Pass `...(deps.dataDir ? { dataDir: deps.dataDir } : {}),` in `createDesktopCliHost(deps)` inside `apps/desktop/src/main/cli-host.ts`.

### 2.2 `packages/core/src/cli/commands-media.ts` (NEW, `<= 150` LOC)
Non-destructive preview/media cache hygiene (keeps drafts, transcripts, STYLE.md, CreatorProfile, and SQLite FTS5 indexes 100% untouched!):
```ts
export const MEDIA_PREVIEW_DIRNAME = "agent-previews";
export const DEFAULT_PRUNE_KEEP = 20;
export const DEFAULT_PRUNE_DAYS = 7;

export interface MediaCacheStats {
  previewDir: string;
  previewCount: number;
  previewBytes: number;
  preservedTextAssets: true;
}

export interface MediaPruneResult {
  previewDir: string;
  dryRun: boolean;
  keep: number;
  days: number;
  prunedCount: number;
  freedBytes: number;
  remainingCount: number;
  remainingBytes: number;
  prunedFiles: string[];
  preservedTextAssets: true;
}

export async function runMediaCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult>;
```
Exact behavior:
- Resolves `previewDir = path.resolve(host.dataDir ?? "", MEDIA_PREVIEW_DIRNAME)` (returns `cliErr("media ...", "MEDIA_DIR_UNAVAILABLE", "未配置本地数据目录。")` if `!host.dataDir`).
- Only operates on regular files directly inside `previewDir` (never follows symlinks, never touches parent/sibling files or SQLite DB!).
- `media stats`: lists regular files in `previewDir` (returns `{ previewCount: 0, previewBytes: 0, ... }` if directory does not exist), returns `cliOk("media stats", stats, ...)`.
- `media prune [--days <N>] [--keep <N>] [--dry-run]`:
  - Parses `--keep` (integer >= 0, default `DEFAULT_PRUNE_KEEP = 20`) and `--days` (number >= 0, default `DEFAULT_PRUNE_DAYS = 7`). Rejects invalid negative/NaN numbers with `INVALID_ARGS`.
  - Sorts files in `previewDir` newest-first by `mtimeMs`.
  - Marks a file eligible for pruning if `index >= keep` OR `(nowMs - stat.mtimeMs) > days * 86_400_000`.
  - When `--dry-run` is NOT set: unlinks eligible files safely (`fs.promises.unlink`).
  - Returns `cliOk("media prune", result, { mutated: !dryRun && prunedCount > 0, message: ... })` with `preservedTextAssets: true`.
- Unknown subcommand → `cliErr(\`media ${sub}\`, "UNKNOWN_SUBCOMMAND", ...)`.

### 2.3 Wire `media` into `packages/core/src/cli/dispatcher.ts` & `packages/core/src/agent/mediadesk-cli-tool.ts`
- In `dispatcher.ts`:
  - Import `runMediaCommand` from `./commands-media.ts`.
  - Add `"  mediadesk media stats | prune [--days 7] [--keep 20]    非破坏性清理临时预览图（保留文本索引）"` to `MEDIADESK_CLI_HELP`.
  - Add `case "media": return await runMediaCommand(sub, parsed, host);`.
- In `mediadesk-cli-tool.ts`:
  - Treat `"stats"` as `"read"` and `"prune"` as `"write"` in `classifyCliCommand`.

---

## 3. A2 — Visual 6-Point Environment Health & Storage Hygiene Card (`DoctorHealthCard.tsx`)

### 3.1 `apps/desktop/src/renderer-react/components/accounts/DoctorHealthCard.tsx` (NEW, `<= 195` LOC)
Visual counterpart to `mediadesk doctor` + 1-click `media prune`, rendered as a clean sibling `.bento-card` inside `AccountsPane.tsx` (`section === "platforms"`):
- Exact DOM IDs & classes:
  - Container: `<section className="pane-section bento-card accounts-config-card doctor-health-card" id="doctor-health-card">`
  - Summary badge: `#doctor-ready-badge` showing `${report.readyCount} / ${report.totalCount} 项就绪` (attribute `data-overall={report.overall}`)
  - Action buttons:
    - `#btn-doctor-refresh`（「重新体检」, calls `cli:exec` `"doctor"` + `"media stats"`)
    - `#btn-media-prune`（「清理预览图」, calls `cli:exec` `"media prune --keep 20 --days 0"` and refreshes stats + shows freed size in `#doctor-prune-status`)
  - 6-item compact 2-column/3-column grid `.doctor-checks-grid`:
    - Each `.doctor-check-item` has `data-check-id={item.id}`, `data-status={item.status}`, label, status indicator dot/icon (`CheckCircle2` / `AlertTriangle` / `XCircle`), detail text, and when `item.status !== "ok"` a compact 1-click jump button (`去配置`) navigating directly to the matching section via `useShellStore.getState().setAccountsSection(...)`:
      - `"ai-provider" | "image-provider"` → `"ai"`
      - `"creator-profile" | "style-guide"` → `"style"`
      - `"mcp-pull-only"` → `"mcp"`
  - Media cache line `#doctor-media-stats`: shows current preview image count & size (e.g. `临时预览缓存：0 张（0 KB）· 清理不影响草稿与全文索引`).
- Strictly ZERO raw hex/rgb/hsl colors, ZERO inline `style={{}}`, ZERO nested `.bento-card`!

### 3.2 `apps/desktop/src/renderer-react/panes/AccountsPane.tsx` & `styles/chat-media.css`
- In `AccountsPane.tsx` (`section === "platforms"`): render `<DoctorHealthCard />` cleanly above `<PlatformGrid />` (keeping `<StatusLine id="status-line" />`, `<PlatformGrid />`, `<SessionGrid />` intact). Keep `section === "ai"` completely untouched so the 8 AI presets stay above the fold!
- Add token-only CSS rules for `.doctor-health-card`, `.doctor-checks-grid`, `.doctor-check-item`, `.doctor-check-badge`, `.doctor-footer-bar` inside `apps/desktop/src/renderer-react/styles/chat-media.css` (using ONLY `design-tokens.css` variables!).

---

## 4. A3 — VideoHot Read-Only MCP Preset

### 4.1 `packages/core/src/mcp-client/server-presets.ts`
Append the 5th preset to `MCP_SERVER_PRESETS`:
```ts
  {
    id: "videohot",
    label: "VideoHot（本地对标雷达 · 只读）",
    transport: "stdio",
    fields: [
      {
        key: "binaryPath",
        label: "VideoHot 可执行文件路径",
        kind: "path",
        required: true,
        placeholder: "C:\\Program Files\\VideoHot\\VideoHot.exe",
      },
    ],
  },
```

### 4.2 `apps/desktop/src/renderer-react/domain/mcp.ts`
In `buildPresetConfig(preset, values)`:
```ts
  } else if (preset.id === "videohot") {
    config.command = (values.binaryPath ?? "").trim() || "VideoHot.exe";
    config.args = ["--mcp"];
  }
```
- Note: MediaDesk's existing `McpClientManager` + `mcp-dynamic-tools.ts` automatically enforces double-layer Pull-Only filtering on all tools exposed by `VideoHot.exe --mcp`!

### 4.3 Update `tests/mcp-manager.test.ts`
- Update line 165 preset ID list assertion to include `"videohot"`:
  `["notion-remote", "notion-stdio", "google-docs", "filesystem", "videohot"]`.

---

## 5. Verification Tests (`tests/iteration-a-doctor-media-videohot.test.ts`, `<= 320` LOC)
Create `tests/iteration-a-doctor-media-videohot.test.ts` testing:
1. `mediadesk media stats` & `mediadesk media prune`:
   - Seeds 5 preview PNG files with staggered mtimes in `<tempDir>/agent-previews/` AND a draft + SQLite index in `<tempDir>`.
   - `media stats` reports exact count = 5 and total bytes.
   - `media prune --keep 2 --days 30 --dry-run` reports `prunedCount: 3, dryRun: true` and leaves all 5 files intact.
   - `media prune --keep 2 --days 30` removes oldest 3 files, keeps newest 2, returns `preservedTextAssets: true`, and confirms the draft and SQLite storage remain 100% intact!
   - `classifyCliCommand("media stats").level === "read"` and `classifyCliCommand("media prune --keep 10").level === "write"`.
2. `videohot` MCP preset:
   - Present in `listServerPresets()` with `transport: "stdio"`, `kind: "path"` field `binaryPath`.
   - `buildPresetConfig(videohotPreset, { binaryPath: "D:\\Tools\\VideoHot.exe" })` builds `{ id: "videohot", transport: "stdio", command: "D:\\Tools\\VideoHot.exe", args: ["--mcp"] }`.
   - Empty `binaryPath` falls back cleanly to `command: "VideoHot.exe", args: ["--mcp"]`.
