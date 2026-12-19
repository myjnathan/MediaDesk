# Phase 7: Report P0-A Security & Persistence Hardening Specification

> Source: `mediadesk_research_report.md` Section 4.2 P0.1 & P0.2
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh`)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190`.
- Preserve `createMediaDeskTools(host).length === 12`.
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`.
- ZERO regression on existing tests (`tests/keychain-bootstrap.test.ts`, `tests/api-keys.test.ts`, `tests/quota-and-api.test.ts`, `tests/license-server.test.ts`, `tests/ipc-shell-launcher.test.ts`).

---

## 2. Persistence of QuotaLedger, ApiKeyStore, ActiveLicense, and LicenseServer Activations

### 2.1 `apps/desktop/src/billing/quota-ledger.ts` (`<= 160` LOC)
Add SQLite/StorageDriver persistence while keeping the existing constructor backward-compatible:
```ts
export const QUOTA_LEDGER_STORAGE_KEY = "billing/quota-ledger.json";

export interface QuotaLedgerSnapshot {
  version: 1;
  tier: PlanTier;
  remaining: number;
  records: ReservationRecord[];
}

export interface QuotaLedgerOptions {
  storage?: Pick<StorageDriver, "writeJson" | "readJson">;
  storageKey?: string;
}
```
- Constructor: `constructor(tier: PlanTier, initialRemaining: number, options: QuotaLedgerOptions = {})`.
- Methods:
  - `snapshot(): QuotaLedgerSnapshot`
  - `loadSnapshot(raw: unknown): boolean` (validates `version === 1`, `tier === "free" | "pro"`, finite `remaining >= 0`, valid `records[]` array; returns `false` cleanly on malformed input without corrupting state).
  - `flush(): Promise<void>` (writes `this.snapshot()` to `storage.writeJson(storageKey, ...)`).
- Every mutating method (`setPlan`, `reserve`, `commit`, `rollback`) calls a fire-and-forget `#schedulePersist()` helper when `#storage` is provided (logging via `console.warn` on failure, never throwing synchronously).

### 2.2 `apps/desktop/src/api-server/api-key-store.ts` (`<= 140` LOC)
Add SQLite/StorageDriver persistence and configurable prefix while keeping `new ApiKeyStore()` default prefix `"ch_test_"` so `tests/api-keys.test.ts` stays 100% green:
```ts
export const API_KEYS_STORAGE_KEY = "billing/api-keys.json";
export const LIVE_API_KEY_PREFIX = "md_live_";

export interface ApiKeyStoreSnapshot {
  version: 1;
  records: ApiKeyRecord[];
}

export interface ApiKeyStoreOptions {
  storage?: Pick<StorageDriver, "writeJson" | "readJson">;
  storageKey?: string;
  keyPrefix?: string; // defaults to "ch_test_"; desktop-services passes LIVE_API_KEY_PREFIX ("md_live_")
}
```
- Constructor: `constructor(options: ApiKeyStoreOptions = {})`.
- `issue(rawKey?: string)`: uses `${this.#keyPrefix}${crypto.randomBytes(16).toString("hex")}` when `rawKey` is omitted.
- Methods: `snapshot(): ApiKeyStoreSnapshot`, `loadSnapshot(raw: unknown): boolean`, `flush(): Promise<void>`.
- Mutating methods (`issue`, `revokeById`) trigger `#schedulePersist()` safely when `#storage` is provided.

### 2.3 `apps/desktop/src/main/handlers-billing.ts` (`<= 125` LOC)
Persist `activeLicense` in `deps.storage`:
- Export `export const ACTIVE_LICENSE_STORAGE_KEY = "billing/active-license.json";`.
- On startup / first `billing:status` read: hydrate `activeLicense` from `deps.storage` (`readJsonSync` if available, else `await deps.storage.readJson(ACTIVE_LICENSE_STORAGE_KEY)` once). Validate shape (`userId`, `tier`, `monthlyQuota`, `expiresAt`) and treat expired licenses (`Date.parse(expiresAt) <= now().getTime()`) as `null`.
- On `billing:activate` success:
  - Set `activeLicense = claims`, call `deps.ledger.setPlan(claims.tier, claims.monthlyQuota)`, AND persist:
    - `await deps.storage?.writeJson(ACTIVE_LICENSE_STORAGE_KEY, claims)`
    - `await deps.ledger.flush()`
