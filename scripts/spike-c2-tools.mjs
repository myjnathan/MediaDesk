import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DshHostBridge } from "../apps/desktop/src/main/dsh-host-bridge.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = path.join(root, "apps/desktop/resources/dsh");
const node = path.join(runtime, "runtime/node/node_modules/node/bin/node");
const entry = path.join(runtime, "runtime/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
const expected = [
  "candidates_get", "candidates_list", "delegate_create_request", "delegate_pause_request",
  "delegate_resume_request", "delegate_revoke_request", "delegates_list", "illustration_render",
  "schedule_list", "story_generate", "task_cancel_request", "work_approve_request", "work_cards_list",
  "work_edit_body_request", "work_edit_card_caption_request", "work_edit_card_title_request",
  "work_edit_tags_request", "work_edit_title_request", "work_import_delegate_request",
  "work_reorder_request", "works_get", "works_list_recent",
].sort();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const outputIndex = process.argv.indexOf("--output");
const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";
const show = async report => {
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (output) await writeFile(output, text, { encoding: "utf8", mode: 0o600 });
  process.stdout.write(text);
  process.exitCode = report.ok ? 0 : 1;
};

const temp = await mkdtemp(path.join(os.tmpdir(), "md-c2-tools-"));
const token = randomBytes(32).toString("hex");
let bridge;
let child;
let closed = false;
let report;
try {
  bridge = new DshHostBridge({ recentWorks: async () => [] });
  await bridge.ready();
  const inventoryPath = path.join(temp, "inventory.json");
  const patch = path.join(temp, "overlay.patch.yml");
  const plugin = pathToFileURL(path.join(runtime, "plugins/mediadesk-business.mjs")).href;
  const observerFile = path.join(temp, "c2-tool-inventory-plugin.mjs");
  const observer = pathToFileURL(observerFile).href;
  await writeFile(observerFile, [
    'import { writeFileSync } from "node:fs";',
    'export const name = "mediadesk-c2-tool-inventory";',
    'export const inject = ["tools"];',
    "export function apply(ctx) {",
    "  const timer = setTimeout(() => {",
    "    const output = process.env.MEDIADESK_C2_INVENTORY;",
    "    if (!output) return;",
    "    const names = ctx.tools.getAll().map(tool => tool.name).sort();",
    '    writeFileSync(output, JSON.stringify({ schema: "mediadesk-c2-tools/v1", names }), { encoding: "utf8", mode: 0o600 });',
    "  }, 1_000);",
    "  timer.unref();",
    "}",
    "",
  ].join("\n"), { encoding: "utf8", mode: 0o600 });
  await writeFile(patch, [
    "- insert:",
    "    - id: mediadesk-business",
    `      name: ${JSON.stringify(plugin)}`,
    "      config: {}",
    "    - id: mediadesk-c2-tool-inventory",
    `      name: ${JSON.stringify(observer)}`,
    "      config: {}",
    "",
  ].join("\n"), { encoding: "utf8", mode: 0o600 });
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(DSH_|MEDIADESK_|DEEPSEEK_|OPENAI_|ANTHROPIC_|GOOGLE_|GEMINI_)/.test(key)) delete env[key];
  }
  Object.assign(env, {
    HOME: path.join(temp, "home"), XDG_CONFIG_HOME: path.join(temp, "home/.config"),
    XDG_DATA_HOME: path.join(temp, "home/.local/share"), DSH_HOME: path.join(temp, "dsh-home"),
    DO_NOT_TRACK: "1", OPENSPEC_TELEMETRY: "0",
    MEDIADESK_DSH_TOOLS_PATH: path.join(runtime, "runtime/dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js"),
    MEDIADESK_HOST_BRIDGE_URL: bridge.endpoint, MEDIADESK_HOST_BRIDGE_TOKEN: bridge.token,
    MEDIADESK_C2_INVENTORY: inventoryPath,
  });
  child = spawn(node, [
    entry, "--profile", "web", "--patch", path.join(runtime, "mediadesk-policy.patch.yml"), "--patch", patch,
    "--no-open", "--host", "127.0.0.1", "--port", "0",
  ], { cwd: temp, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  child.once("exit", () => { closed = true; });
  let authUrl = "";
  const timer = setTimeout(() => undefined, 20_000);
  for (let i = 0; i < 95 && !authUrl && !closed; i += 1) {
    const url = child.stdout.read?.()?.toString("utf8") ?? "";
    const match = /(http:\/\/127\.0\.0\.1:\d+[^\s]*)/.exec(url);
    if (match) authUrl = match[1];
    else await delay(200);
  }
  clearTimeout(timer);
  for (let i = 0; i < 50 && !existsSync(inventoryPath) && !closed; i += 1) await delay(200);
  if (!existsSync(inventoryPath)) throw Object.assign(new Error(), { code: closed ? "PROFILE_EXITED" : "INVENTORY_TIMEOUT" });
  const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
  const names = Array.isArray(inventory.names) ? inventory.names.filter(name => typeof name === "string").sort() : [];
  const missing = expected.filter(name => !names.includes(name));
  const extra = names.filter(name => !expected.includes(name));
  report = {
    schema: "mediadesk-c2-tools-spike/v1", officialWebStarted: Boolean(authUrl),
    officialVersion: "0.3.0-rc.4", bridgeReady: true, businessTools: { expected: expected.length, found: names.length, names, missing, extra },
    nativeCodingToolsAbsent: extra.length === 0, exactBusinessSurface: missing.length === 0 && extra.length === 0,
  };
} catch (error) {
  report = { schema: "mediadesk-c2-tools-spike/v1", ok: false, code: typeof error?.code === "string" ? error.code : "PROBE_FAILED" };
} finally {
  if (child?.pid) {
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
    for (let i = 0; i < 50 && !closed; i += 1) await delay(100);
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* group already gone */ }
  }
  if (bridge) await bridge.close().catch(() => undefined);
  await rm(temp, { recursive: true, force: true }).catch(() => undefined);
}
if (report) {
  report.shutdown = { exited: closed, tokenLeaked: Boolean(token) && JSON.stringify(report).includes(token) };
  report.ok = report.officialWebStarted === true && report.bridgeReady === true && report.exactBusinessSurface === true
    && report.nativeCodingToolsAbsent === true && report.shutdown.exited === true && report.shutdown.tokenLeaked === false;
}
await show(report ?? { schema: "mediadesk-c2-tools-spike/v1", ok: false, code: "NO_REPORT" });
