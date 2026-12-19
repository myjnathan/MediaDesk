# Phase 8: Report P0-B Cross-Path Push Semantics, Runtime Concurrency Queue & Packaged E2E Gate

> Source: `mediadesk_research_report.md` Section 4.2 P0.3, P0.4 & P1.3 (`MediaDeskRuntime` concurrency)
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh` + real `dist:dir` packaged smoke)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190` and `createMediaDeskTools(host).length === 12`.
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).
- Draft-First strictly enforced: never auto-publish to public feeds.

---

## 2. Align Single-Platform `studio:push-drafts` for X (`copy_required`)

### 2.1 `apps/desktop/src/shared/ipc-studio-types.ts`
Extend `StudioPushResponse` with optional `status`:
```ts
export interface StudioPushResponse {
  draftId: string;
  platform: DraftTargetPlatform;
  mode: "drafts";
  autoPublish: false;
  status?: "pushed" | "copy_required";
  remoteDraftId?: string;
  url?: string;
}
```

### 2.2 `apps/desktop/src/main/studio-handlers-push.ts` (`<= 280` LOC)
In `pushDrafts`:
- After `loadDraft`, `resolveVariant`, `applyOutboundUtm`, and `runGuardrail` (preserving guardrail protection for X too!):
- If `payload.platform === "x"`:
  ```ts
  return ok({
    draftId,
    platform: "x" as DraftTargetPlatform,
    mode: "drafts" as const,
    autoPublish: false as const,
    status: "copy_required" as const,
  });
  ```
- For all other platforms: proceed with `context.runtime.pushDraftToDrafts(...)` and return `status: "pushed"` on the response object.
- Keep `if (error instanceof DraftUnsupportedError) return fail("DRAFT_UNSUPPORTED");` in the `catch` block for any other platform whose transport throws `DraftUnsupportedError`.

### 2.3 `tests/ipc-batch-push.test.ts` (keep `<= 500` LOC)
- Update the test at line 482 (`studio:push-drafts maps DraftUnsupportedError to DRAFT_UNSUPPORTED without leaking reason`) to pass `platform: "woshipm"` (still verifying `DraftUnsupportedError -> DRAFT_UNSUPPORTED` without leaking reason!).
- Add a focused test in `tests/runtime-and-push-consistency.test.ts` verifying `studio:push-drafts` with `platform: "x"` returns `{ ok: true, data: { platform: "x", status: "copy_required", mode: "drafts", autoPublish: false } }` without ever calling the transport or throwing `DRAFT_UNSUPPORTED`.

---

## 3. Align Companion `/v1/drafts/:id/push` with Real Platform Push Transport

### 3.1 `packages/server/src/index.ts` (`<= 330` LOC)
- Extend `MediaDeskServerRuntime`:
  ```ts
  pushDraft(id: string, options?: { platform?: string }): Promise<RemoteDraft>;
  ```
- In `POST /v1/drafts/:id/push`:
  - Read optional JSON body (if `content-length` > 0 or body non-empty, parse via `readJsonBody`; empty body `{}` stays 100% valid!).
  - Extract optional `platform = isRecord(body) && typeof body.platform === "string" && body.platform.trim().length > 0 ? body.platform.trim() : undefined`.
  - Invoke `await runtime.pushDraft(draftId, platform ? { platform } : undefined)`.
  - Wrap errors cleanly:
    - `code === "draft_not_found"` → `404 { error: "draft_not_found" }`
    - `code === "push_not_configured"` → `501 { error: "push_not_configured" }`
    - `code === "unsupported_platform" | "copy_required"` → `400 { error: code }`
    - Any other error → `500 { error: "internal_error" }`.

### 3.2 `apps/desktop/src/main/companion-service.ts` (`<= 270` LOC)
- In `serverRuntime(runtime: MediaDeskRuntime)`:
  - Implement `pushDraft: async (id, options) =>`:
    - If `options?.platform` is provided:
      - Validate `isDraftTargetPlatform(options.platform)` (imported from `../../../../packages/core/src/studio/draft-first.ts`). If invalid, throw a coded error `{ code: "unsupported_platform" }`.
      - If `options.platform === "x"`: throw a coded error `{ code: "copy_required" }` (X does not support remote draft-box push; must copy manually!).
      - Delegate directly to `runtime.pushDraftToDrafts(id, options.platform)` (real desktop platform draft-box push!).
    - Else (no `platform` given):
      - Fetch `draft = await runtime.getDraft(id)`.
      - If `draft.platform && draft.platform !== "x" && runtime.hasDraftTransport`: delegate to `runtime.pushDraftToDrafts(id, draft.platform)` so Companion invokes the REAL desktop transport whenever a platform & transport are available!
      - Otherwise (local review-state acknowledgment with no platform transport configured): delegate to `runtime.pushDraft(id)`.

---

## 4. `MediaDeskRuntime` Serialized Per-Collection Write Queue

### 4.1 `packages/core/src/storage/keyed-mutex.ts` (NEW, `<= 45` LOC)
Pure Node/TS per-key async serialization queue:
```ts
export class KeyedMutex {
  readonly #tails = new Map<string, Promise<void>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    this.#tails.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.#tails.get(key) === tail) {
        this.#tails.delete(key);
      }
    }
  }
}
```