- On `apikeys:issue` and `apikeys:revoke`: await `deps.apiKeyStore.flush()` so mutations are guaranteed durable before IPC returns!

### 2.4 `apps/desktop/src/main/desktop-services.ts` (keep `<= 400` LOC!)
- Notice `desktop-services.ts` is currently **399/400 LOC**! Create a tiny helper module `apps/desktop/src/main/billing-hydration.ts` (`<= 80` LOC) exporting:
  ```ts
  export function createPersistentBillingStores(
    storage: SqliteStorageDriver,
    initialTier: PlanTier,
    initialQuota: number,
  ): { ledger: QuotaLedger; apiKeyStore: ApiKeyStore };
  ```
  - Constructs `new QuotaLedger(initialTier, initialQuota, { storage })` and synchronously hydrates via `storage.readJsonSync(QUOTA_LEDGER_STORAGE_KEY)` if present.
  - Constructs `new ApiKeyStore({ storage, keyPrefix: LIVE_API_KEY_PREFIX })` and synchronously hydrates via `storage.readJsonSync(API_KEYS_STORAGE_KEY)` if present.
- In `desktop-services.ts`, replace lines 131-132 (`new QuotaLedger(...)`, `new ApiKeyStore()`) with `const { ledger, apiKeyStore } = createPersistentBillingStores(storage, options.initialTier ?? "free", options.initialQuota ?? 3);` (actually reduces LOC!).

### 2.5 `apps/license-server/src/server.ts` (`<= 330` LOC)
1. **Safe `verifyLicense`**:
   - Wrap `JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))` in `try { ... } catch { return null; }`.
   - Validate parsed value is a record with non-empty string `userId`, `tier === "free" | "pro"`, non-negative integer `monthlyQuota`, and finite `expiresAt` (`Date.parse(claims.expiresAt) > now.getTime()`).
2. **Persistent Activations Store**:
   - Add optional `storeFilePath?: string;` to `LicenseServerOptions`.
   - When `storeFilePath` is provided:
     - Synchronously hydrate `activations` Map from JSON file if it exists (fail-soft with `console.warn` if corrupt).
     - After inserting a new activation in `/v1/webhooks/payment`, atomically persist (`mkdirSync` + write `.tmp` + `renameSync`) to `storeFilePath`.

---

## 3. Electron IPC Sender Origin Validation & Navigation Hardening

### 3.1 `apps/desktop/src/shared/ipc-channels.ts` (`<= 380` LOC)
- Add `"UNAUTHORIZED_SENDER"` to `IpcErrorCode` union and `IPC_ERROR_CODES` array.
- Do NOT modify `IPC_CHANNELS` (remains exact 190 channels).

### 3.2 `apps/desktop/src/main/ipc-sender-guard.ts` (NEW, `<= 95` LOC)
Extract into its own clean module so `electron-shell.ts` stays well under 400 LOC:
```ts
export interface IpcSenderFrameLike {
  url?: string;
  origin?: string;
}

export interface IpcEventLike {
  senderFrame?: IpcSenderFrameLike | null;
}

export interface WebContentsSecurityTarget {
  mainFrame?: unknown;
  on?: (event: string, listener: (event: { preventDefault?: () => void }, url?: string) => void) => void;
  setWindowOpenHandler?: (handler: (details: { url: string }) => { action: "deny" }) => void;
}

export function validateIpcSender(
  event: unknown,
  expectedMainFrame: unknown,
  allowedUrlPrefix = "file://",
): boolean;

export function attachWebContentsSecurityGuards(
  contents: WebContentsSecurityTarget | undefined,
  allowedUrlPrefix = "file://",
): void;
```
Exact validation rules for `validateIpcSender(event, expectedMainFrame, allowedUrlPrefix)`:
1. If `event` is a non-null object containing `"senderFrame"` property:
   - Extract `frame = (event as IpcEventLike).senderFrame`.
   - If `frame === null || frame === undefined`: return `false` (explicitly missing/destroyed frame on a real Electron event!).
   - If `expectedMainFrame !== undefined && expectedMainFrame !== null && frame !== expectedMainFrame`: return `false` (reject subframes/other windows!).
   - If `typeof frame.url === "string" && frame.url.length > 0 && !frame.url.startsWith(allowedUrlPrefix)`: return `false` (reject any `http://`, `https://`, `data:`, `javascript:` origin!).
   - Return `true`.
