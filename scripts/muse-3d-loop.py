#!/usr/bin/env python3
"""Continuous autonomous Muse 3D workflow for MediaDesk."""

from __future__ import annotations

import argparse
from collections import namedtuple
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import time

_spec = importlib.util.spec_from_file_location(
    "muse_3d_helpers", Path(__file__).with_name("muse-3d-helpers.py")
)
helpers = importlib.util.module_from_spec(_spec)
assert _spec.loader is not None
_spec.loader.exec_module(helpers)

WORKER_TOOLS = (
    "Read,Edit,Write,Grep,Glob,Bash(npm *),Bash(npx *),Bash(node *),Bash(./scripts/*),"
    "Bash(python3 *),Bash(git *),Bash(mkdir *),Bash(ls *),Bash(wc *),Bash(cat *),"
    "Bash(cp *),Bash(shasum *),Bash(openssl *)"
)
REVIEW_TOOLS = "Read,Grep,Glob,Bash(git diff*),Bash(git status),Bash(git log*)"
SPEC_REL = Path(".ai") / "specs" / "04-muse-3d-interaction.md"
MAX_VERIFY_FIXES = 3
MAX_REVIEW_REMEDIATIONS = 3
CALLS_PER_STAGE = 1 + MAX_VERIFY_FIXES + 1 + MAX_REVIEW_REMEDIATIONS

Result = namedtuple("Result", "rc out")


def log(root: Path, message: str, dry: bool) -> None:
    print(f"[muse-3d] {message}", flush=True)
    if not dry:
        path = root / ".ai" / "runs" / "muse-3d-loop.log"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(f"{helpers.now_iso()} {message}\n")


def run(cmd: list[str], cwd: Path, timeout: float | None = None) -> Result:
    try:
        proc = subprocess.run(
            cmd, cwd=str(cwd), capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
        )
        return Result(proc.returncode, (proc.stdout or "") + (proc.stderr or ""))
    except subprocess.TimeoutExpired as error:
        out = error.stdout or ""
        out = out.decode("utf-8", "replace") if isinstance(out, bytes) else out
        return Result(124, f"TIMEOUT after {timeout}s\n{out}")
    except OSError as error:
        return Result(127, str(error))


def git(root: Path, *args: str) -> Result:
    return run(["git", "-C", str(root), *args], cwd=root)


def worker_prompt(worktree: Path, feature: dict, extra: str = "") -> str:
    spec = helpers.read_optional(worktree / SPEC_REL)
    reminders = (
        f"## Autonomous Muse 3D Reminders\n\nImplement only `{feature['id']}`. Obey AGENTS.md "
        "and .ai/PROJECT.md: stringers Craft Floor (design-tokens.css only, no raw hex/rgb, no "
        "nested cards, vector icons, no emoji), <= 400 source / <= 500 test lines, no stubs or "
        "silent catches, strict Draft-First, loopback-only servers, no electron in packages/core, "
        "and no window/document in packages/core/src/muse-3d.\n\n"
        "Write unit tests plus a real Electron Playwright E2E assertion for user-visible work. "
        "Run `./scripts/verify.sh` after your final edit; only when it exits 0 set `passes: true` "
        "and `verified_by` on this feature, append one line to .ai/progress.txt, and commit."
    )
    parts = [helpers.read_prompt(worktree, "muse-worker.md")]
    if spec:
        parts.append("## Muse 3D Interaction Blueprint\n\n" + spec)
    parts.append(
        "## Assigned Feature JSON\n```json\n"
        + json.dumps(feature, indent=2, ensure_ascii=False)
        + "\n```"
    )
    parts.append(reminders)
    parts.append(extra or "Proceed with the implementation now.")
    return "\n\n".join(parts)


def review_prompt(worktree: Path, feature: dict, base: str, findings: str = "") -> str:
    extra = f"\n## Prior Reviewer Findings\n{findings}\n" if findings else ""
    return "\n\n".join([
        helpers.read_prompt(worktree, "muse-reviewer.md"),
        f"## Audit Target\n`git diff {base}...HEAD` for `{feature['id']}` — {feature.get('title', '')}",
        extra,
        "End with exactly `VERDICT: PASS` or `VERDICT: REJECT`.",
    ])


