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
  await page.evaluate(() => {
    window.__workbenchEvents = [];
    window.__workbenchUnsubscribe = window.creatorhub.on("dsh-workbench:presentation", payload => {
      window.__workbenchEvents.push(payload);
    });
  });
  const started = await invoke(page, "dsh:workbench", { op: "start" });
  assert.equal(started.ok, true, JSON.stringify(started.error ?? null));
  assert.equal(started.data.phase, "ready");
  assert.equal(started.data.visible, false, "pending hidden state survives explicit start");
  const phases = await page.evaluate(() => window.__workbenchEvents.map(item => item.phase));
  assert.equal(phases.includes("loading"), true);
  assert.equal(phases.at(-1), "ready");
  const eventsText = JSON.stringify(await page.evaluate(() => window.__workbenchEvents));
  assert.equal(eventsText.includes("http://127.0.0.1"), false);
  assert.equal(eventsText.includes("token"), false);
  const shown = await invoke(page, "dsh:workbench", { op: "visible", visible: true });
  assert.equal(shown.ok, true);
  assert.equal(shown.data.phase, "ready");
  assert.equal(shown.data.visible, true);
  const activeLayout = await invoke(page, "dsh:workbench", { op: "layout", bounds: { x: 0, y: 0, width: 640, height: 480 } });
  assert.equal(activeLayout.ok, true);
  assert.equal(activeLayout.data.accepted, true);
  assert.equal(activeLayout.data.presentation.visible, true);
  const duringStart = execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })
    .split("\n").filter(line => /dsh[/\\]lib[/\\]bin\.js.*--profile web/.test(line));
  assert.equal(duringStart.length > 0, true, "explicit start launched the pinned official runtime");
  const disposed = await invoke(page, "dsh:workbench", { op: "dispose" });
  assert.equal(disposed.ok, true);
  assert.equal(disposed.data.phase, "idle");
  await page.evaluate(() => window.__workbenchUnsubscribe?.());
  const finalPhases = await page.evaluate(() => window.__workbenchEvents.map(item => item.phase));
  assert.equal(finalPhases.at(-1), "idle");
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
    startPhase: started.data.phase, pendingHiddenPreserved: started.data.visible === false, eventPhases: finalPhases,
    sensitiveEventsFound: eventsText.includes("127.0.0.1") || eventsText.includes("token"),
    shownVisible: shown.data.visible, activeLayoutAccepted: activeLayout.data.accepted,
    officialProcessesWhileStarted: duringStart.length,
    unknownChannelRejected: unknown.error.code, officialWebProcesses: processes.length, pageErrors: pageErrors.length, consoleErrors: consoleErrors.length,
  };
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app?.close().catch(() => undefined);
  await rm(home, { recursive: true, force: true });
}