2. If `event` is `undefined` or does NOT contain `"senderFrame"` (legacy unit-test fake ipcMain calling `(null, payload)`):
   - If `expectedMainFrame !== undefined && expectedMainFrame !== null`: return `false`.
   - Otherwise return `true` (preserves unit test mocks in `tests/ipc-shell-launcher.test.ts`).

Exact rules for `attachWebContentsSecurityGuards(contents, allowedUrlPrefix)`:
- If `contents?.setWindowOpenHandler`: register `() => ({ action: "deny" })`.
- If `contents?.on`: listen to `"will-navigate"`, and whenever `typeof url === "string" && !url.startsWith(allowedUrlPrefix)`, call `event.preventDefault?.()`.

### 3.3 `apps/desktop/src/main/electron-shell.ts` (`<= 380` LOC)
- Import `validateIpcSender`, `attachWebContentsSecurityGuards` from `./ipc-sender-guard.ts` and `fail` from `./ipc-result.ts`.
- After `BrowserWindow` creation:
  - Call `attachWebContentsSecurityGuards(window.webContents)`.
  - In `for (const channel of IPC_CHANNELS)`:
    ```ts
    electron.ipcMain.handle(channel, async (event: unknown, payload: unknown) => {
      if (!validateIpcSender(event, window.webContents?.mainFrame)) {
        return fail("UNAUTHORIZED_SENDER");
      }
      ...
    ```
- Replace `recoverOnDecryptFailure: true` on line 213 with `lockedOnDecryptFailure: true` so a `safeStorage` decrypt error NEVER silently renames/overwrites `vault-passphrase.enc`! Log a clear warning when `bootstrap.locked === true`.

---

## 4. Vault Per-Instance Random Salt, Non-Destructive Decrypt Lock & macOS Keychain Write-Back

### 4.1 `packages/core/src/vault/credential-vault.ts` (`<= 220` LOC)
- Keep `const LEGACY_KDF_SALT = "mediadesk-core-vault-v1";` strictly for backward compatibility with pre-existing snapshots that lack `kdfSalt`.
- Store `readonly #passphrase: string;`, `#kdfSalt: string;`, `#masterKey: Buffer;`.
- In constructor:
  - Generate per-instance random salt: `this.#kdfSalt = crypto.randomBytes(16).toString("hex");`
  - Derive `#masterKey = crypto.scryptSync(passphrase, this.#kdfSalt, 32);`.
- In `loadFromSnapshot(parsed)`:
  - If `typeof parsed.kdfSalt === "string" && /^[0-9a-f]{32,128}$/i.test(parsed.kdfSalt)`:
    - Candidate salt = `parsed.kdfSalt`.
  - Else:
    - Candidate salt = `LEGACY_KDF_SALT`.
  - Derive candidate key `crypto.scryptSync(this.#passphrase, candidateSalt, 32)` and decrypt all records with it.
  - Only after all records validate & decrypt cleanly: commit `this.#kdfSalt = candidateSalt`, `this.#masterKey = candidateKey`, and swap `#records`!
- In `flush()`:
  - Persist `{ version: FILE_VERSION, kdfSalt: this.#kdfSalt, records }`.
- Add read-only getter `get kdfSalt(): string` (useful for verification/tests).

### 4.2 `packages/core/src/vault/macos-keychain.ts` (`<= 165` LOC)
- Add `WriteGenericPasswordInput extends GenericPasswordQuery { password: string }`.
- Export `writeGenericPassword(input: WriteGenericPasswordInput): Promise<boolean>`:
  - Non-darwin → returns `Promise.resolve(false)`.
  - Empty `service`, `account`, or `password` → rejects with `new KeychainError("invalid_query", ...)`.
  - Invokes `security add-generic-password -U -s <service> -a <account> -w <password>` with the exact same `DEFAULT_KEYCHAIN_TIMEOUT_MS` (3000ms) timer guard.
  - Resolves `true` on exit 0; rejects with `KeychainError("keychain_timeout" | "keychain_error", ...)` on timeout/error.