def run_claude(prompt: str, tools: str, budget: float, cwd: Path, root: Path,
               label: str, timeout: float = 3600, accept_edits: bool = False) -> Result:
    cmd = [
        os.environ.get("MUSE_CLAUDE_BIN", "claude"), "-p", prompt,
        "--max-budget-usd", str(budget), "--allowedTools", tools,
    ]
    if accept_edits:
        cmd += ["--permission-mode", "acceptEdits"]
    log(root, f"running {label} (budget ${budget})", False)
    result = run(cmd, cwd, timeout)
    log(root, f"{label} exited {result.rc}\n{helpers.tail(result.out, 20)}", False)
    return result


def verify(worktree: Path) -> Result:
    return run(["./scripts/verify.sh"], cwd=worktree, timeout=5400)


def commit_pending(root: Path, worktree: Path, feature_id: str, label: str) -> str | None:
    status = git(worktree, "status", "--porcelain", "--untracked-files=all")
    if status.rc != 0:
        return f"git status failed: {status.out[-500:]}"
    if not status.out.strip():
        return None
    added = git(worktree, "add", "--all")
    if added.rc != 0:
        return f"git add --all failed: {added.out[-500:]}"
    committed = git(worktree, "commit", "-m",
                    f"chore(muse-3d): commit {label} output for {feature_id}")
    if committed.rc != 0:
        return f"git commit failed: {committed.out[-500:]}"
    log(root, f"committed pending {label} output for {feature_id}", False)
    return None


def ship_ready_problem(worktree: Path, feature_id: str, base: str) -> str | None:
    status = git(worktree, "status", "--porcelain", "--untracked-files=all")
    if status.rc != 0:
        return f"git status failed: {status.out[-500:]}"
    if status.out.strip():
        return f"worktree tree is not clean after verify:\n{status.out.strip()[:1500]}"
    count = git(worktree, "rev-list", "--count", f"{base}..HEAD")
    try:
        commits = int(count.out.strip()) if count.rc == 0 else -1
    except ValueError:
        commits = -1
    if commits < 1:
        return f"{feature_id} needs at least one implementation commit beyond {base}"
    path = worktree / ".ai" / "features.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        return f"cannot read {path}: {error}"
    entry = next((f for f in data.get("features", []) if f.get("id") == feature_id), None)
    if entry is None:
        return f"{feature_id} is missing from .ai/features.json"
    if entry.get("passes") is not True:
        return f"{feature_id} has not flipped passes:true in .ai/features.json"
    return None


def persist(root: Path, entry: dict, section: str, message: str,
            push_base: str | None) -> None:
    helpers.append_ledger(root, entry)
    helpers.append_report(root, section)
    added = git(root, "add", ".ai/muse-3d-ledger.jsonl", ".ai/muse-3d-report.md")
    if added.rc != 0:
        raise RuntimeError(f"git add failed (rc {added.rc}): {helpers.tail(added.out, 10)}")
    staged = git(root, "diff", "--cached", "--quiet")
    if staged.rc not in (0, 1):
        raise RuntimeError(f"git diff --cached failed (rc {staged.rc}): {helpers.tail(staged.out, 10)}")
    if staged.rc == 1:
        committed = git(root, "commit", "-m", message)
        if committed.rc != 0:
            raise RuntimeError(
                f"git commit failed (rc {committed.rc}): {helpers.tail(committed.out, 10)}")
    if push_base:
        pushed = git(root, "push", "origin", push_base)
        if pushed.rc != 0:
            log(root, f"WARN push failed transiently: {helpers.tail(pushed.out, 5)}", False)


def record_success(root: Path, base: str, feature: dict, sha: str, duration: int,
                   tests: int, no_push: bool) -> None:
    entry = {
        "id": feature["id"], "status": "merged", "title": feature.get("title", ""),
        "milestone": feature.get("milestone"), "commit": sha,
        "duration_seconds": duration, "summary": feature.get("description", ""),
        "tests": tests, "timestamp": helpers.now_iso(),
        "branch": f"feat/{feature['id'].lower()}",
    }
    persist(root, entry, (
        f"## {feature['id']} — {entry['title']}\n- Date: {entry['timestamp']}\n"
        f"- Milestone: {entry.get('milestone')}\n- Commit: `{sha}`\n"
        f"- Duration: {duration}s\n- Tests: {tests}\n"
        f"- Summary: {entry['summary']}"
    ), f"chore(muse-3d): record {feature['id']} merge", None if no_push else base)