### 4.2 `packages/core/src/facade/media-desk-runtime.ts` (keep `<= 400` LOC!)
- Add `readonly #locks = new KeyedMutex();` and `get hasDraftTransport(): boolean { return this.#draftTransport !== undefined; }`.
- Serialize EVERY read-modify-write operation on collection keys (`BRIEFINGS_KEY`, `DRAFTS_KEY`, `SNAPSHOTS_KEY`, `SUBAGENTS_KEY`) via `this.#locks.run(key, async () => ...)`:
  - `#append(key, item)`
  - `#appendMany(key, items)`
  - `pushDraft(draftId)`
  - `saveDraft(draftId, patch)` (run `this.#writingGoals.recordDraftSave(...)` OUTSIDE the `DRAFTS_KEY` lock after write succeeds!)
  - `pushDraftToDrafts(draftId, platform, options)`:
    1. Read draft & resolve variant, then perform remote `pushToDrafts(...)` **outside** the lock (so slow platform I/O never stalls concurrent local saves).
    2. Acquire `this.#locks.run(DRAFTS_KEY, ...)` to re-read latest `drafts`, locate `draftId`, apply `status: "pushed"`, `pushMode: "drafts"`, `platform`, `updatedAt`, `pushedAt`, `remoteDraftId`, `url`, and write back atomically!
- Keep `media-desk-runtime.ts` strictly `<= 400` LOC (compress minor multiline throws if needed).

---

## 5. Packaged Product E2E Smoke Script (`REL-001`)

### 5.1 `scripts/smoke-packaged.mjs` (NEW, `<= 220` LOC)
Launches the REAL `electron-builder --dir` unpacked application bundle via Playwright `_electron.launch({ executablePath })` (validating `app.asar`, `node:sqlite`, Preload, Vault, IPC sender origin guard, SQLite persistence, and zero CSP/console errors):
1. Resolves executable path automatically (or via `MEDIADESK_PACKAGED_BIN` env override):
   - macOS: checks `release/mac-arm64/MediaDesk.app/Contents/MacOS/MediaDesk` first, then `release/mac/MediaDesk.app/Contents/MacOS/MediaDesk`.
   - Linux: `release/linux-unpacked/mediadesk`.
   - Windows: `release/win-unpacked/MediaDesk.exe`.
   - Fails fast with clear hint `Run "npm run dist:dir" first` if missing.
2. Creates isolated temp `MEDIADESK_DATA_DIR`, launches `_electron.launch({ executablePath, args: process.platform === "linux" ? ["--no-sandbox", "--disable-gpu"] : [], env: { ...process.env, MEDIADESK_E2E: "1", MEDIADESK_DATA_DIR: dataDir, MEDIADESK_COMPANION_PORT: "0", CREATORHUB_VAULT_PASSPHRASE: "packaged-smoke-passphrase" } })` (NO `MAIN` arg — boots directly from `app.asar`!).
3. Collects all `console` errors and `pageerror` events.
4. Waits for `#workspace-tabs .liquid-glass-tab` (verifies all 4 tabs: `今日,工坊,排期,账号`).
5. Verifies `window.creatorhub.invoke` works over packaged `file://` origin:
   - `cli:exec` `"profile set --name PackagedSmoke --niche AI效率 --platforms xiaohongshu"` → `ok: true`
   - `cli:exec` `"profile get"` → confirms `identity.name === "PackagedSmoke"`
   - `cli:exec` `"draft create --title 打包验收草稿 --body 测试正文"` → `ok: true`
   - `apikeys:issue` → confirms `plainKey` starts with `"md_live_"`
   - `billing:status` → confirms `ok: true`
6. Verifies `path.join(dataDir, "mediadesk.sqlite")` exists and has non-zero size.
7. Closes app cleanly, verifies zero console errors, zero page errors, zero IPC audit failures, and cleans up `dataDir`.

### 5.2 `package.json`
- Add `"smoke:packaged": "node scripts/smoke-packaged.mjs"` to `"scripts"`.

---

## 6. Unit Tests (`tests/runtime-and-push-consistency.test.ts`, `<= 380` LOC)
Create `tests/runtime-and-push-consistency.test.ts` testing:
1. `KeyedMutex` + `MediaDeskRuntime` concurrency stress test:
   - 20 concurrent `Promise.all(Array.from({ length: 20 }, ... runtime.createDraft(...)))` against a deliberately jittered async `StorageDriver` (with random 1–10ms read/write delays) produces **exact 20 distinct drafts** with zero lost writes!
   - Concurrent `saveDraft` + `createDraft` + `startSubagent` preserve 100% of records.
2. `studio:push-drafts` X alignment:
   - Returns `ok` with `{ platform: "x", status: "copy_required", mode: "drafts", autoPublish: false }` without throwing `DRAFT_UNSUPPORTED` or invoking the transport.
   - Still enforces guardrail on `x` (returns `GUARDRAIL_BLOCKED` on guardrail failure if triggered).
3. Companion `/v1/drafts/:id/push` alignment:
   - Passing `{ platform: "wechat-mp" }` invokes the REAL `draftTransport.pushToDraftBox` and returns the updated draft with `remoteDraftId` and `platform: "wechat-mp"`.
   - Passing `{ platform: "x" }` returns `400 { error: "copy_required" }`.
   - Passing `{ platform: "invalid-platform" }` returns `400 { error: "unsupported_platform" }`.
   - Missing draft returns `404 { error: "draft_not_found" }`.
   - Legacy empty-body call with no transport still works cleanly (`200`).
