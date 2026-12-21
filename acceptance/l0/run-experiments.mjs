// Runs the four L0 validation experiments against an already-built app, using PAI's pai-l0.
// usage: node run-experiments.mjs <appRoot> <outDir>
// Faults exist only in throw-away copies of the built app and in isolated probe profiles.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile, appendFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildId, prepareFault } from "./build-id.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const suite = join(here, "suite.json");
const L0 = process.env.PAI_L0 ?? join(process.env.HOME, "PAI/bin/pai-l0");
const [appArg, outArg] = process.argv.slice(2);
const appRoot = resolve(appArg), out = resolve(outArg);
await mkdir(out, { recursive: true });
const results = [];

async function scenario(name, app, extra = {}) {
  const dir = join(out, name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "scenario.json"), JSON.stringify({ app_root: app, ...extra }));
  return dir;
}

function judge(name, dir, candidate) {
  const started = Date.now();
  const r = spawnSync("python3", [L0, "judge", "--suite", suite, "--candidate", candidate, "--receipt", join(dir, "receipt.json"),
    "--workdir", dir, "--evidence-dir", join(dir, "evidence")], { encoding: "utf8" });
  let body = {};
  try { body = JSON.parse(r.stdout); } catch { body = { raw: r.stdout.slice(0, 300), err: r.stderr.slice(0, 300) }; }
  return { exit: r.status, verdict: body.verdict, reasons: body.reasons, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

function gate(dir, candidate, receipt = join(dir, "receipt.json")) {
  const r = spawnSync("python3", [L0, "gate", "--suite", suite, "--candidate", candidate, "--receipt", receipt], { encoding: "utf8" });
  return { exit: r.status, ...JSON.parse(r.stdout || "{}") };
}

function record(experiment, expectedExit, expectedNote, actual, extra = {}) {
  const row = { experiment, expected_exit: expectedExit, expected: expectedNote, ok: actual.exit === expectedExit, ...actual, ...extra };
  results.push(row);
  console.log(row.ok ? "OK  " : "FAIL", experiment, "exit", actual.exit, actual.verdict ?? actual.code ?? "");
}

const normalId = await buildId(appRoot);
const copies = join(out, "fault-copies");
await rm(copies, { recursive: true, force: true });
const ghost = await prepareFault(appRoot, "ghost_save", join(copies, "ghost"));
const spill = await prepareFault(appRoot, "spill_page3", join(copies, "spill"));
const ids = { normal: normalId, ghost: await buildId(ghost), spill: await buildId(spill) };

// 1. Known-good work passes, and only then is the release gate open.
const d1 = await scenario("e1-normal", appRoot);
const e1 = judge("e1", d1, ids.normal);
record("1 normal work passes", 0, "PASS", e1);
record("1 gate releases the passing candidate", 0, "release true", gate(d1, ids.normal));

// 2. UI says saved but reopening shows the old version.
const d2 = await scenario("e2-ghost-save", ghost);
const e2 = judge("e2", d2, ids.ghost);
record("2 ghost save is a product failure", 1, "PRODUCT_FAIL naming saved_new_version", e2,
  { names_expected_check: JSON.stringify(e2.reasons ?? []).includes("saved_new_version") });
record("2 gate refuses failed receipt", 3, "release false", gate(d2, ids.ghost));

// 3. Editing page two silently overwrites page three.
const d3 = await scenario("e3-spill-page3", spill);
const e3 = judge("e3", d3, ids.spill);
record("3 page-three overwrite is a product failure", 1, "PRODUCT_FAIL naming page3_unchanged", e3,
  { names_expected_check: JSON.stringify(e3.reasons ?? []).includes("page3_unchanged") });

// 4. Stale receipts, missing evidence and unavailable environment never release.
record("4a receipt of an older build cannot release a newer build", 3, "stale_candidate", gate(d1, ids.spill, join(d1, "receipt.json")));
const d4b = await scenario("e4b-probe-saw-old-build", appRoot);
record("4b evidence from another build is insufficient", 3, "INSUFFICIENT_EVIDENCE candidate_mismatch", judge("e4b", d4b, ids.spill));
const d4c = await scenario("e4c-unreadable-version", appRoot, { inject: "unreadable_v2" });
record("4c unreadable saved version is insufficient, not a defect", 3, "INSUFFICIENT_EVIDENCE", judge("e4c", d4c, ids.normal));
await cp(join(d1, "evidence"), join(out, "e4d-tampered-evidence"), { recursive: true });
await appendFile(join(out, "e4d-tampered-evidence", "facts.json"), " ");
const tampered = JSON.parse(await readFile(join(d1, "receipt.json"), "utf8"));
tampered.evidence_dir = join(out, "e4d-tampered-evidence");
await writeFile(join(out, "e4d-receipt.json"), JSON.stringify(tampered));
record("4d altered evidence after PASS blocks release", 3, "evidence_altered", gate(d1, ids.normal, join(out, "e4d-receipt.json")));
const d4e = await scenario("e4e-no-app", join(out, "does-not-exist"));
record("4e unavailable environment is BLOCKED", 2, "BLOCKED", judge("e4e", d4e, ids.normal));
const judges = JSON.parse(await readFile(join(d1, "receipt.json"), "utf8")).digests;
await writeFile(join(out, "results.json"), JSON.stringify({ ids, judge_digests: judges, results }, null, 1));
console.log(results.every((r) => r.ok && r.names_expected_check !== false) ? "ALL EXPERIMENTS AS EXPECTED" : "UNEXPECTED RESULTS");
process.exit(results.every((r) => r.ok) ? 0 : 1);
