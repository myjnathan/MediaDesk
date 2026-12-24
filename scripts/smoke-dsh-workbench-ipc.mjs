import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const output = process.argv[2];
if (!output) throw Error("missing report output path");
const { home, data, user } = await createSmokeHome("md-workbench-ipc-");
let app;
try {
  const launched = await launchSmoke({ home, data, user });
  app = launched.app;
  const { page, pageErrors, consoleErrors } = launched;
  assert.equal(await page.locator('textarea[aria-label="对话输入"]').count(), 1, "existing product workspace remains mounted");
  const state = await invoke(page, "dsh:workbench", { op: "state" });
  assert.deepEqual(state, { ok: true, data: { phase: "idle", message: "", canRetry: false, visible: false } });
  const rejected = await invoke(page, "dsh:workbench", { op: "state", token: "not-accepted" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, "INVALID_PAYLOAD");
  const malformed = await invoke(page, "dsh:workbench", { op: "layout", bounds: { x: 0, y: 0, width: "100%", height: 200 } });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error.code, "INVALID_PAYLOAD");
  const layout = await invoke(page, "dsh:workbench", { op: "layout", bounds: { x: 0, y: 0, width: 640, height: 480 } });
  assert.equal(layout.ok, true);
  assert.equal(layout.data.accepted, false, "pending bounds do not create a native view before explicit start");
  assert.equal(layout.data.presentation.phase, "idle");
  const hidden = await invoke(page, "dsh:workbench", { op: "visible", visible: false });
  assert.equal(hidden.ok, true);
  assert.equal(hidden.data.phase, "idle");
  const retry = await invoke(page, "dsh:workbench", { op: "retry" });
  assert.deepEqual(retry, state, "retry before an explicit start/error cannot launch a process");
  const disposed = await invoke(page, "dsh:workbench", { op: "dispose" });
  assert.equal(disposed.ok, true);
  assert.equal(disposed.data.phase, "idle");
  const unknown = await invoke(page, "dsh:workbench:rpc", { op: "start" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, "UNKNOWN_CHANNEL");
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  const processes = execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })
    .split("\n").filter(line => /dsh[/\\]lib[/\\]bin\.js.*--profile web/.test(line));
  assert.equal(processes.length, 0, "preload IPC registration cannot spawn the official Web process");
  const report = {
    schema: "mediadesk-dsh-workbench-ipc-smoke/v1", ok: true, existingWorkspaceMounted: true,
    initialState: state.data.phase, extraFieldRejected: rejected.error.code, malformedBoundsRejected: malformed.error.code,
    pendingLayoutAccepted: layout.data.accepted, explicitRetryLaunched: false, disposedState: disposed.data.phase,
    unknownChannelRejected: unknown.error.code, officialWebProcesses: processes.length, pageErrors: pageErrors.length, consoleErrors: consoleErrors.length,
  };
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app?.close().catch(() => undefined);
  await rm(home, { recursive: true, force: true });
}
