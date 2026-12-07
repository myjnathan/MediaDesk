import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HELPERS = path.join(ROOT, "scripts", "discovery-helpers.py");
const LOOP = path.join(ROOT, "scripts", "discovery-loop.py");
const PYTHON = resolvePython();

function resolvePython(): string {
  const override = process.env.DISCOVERY_TEST_PYTHON;
  if (override) return override;
  for (const cmd of ["python3", "python"]) {
    if (spawnSync(cmd, ["--version"], { encoding: "utf8" }).status === 0) return cmd;
  }
  throw new Error(
    "No Python interpreter found: set DISCOVERY_TEST_PYTHON or ensure python3/python is on PATH",
  );
}

const PYTHON_ENV = { PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" };

function helper(args: string[], input?: string) {
  return spawnSync(PYTHON, [HELPERS, ...args], {
    input,
    encoding: "utf8",
    env: { ...process.env, ...PYTHON_ENV },
  });
}

function tempDir(t: TestContext, prefix = "mediadesk-discovery-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFeatures(repo: string, features: Array<{ id: string; title: string }>): string {
  const file = path.join(repo, ".ai", "features.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ project: "test", features }, null, 2));
  return file;
}

function writeLedger(repo: string, entries: Array<{ id: string; title: string }>): string {
  const file = path.join(repo, ".ai", "discovery-ledger.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  return file;
}

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" });
}

function makeRepo(t: TestContext): string {
  const repo = tempDir(t);
  fs.mkdirSync(path.join(repo, ".ai"), { recursive: true });
  fs.cpSync(path.join(ROOT, ".ai", "prompts"), path.join(repo, ".ai", "prompts"), {
    recursive: true,
  });
  writeFeatures(repo, []);
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.email", "discovery@example.test");
  git(repo, "config", "user.name", "Discovery Test");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "chore: seed discovery fixture");
  return repo;
}

const validProposal = {
  title: "Auto-archive stale drafts",
  category: "editorial-pkm",
  competitor_source: "Craft",
  source_url: "https://www.craft.do",
  description: "Archive drafts untouched for 30 days behind a review list.",
  e2e_checks: ["stale drafts appear in the archive review list", "recent drafts stay untouched"],
  ui_touchpoints: ["Workshop pane"],
};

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
  const bin = tempDir(t, "mediadesk-fake-claude-");
  const file = path.join(bin, "claude");
  fs.writeFileSync(file, `#!/usr/bin/env node
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
if (args.includes("--json-schema")) {
  process.stdout.write(JSON.stringify({ structured_output: ${JSON.stringify(validProposal)} }) + "\\n");
  process.exit(0);
}
if (args.includes("--permission-mode")) {
  fs.writeFileSync("implementation.txt", "EXP-001 implementation\\n");
  const file = ".ai/features.json";
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const feature = data.features.find((item) => item.id === "EXP-001");
  feature.passes = true;
  feature.verified_by = "integration-test";
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\\n");
  execFileSync("git", ["add", "-A"], { stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "feat(exp-001): implementation"], { stdio: "ignore" });
  process.exit(0);
}
process.stdout.write("Audited the diff.\\nVERDICT: PASS\\n");
`);
  fs.chmodSync(file, 0o755);
  return bin;
}

test("next_exp_id continues from features and ledger without reuse", (t) => {
  const repo = tempDir(t);
  const features = writeFeatures(repo, [{ id: "EXP-001", title: "First" }]);
  const ledger = writeLedger(repo, []);
  assert.equal(helper(["next-id", "--features", features, "--ledger", ledger]).stdout.trim(), "EXP-002");
  const ledgerHigh = writeLedger(repo, [{ id: "EXP-009", title: "Quarantined" }]);
  assert.equal(
    helper(["next-id", "--features", features, "--ledger", ledgerHigh]).stdout.trim(),
    "EXP-010",
  );
});

test("category rotation cycles through all four live-source categories", () => {
  const seen: string[] = [];
  for (let count = 0; count < 5; count += 1) {
    const result = helper(["category", "--count", String(count)]);
    assert.equal(result.status, 0);
    const [index, key] = result.stdout.trim().split("\t");
    assert.equal(index, String(count % 4));
    seen.push(key);
  }
  assert.deepEqual(seen, [
    "social-scheduling", "cn-creator", "editorial-pkm", "visual-automation", "social-scheduling",
  ]);
});