def record_failure(root: Path, feature: dict, reason: str, duration: int) -> None:
    entry = {
        "id": feature["id"], "status": "quarantined",
        "title": feature.get("title", ""), "reason": reason[:2000],
        "duration_seconds": duration, "timestamp": helpers.now_iso(),
        "branch": f"feat/{feature['id'].lower()}",
    }
    log(root, f"quarantined {feature['id']}: "
              f"{reason.splitlines()[0][:300] if reason else 'unknown'}", False)
    persist(root, entry, (
        f"## {feature['id']} — QUARANTINED — {entry['title']}\n"
        f"- Date: {entry['timestamp']}\n- Duration: {duration}s\n"
        f"- Reason: {reason.strip()[:1500]}"
    ), f"chore(muse-3d): quarantine {feature['id']}", None)


def run_cycle(args: argparse.Namespace, root: Path, base: str, feature: dict) -> bool:
    start, worktree = time.monotonic(), None
    slug = feature["id"].lower()

    def fail(reason: str) -> bool:
        record_failure(root, feature, reason, round(time.monotonic() - start))
        if worktree is not None:
            helpers.cleanup_worktree(root, slug)
        return False

    if args.dry_run:
        log(root, f"DRY-RUN cycle {feature['id']}: "
                  f"worktree={helpers.worktree_path(root, slug)}", True)
        return True
    try:
        worktree = helpers.create_worktree(root, slug, base)
        if worktree is None:
            return fail(f"failed to create worktree {slug}")
        helpers.clone_node_modules(root, worktree)

        run_claude(worker_prompt(worktree, feature), WORKER_TOOLS, args.budget,
                   worktree, root, "Worker", timeout=10800, accept_edits=True)
        pending = commit_pending(root, worktree, feature["id"], "worker")
        if pending:
            return fail(pending)

        verified = verify(worktree)
        fixes = 0
        while verified.rc != 0 and fixes < MAX_VERIFY_FIXES:
            fixes += 1
            heal = (
                f"Your verifier failed (attempt {fixes}/{MAX_VERIFY_FIXES}). Fix the root cause "
                "without weakening tests or the contract, then run ./scripts/verify.sh until it "
                f"exits 0.\n\n{helpers.tail(verified.out, 80)}"
            )
            run_claude(worker_prompt(worktree, feature, heal), WORKER_TOOLS, args.budget,
                       worktree, root, "Self-heal", timeout=7200, accept_edits=True)
            pending = commit_pending(root, worktree, feature["id"], "self-heal")
            if pending:
                return fail(pending)
            verified = verify(worktree)
        if verified.rc != 0:
            return fail(f"verify failed after {fixes} fix cycles\n"
                        f"{helpers.tail(verified.out, 80)}")
        problem = ship_ready_problem(worktree, feature["id"], base)
        if problem:
            return fail(problem)
        tests = helpers.parse_test_count(verified.out)

        reviewer = run_claude(review_prompt(worktree, feature, base), REVIEW_TOOLS,
                              args.budget, worktree, root, "Reviewer", timeout=1800)
        verdict, findings = helpers.parse_verdict(reviewer.out), reviewer.out[-4000:]
        remediation = 0
        while verdict != "PASS" and remediation < MAX_REVIEW_REMEDIATIONS:
            remediation += 1
            fix = (
                "An independent reviewer rejected this branch "
                f"(remediation {remediation}/{MAX_REVIEW_REMEDIATIONS}). Address every finding, "
                "keep all gates green, then run ./scripts/verify.sh.\n\n" + findings
            )
            run_claude(worker_prompt(worktree, feature, fix), WORKER_TOOLS, args.budget,
                       worktree, root, "Remediation", timeout=7200, accept_edits=True)
            pending = commit_pending(root, worktree, feature["id"], "remediation")
            if pending:
                return fail(pending)
            verified = verify(worktree)
            if verified.rc != 0:
                verdict, findings = "REJECT", helpers.tail(verified.out, 80)
                continue
            problem = ship_ready_problem(worktree, feature["id"], base)
            if problem:
                verdict, findings = "REJECT", problem
                continue
            reviewer = run_claude(review_prompt(worktree, feature, base, findings),
                                  REVIEW_TOOLS, args.budget, worktree, root,
                                  "Reviewer (recheck)", timeout=1800)
            verdict, findings = helpers.parse_verdict(reviewer.out), reviewer.out[-4000:]
        if verified.rc != 0 or verdict != "PASS":
            return fail(f"final verdict={verdict or 'NONE'}, verify rc={verified.rc}\n"
                        f"{helpers.tail(verified.out, 40)}")

        before = git(root, "rev-parse", "HEAD").out.strip()
        merge = git(root, "merge", "--ff-only", f"feat/{slug}")
        if merge.rc != 0:
            return fail(f"ff-only merge failed: {merge.out[-1000:]}")
        try:
            if helpers.sync_node_modules(root, before):
                log(root, "package-lock changed; ran npm ci on base for later stages", False)
        except RuntimeError as error:
            log(root, f"WARN node_modules sync failed: {error}", False)
        record_success(root, base, feature,
                       git(root, "rev-parse", "--short", "HEAD").out.strip(),
                       round(time.monotonic() - start), tests, args.no_push)
        helpers.cleanup_worktree(root, slug)
        return True
    except Exception as error:  # noqa: BLE001 - unexpected faults quarantine the cycle
        return fail(f"unexpected loop error: {error!r}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=None)
    parser.add_argument("--max-cycles", type=int, default=0)
    parser.add_argument("--hours", type=float, default=0.0)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-push", action="store_true")
    parser.add_argument("--budget", type=float, default=8.0)
    parser.add_argument("--total-budget", type=float, default=0.0)
    parser.add_argument("--max-failures", type=int, default=3)
    parser.add_argument("--base", default=None)
    args = parser.parse_args(argv)
    if args.dry_run and args.max_cycles == 0:
        args.max_cycles = 1
    root = Path(args.repo).expanduser().resolve() if args.repo else helpers.default_repo()
    dry, start = args.dry_run, time.monotonic()
    base = helpers.resolve_base(root, args.base)
    completed, failures, budget_spent = 0, 0, 0.0
    per_cycle_budget = args.budget * CALLS_PER_STAGE
    while True:
        if (root / ".ai" / "STOP_MUSE_3D").exists():
            log(root, "clean stop: .ai/STOP_MUSE_3D present", dry)
            return 0
        elapsed = time.monotonic() - start
        if args.hours > 0 and elapsed >= args.hours * 3600:
            log(root, f"clean stop: time budget exhausted ({elapsed:.0f}s)", dry)
            return 0
        if args.max_cycles > 0 and completed >= args.max_cycles:
            log(root, f"clean stop: reached --max-cycles {args.max_cycles}", dry)
            return 0
        if args.total_budget > 0 and budget_spent >= args.total_budget:
            log(root, f"clean stop: budget spent {budget_spent:.2f}/{args.total_budget:.2f} USD", dry)
            return 0
        features = helpers.load_features(root)
        remaining = helpers.remaining_count(features)
        if remaining == 0:
            log(root, "clean stop: all MUSE features complete", dry)
            return 0
        feature = helpers.next_muse_feature(features)
        if feature is None:
            log(root, "BLOCKED: no unblocked incomplete MUSE feature", dry)
            return 2
        if not dry:
            current = git(root, "rev-parse", "--abbrev-ref", "HEAD").out.strip()
            if current != base:
                log(root, f"BLOCKED: run on base '{base}', currently '{current}'", dry)
                return 2
        if args.total_budget > 0 and budget_spent + per_cycle_budget > args.total_budget:
            log(root, f"clean stop: budget limit would be exceeded "
                      f"({budget_spent:.2f}/{args.total_budget:.2f} USD)", dry)
            return 0
        log(root, f"cycle {completed + 1}: {feature['id']} ({remaining} MUSE remaining)", dry)
        try:
            success = run_cycle(args, root, base, feature)
        except RuntimeError as error:
            log(root, f"FATAL: {error}", dry)
            return 2
        budget_spent += per_cycle_budget
        completed += 1
        if success:
            failures = 0
            continue
        failures += 1
        if failures >= args.max_failures:
            log(root, f"exiting: {failures} consecutive failures; human review required", dry)
            return 2


if __name__ == "__main__":
    sys.exit(main())
