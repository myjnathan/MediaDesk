import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HELPERS = path.join(ROOT, "scripts", "muse-3d-helpers.py");
const LOOP = path.join(ROOT, "scripts", "muse-3d-loop.py");
const PYTHON = resolvePython();
const PYTHON_ENV = { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" };

function resolvePython(): string {
  const override = process.env.MUSE_TEST_PYTHON;
  if (override) return override;
  for (const cmd of ["python3", "python"]) {
    if (spawnSync(cmd, ["--version"], { encoding: "utf8" }).status === 0) return cmd;
  }
  throw new Error(
    "No Python interpreter found: set MUSE_TEST_PYTHON or ensure python3/python is on PATH",
  );
}

function helper(args: string[], input?: string) {
  return spawnSync(PYTHON, [HELPERS, ...args], {
    input,
    encoding: "utf8",
    env: { ...process.env, ...PYTHON_ENV },
  });
}

function tempDir(t: TestContext, prefix = "mediadesk-muse-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

interface TestFeature {
  id: string;
  title: string;
  depends_on: string[];
  passes: boolean;
}

const BASE_FEATURES: TestFeature[] = [
  { id: "MUSE-001", title: "Muse 3D blueprint", depends_on: [], passes: false },
  { id: "MUSE-002", title: "Three scene", depends_on: ["MUSE-001"], passes: false },
  { id: "MUSE-003", title: "Bridge", depends_on: ["MUSE-002"], passes: false },
];

function writeFeatures(repo: string, features: TestFeature[]): string {
  const file = path.join(repo, ".ai", "features.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: "test", features }, null, 2));
  return file;
}

function setPasses(repo: string, id: string, passes: boolean): string {
  const file = path.join(repo, ".ai", "features.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const feature = data.features.find((item: TestFeature) => item.id === id);
  feature.passes = passes;
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" });
}

function makeRepo(t: TestContext, features: TestFeature[] = BASE_FEATURES): string {
  const repo = tempDir(t);
  fs.mkdirSync(path.join(repo, ".ai"), { recursive: true });
  fs.cpSync(path.join(ROOT, ".ai", "prompts"), path.join(repo, ".ai", "prompts"), {
    recursive: true,
  });
  writeFeatures(repo, features.map((feature) => ({ ...feature })));
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.email", "muse@example.test");
  git(repo, "config", "user.name", "Muse Test");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "chore: seed muse fixture");
  return repo;
}

function makeLoopRepo(t: TestContext): string {
  const repo = makeRepo(t);
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n.ai/runs/\n");
  const scripts = path.join(repo, "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  const verify = path.join(scripts, "verify.sh");
  fs.writeFileSync(verify, "#!/bin/sh\necho '# tests 42'\nexit 0\n");
  fs.chmodSync(verify, 0o755);
  git(repo, "add", ".");
  git(repo, "commit", "-m", "chore: add fake verify harness");
  return repo;
}

function fakeClaude(t: TestContext): string {
  const bin = tempDir(t, "mediadesk-fake-muse-claude-");
  const file = path.join(bin, "claude");
  fs.writeFileSync(file, `#!/usr/bin/env node
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
if (args.includes("--permission-mode")) {
  fs.writeFileSync("implementation.txt", "MUSE-001 implementation\\n");
  const file = ".ai/features.json";
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const feature = data.features.find((item) => item.id === "MUSE-001");
  feature.passes = true;
  feature.verified_by = "muse-integration-test";
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\\n");
  execFileSync("git", ["add", "-A"], { stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "feat(muse-001): implementation"], { stdio: "ignore" });
  process.exit(0);
}
process.stdout.write("Audited the Muse diff.\\nVERDICT: PASS\\n");
`);
  fs.chmodSync(file, 0o755);
  return bin;
}

test("next schedules only dependency-ready MUSE features in file order", (t) => {
  const repo = tempDir(t);
  const file = writeFeatures(repo, [
    { id: "MUSE-001", title: "Blueprint", depends_on: [], passes: false },
    { id: "MUSE-002", title: "Scene", depends_on: ["MUSE-001"], passes: false },
    { id: "MUSE-003", title: "Bridge", depends_on: ["MUSE-002"], passes: false },
    { id: "PI-003", title: "Agent", depends_on: [], passes: true },
    { id: "MUSE-004", title: "Gallery", depends_on: ["PI-003"], passes: false },
  ]);
  const next = () => helper(["next", "--features", file]).stdout.trim();
  assert.equal(next(), "MUSE-001");
  assert.equal(helper(["remaining", "--features", file]).stdout.trim(), "4");

  setPasses(repo, "MUSE-001", true);
  assert.equal(next(), "MUSE-002");
  setPasses(repo, "MUSE-002", true);
  assert.equal(next(), "MUSE-003");
  setPasses(repo, "MUSE-003", true);
  assert.equal(next(), "MUSE-004");
  setPasses(repo, "MUSE-004", true);
  assert.equal(next(), "NONE");
  assert.equal(helper(["remaining", "--features", file]).stdout.trim(), "0");
});

test("blocked features are never scheduled ahead of an unmet dependency", (t) => {
  const repo = tempDir(t);
  const file = writeFeatures(repo, [
    { id: "MUSE-001", title: "Blueprint", depends_on: ["MUSE-002"], passes: false },
    { id: "MUSE-002", title: "Scene", depends_on: [], passes: false },
    { id: "MUSE-003", title: "Bridge", depends_on: ["MUSE-002"], passes: false },
  ]);
  assert.equal(helper(["next", "--features", file]).stdout.trim(), "MUSE-002");
  setPasses(repo, "MUSE-002", true);
  assert.equal(helper(["next", "--features", file]).stdout.trim(), "MUSE-001");
});

test("VERDICT parsing uses the strict last verdict in reviewer output", () => {
  const both = helper(["verdict"], "Findings...\nVERDICT: REJECT\nfixed\n**VERDICT: PASS**\n");
  assert.equal(both.stdout.trim(), "PASS");
  const onlyReject = helper(["verdict"], "File bridge.ts:12 leaks\nVERDICT: REJECT");
  assert.equal(onlyReject.stdout.trim(), "REJECT");
  assert.equal(helper(["verdict"], "No verdict.").stdout.trim(), "NONE");
});

test("check-storage accepts writable .ai paths and rejects ledger directories", (t) => {
  const repo = tempDir(t);
  fs.mkdirSync(path.join(repo, ".ai"), { recursive: true });
  const ok = spawnSync(PYTHON, [HELPERS, "check-storage", "--repo", repo], {
    encoding: "utf8", env: { ...process.env, ...PYTHON_ENV },
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), "OK");
  fs.mkdirSync(path.join(repo, ".ai", "muse-3d-ledger.jsonl"));
  const bad = spawnSync(PYTHON, [HELPERS, "check-storage", "--repo", repo], {
    encoding: "utf8", env: { ...process.env, ...PYTHON_ENV },
  });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /must be a file, not a directory/);
});

test("--dry-run --max-cycles 1 exits 0 without mutating git", (t) => {
  const repo = makeRepo(t);
  const before = git(repo, "rev-parse", "HEAD").trim();
  const result = spawnSync(
    PYTHON,
    [LOOP, "--repo", repo, "--dry-run", "--max-cycles", "1"],
    {
      encoding: "utf8",
      env: {
        ...process.env, ...PYTHON_ENV,
        MUSE_CLAUDE_BIN: "/nonexistent/claude",
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /DRY-RUN cycle MUSE-001/);
  assert.equal(git(repo, "rev-parse", "HEAD").trim(), before);
  assert.equal(git(repo, "status", "--porcelain").trim(), "");
});

test(".ai/STOP_MUSE_3D halts the loop cleanly with exit 0", (t) => {
  const repo = makeRepo(t);
  fs.writeFileSync(path.join(repo, ".ai", "STOP_MUSE_3D"), "stop\n");
  const result = spawnSync(
    PYTHON,
    [LOOP, "--repo", repo, "--hours", "8", "--max-cycles", "0"],
    {
      encoding: "utf8",
      env: {
        ...process.env, ...PYTHON_ENV,
        MUSE_CLAUDE_BIN: "/nonexistent/claude",
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /clean stop: .ai\/STOP_MUSE_3D present/);
  assert.equal(git(repo, "branch", "--list", "feat/muse-001").trim(), "");
  assert.equal(
    fs.existsSync(path.join(path.dirname(repo), `wt-${path.basename(repo)}-muse-001`)),
    false,
  );
});

test("full cycle implements, verifies, reviews, merges, records, and cleans up", (t) => {
  if (process.platform === "win32") {
    t.skip("full muse-3d cycle executes POSIX ./scripts/verify.sh and POSIX claude shim");
    return;
  }
  const repo = makeLoopRepo(t);
  const bin = fakeClaude(t);
  const seed = git(repo, "rev-parse", "HEAD").trim();
  const result = spawnSync(
    PYTHON,
    [LOOP, "--repo", repo, "--max-cycles", "1", "--no-push"],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        ...PYTHON_ENV,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
      },
    },
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.notEqual(git(repo, "rev-parse", "HEAD").trim(), seed);
  assert.match(git(repo, "log", "--oneline", "main"), /feat\(muse-001\): implementation/);
  const features = JSON.parse(fs.readFileSync(path.join(repo, ".ai", "features.json"), "utf8"));
  const feature = features.features.find((item: TestFeature) => item.id === "MUSE-001");
  assert.equal(feature.passes, true);
  const ledger = fs.readFileSync(path.join(repo, ".ai", "muse-3d-ledger.jsonl"), "utf8");
  assert.match(ledger, /"id": "MUSE-001"/);
  assert.match(ledger, /"status": "merged"/);
  const report = fs.readFileSync(path.join(repo, ".ai", "muse-3d-report.md"), "utf8");
  assert.match(report, /MUSE-001/);
  assert.equal(git(repo, "branch", "--list", "feat/muse-001").trim(), "");
  assert.equal(
    fs.existsSync(path.join(path.dirname(repo), `wt-${path.basename(repo)}-muse-001`)),
    false,
  );
  const worktrees = git(repo, "worktree", "list", "--porcelain");
  assert.equal((worktrees.match(/^worktree /gm) ?? []).length, 1);
});