test("schema validation rejects incomplete and duplicate proposals", (t) => {
  const repo = tempDir(t);
  const features = writeFeatures(repo, [{ id: "EXP-001", title: "Export 3:4 Cards!" }]);
  const ledger = writeLedger(repo, []);
  const validate = (proposal: object) =>
    helper(["validate", "--proposal", "-", "--features", features, "--ledger", ledger],
      JSON.stringify(proposal));

  const duplicate = validate({ ...validProposal, title: "export 3 4 cards" });
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /duplicate title already tracked as EXP-001/);

  const incomplete = validate({ ...validProposal, description: "" });
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.stderr, /description must be a non-empty string/);

  const badChecks = validate({ ...validProposal, e2e_checks: [] });
  assert.notEqual(badChecks.status, 0);
  assert.match(badChecks.stderr, /e2e_checks/);

  const good = validate(validProposal);
  assert.equal(good.status, 0);
  assert.equal(good.stdout.trim(), "OK");
});

test("VERDICT parsing uses the strict last verdict in reviewer output", () => {
  const both = helper(["verdict"], "Findings...\nVERDICT: REJECT\nfixed\n**VERDICT: PASS**\n");
  assert.equal(both.stdout.trim(), "PASS");
  const onlyReject = helper(["verdict"], "File auth.ts:1 violates the redline\nVERDICT: REJECT");
  assert.equal(onlyReject.stdout.trim(), "REJECT");
  const none = helper(["verdict"], "No verdict was produced.");
  assert.equal(none.stdout.trim(), "NONE");
});

test("claude json parsing accepts structured_output and nested result fallbacks", () => {
  const structured = helper(["parse-claude"], JSON.stringify({ structured_output: validProposal }));
  assert.equal(structured.status, 0);
  assert.equal(JSON.parse(structured.stdout).title, validProposal.title);
  const nested = helper(["parse-claude"], JSON.stringify({
    result: "prose before\n" + JSON.stringify(validProposal) + "\nprose after",
  }));
  assert.equal(nested.status, 0);
  assert.equal(JSON.parse(nested.stdout).category, "editorial-pkm");
});

test("--dry-run --max-cycles 1 exits 0 without mutating git", (t) => {
  const repo = makeRepo(t);
  const before = git(repo, "rev-parse", "HEAD").trim();
  const result = spawnSync(
    PYTHON,
    [LOOP, "--repo", repo, "--dry-run", "--max-cycles", "1"],
    { encoding: "utf8", env: { ...process.env, ...PYTHON_ENV, DISCOVERY_CLAUDE_BIN: "/nonexistent/claude" } },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /DRY-RUN cycle EXP-001/);
  assert.equal(git(repo, "rev-parse", "HEAD").trim(), before);
  assert.equal(git(repo, "status", "--porcelain").trim(), "");
});

test(".ai/STOP_DISCOVERY halts the loop cleanly with exit 0", (t) => {
  const repo = makeRepo(t);
  fs.writeFileSync(path.join(repo, ".ai", "STOP_DISCOVERY"), "stop\n");
  const result = spawnSync(
    PYTHON,
    [LOOP, "--repo", repo, "--hours", "8", "--max-cycles", "0"],
    { encoding: "utf8", env: { ...process.env, ...PYTHON_ENV, DISCOVERY_CLAUDE_BIN: "/nonexistent/claude" } },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /clean stop: .ai\/STOP_DISCOVERY present/);
  assert.equal(git(repo, "branch", "--list", "feat/exp-001").trim(), "");
  assert.equal(
    fs.existsSync(path.join(path.dirname(repo), `wt-${path.basename(repo)}-exp-001`)),
    false,
  );
});

test("full cycle discovers, implements, merges, records, and cleans up", (t) => {
  if (process.platform === "win32") {
    t.skip("full discovery-loop cycle executes POSIX ./scripts/verify.sh and POSIX claude shim");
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
        DISCOVERY_PAI_WT: path.join(bin, "absent-pai-wt"),
      },
    },
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.notEqual(git(repo, "rev-parse", "HEAD").trim(), seed);
  assert.match(git(repo, "log", "--oneline", "main"), /feat\(exp-001\): implementation/);
  const features = JSON.parse(fs.readFileSync(path.join(repo, ".ai", "features.json"), "utf8"));
  const feature = features.features.find((item: { id: string }) => item.id === "EXP-001");
  assert.equal(feature.passes, true);
  const ledger = fs.readFileSync(path.join(repo, ".ai", "discovery-ledger.jsonl"), "utf8");
  assert.match(ledger, /"id": "EXP-001"/);
  assert.match(ledger, /"status": "merged"/);
  const report = fs.readFileSync(path.join(repo, ".ai", "discovery-report.md"), "utf8");
  assert.match(report, /EXP-001/);
  assert.equal(git(repo, "branch", "--list", "feat/exp-001").trim(), "");
  assert.equal(
    fs.existsSync(path.join(path.dirname(repo), `wt-${path.basename(repo)}-exp-001`)),
    false,
  );
  const worktrees = git(repo, "worktree", "list", "--porcelain");
  assert.equal((worktrees.match(/^worktree /gm) ?? []).length, 1);
});