### 4.3 `apps/desktop/src/main/vault-bootstrap.ts` (`<= 165` LOC)
- Extend `VaultBootstrapOptions`: add `lockedOnDecryptFailure?: boolean;` and `keychain?: VaultKeychainOptions & { writeBack?: boolean };`.
- Extend `VaultBootstrapResult`: add `locked?: boolean; decryptError?: string;`.
- In `resolveVaultPassphrase`:
  - Inside the `decryptString` `catch (error)` block:
    - If `options.lockedOnDecryptFailure === true`:
      - Do **NOT** rename, delete, or overwrite `filePath` (`vault-passphrase.enc` stays intact on disk!).
      - Return `{ passphrase: (options.randomUUID ?? crypto.randomUUID)(), persisted: false, locked: true, decryptError: error instanceof Error ? error.message : String(error) }`.
    - Else if `options.recoverOnDecryptFailure === true`: keep existing backup-and-rotate behavior (`tests/keychain-bootstrap.test.ts` relies on this!).
    - Else: throw `new Error("Failed to decrypt existing vault passphrase file")`.
- In `resolveVaultPassphraseAsync`:
  - Track `let keychainOutcome: "found" | "not_found" | "error" | "skipped" = "skipped";`.
  - If `readGenericPassword` returns `null`, set `keychainOutcome = "not_found"`. If it throws/times out, set `keychainOutcome = "error"` (never incur a second timeout!).
  - Call `const result = resolveVaultPassphrase(options);`.
  - If `platform === "darwin" && keychain?.enabled !== false && keychain?.writeBack !== false && keychainOutcome === "not_found" && result.persisted && !result.locked`:
    - Best-effort `await writeGenericPassword({ service, account, password: result.passphrase, platform, timeoutMs, execFileImpl })` wrapped in `try/catch` (logs warning on failure, never fails boot).

---

## 5. Verification Tests (`tests/security-persistence.test.ts`, `<= 450` LOC)
Create `tests/security-persistence.test.ts` testing EVERY requirement:
1. `QuotaLedger` SQLite roundtrip: reserve, commit, rollback, `setPlan` survive full re-instantiation against the same `SqliteStorageDriver`.
2. `ApiKeyStore` SQLite roundtrip + `md_live_` prefix: issued key verifies after reload, revoked key stays revoked after reload, plaintext & sha256 never leak.
3. `handlers-billing.ts` `activeLicense` persistence: activating a valid license persists to SQLite and survives recreating handlers (`billing:status` still returns `pro` + license claims + quota).
4. `license-server`:
   - `verifyLicense` returns `null` (never throws) when signature matches a non-JSON payload (`"not-json"` signed with secret).
   - `createLicenseServer({ storeFilePath })` persists payment activations across server restart (duplicate webhook returns `200 duplicate`, conflicting payload returns `409 IDEMPOTENCY_CONFLICT`).
5. `validateIpcSender` & `attachWebContentsSecurityGuards`:
   - Rejects `https://evil.example` senderFrame, rejects wrong frame reference, rejects explicit `senderFrame: null`, allows matching `file://` mainFrame.
   - `launchDesktopApp` returns `UNAUTHORIZED_SENDER` when an untrusted `senderFrame` invokes any IPC channel.
   - `will-navigate` to `https://evil.example` calls `preventDefault()`, `setWindowOpenHandler` returns `{ action: "deny" }`.
6. `LocalCredentialVault` per-vault random salt + legacy backward compatibility:
   - Two fresh vaults with identical passphrase produce distinct `kdfSalt` values and roundtrip through `flush()` + `open()`.
   - Legacy snapshot without `kdfSalt` (encrypted with `"mediadesk-core-vault-v1"`) loads and decrypts cleanly.
7. `vault-bootstrap` non-destructive lock + `writeGenericPassword`:
   - `lockedOnDecryptFailure: true` leaves `vault-passphrase.enc` byte-for-byte untouched on disk and returns `{ persisted: false, locked: true }`.
   - `writeGenericPassword` invokes `security add-generic-password -U ...` with 3s timeout, and `resolveVaultPassphraseAsync` mirrors a newly created passphrase when Keychain returned `not_found` (while never double-calling on timeout).
