#!/usr/bin/env python3
"""Continuous competitor-discovery-to-ship loop for MediaDesk."""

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
    "discovery_helpers", Path(__file__).with_name("discovery-helpers.py")
)
helpers = importlib.util.module_from_spec(_spec)
assert _spec.loader is not None
_spec.loader.exec_module(helpers)

DISCOVER_TOOLS = "WebSearch,WebFetch,Read,Grep,Glob"
REVIEW_TOOLS = "Read,Grep,Glob,Bash(git diff*),Bash(git status),Bash(git log*)"
WORKER_TOOLS = (
    "Read,Edit,Write,Grep,Glob,Bash(npm *),Bash(npx *),Bash(node *),Bash(./scripts/*),"
    "Bash(python3 *),Bash(git add*),Bash(git commit*),Bash(git status*),Bash(git diff*),"
    "Bash(git log*),Bash(git mv*),Bash(mkdir*),Bash(ls*),Bash(wc*),Bash(cat*),Bash(cp*)"
)
DISCOVER_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"}, "category": {"type": "string"},
        "competitor_source": {"type": "string"}, "source_url": {"type": "string"},
        "description": {"type": "string"},
        "e2e_checks": {"type": "array", "items": {"type": "string"}},
        "ui_touchpoints": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "category", "competitor_source", "source_url",
                 "description", "e2e_checks", "ui_touchpoints"],
}
Result = namedtuple("Result", "rc out")

def log(root: Path, message: str, dry: bool) -> None:
    print(f"[discovery] {message}", flush=True)
    if not dry:
        path = root / ".ai" / "runs" / "discovery-loop.log"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(f"{helpers.now_iso()} {message}\n")

def run(cmd: list[str], cwd: Path, timeout: float | None = None) -> Result:
    try:
        proc = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=timeout)
        return Result(proc.returncode, (proc.stdout or "") + (proc.stderr or ""))
    except subprocess.TimeoutExpired as error:
        out = error.stdout or ""
        out = out.decode("utf-8", "ignore") if isinstance(out, bytes) else out
        return Result(124, f"TIMEOUT after {timeout}s\n{out}")
    except OSError as error:
        return Result(127, str(error))

def git(root: Path, *args: str) -> Result:
    return run(["git", "-C", str(root), *args], cwd=root)

def discover_prompt(root: Path, exp_id: str, category: dict) -> str:
    features, ledger = helpers.load_features(root), helpers.load_ledger(root)
    ids = "\n".join(f"- {f['id']}: {f.get('title', '')}" for f in features)
    recent = "\n".join(
        f"- {e.get('id')} [{e.get('status', 'tracked')}] {e.get('title', '')}"
        for e in ledger[-30:]
    ) or "- (empty)"
    return helpers.read_prompt(root, "discover.md") + "\n\n" + (
        f"## Cycle Assignment\n\n- Next feature id: `{exp_id}`\n"
        f"- Rotating category: `{category['key']}` — {category['label']}\n"
        f"- Products to study: {category['products']}\n\n"
        f"## Existing Features (never duplicate)\n{ids}\n\n"
        f"## Discovery Ledger (never duplicate)\n{recent}"
    )

def worker_prompt(worktree: Path, feature: dict, extra: str = "") -> str:
    reminders = (
        f"## Autonomous Discovery Reminders\n\nImplement only `{feature['id']}`. Obey AGENTS.md "
        "and .ai/PROJECT.md: stringers Craft Floor (design-tokens.css only, no raw hex/rgb, no "
        "nested cards, vector icons, no emoji), <= 400 source / <= 500 test lines, no stubs or "
        "silent catches, strict Draft-First, loopback-only servers, no electron in packages/core.\n\n"
        "Write unit tests plus a real Electron Playwright E2E assertion for user-visible work. "
        "Run `./scripts/verify.sh` after your final edit; only when it exits 0 set `passes: true` "
        "and `verified_by` on this feature, append one line to .ai/progress.txt, and commit."
    )
    return "\n\n".join([
        helpers.read_prompt(worktree, "worker.md"),
        "## Assigned Feature JSON\n```json\n" + json.dumps(feature, indent=2, ensure_ascii=False) + "\n```",
        reminders, extra or "Proceed with the implementation now.",
    ])

def review_prompt(worktree: Path, feature: dict, base: str, findings: str = "") -> str:
    extra = f"\n## Prior Reviewer Findings\n{findings}\n" if findings else ""
    return "\n\n".join([
        helpers.read_prompt(worktree, "reviewer.md"),
        f"## Audit Target\n`git diff {base}...HEAD` for `{feature['id']}` — {feature.get('title', '')}",
        extra, "End with exactly `VERDICT: PASS` or `VERDICT: REJECT`.",
    ])

def run_claude(prompt: str, tools: str, budget: float, cwd: Path, root: Path, label: str,
               timeout: float = 3600, accept_edits: bool = False,
               json_schema: dict | None = None) -> Result:
    cmd = [os.environ.get("DISCOVERY_CLAUDE_BIN", "claude"), "-p", prompt,
           "--max-budget-usd", str(budget), "--allowedTools", tools]
    if accept_edits:
        cmd += ["--permission-mode", "acceptEdits"]
    if json_schema is not None:
        cmd += ["--output-format", "json", "--json-schema", json.dumps(json_schema)]
    log(root, f"running {label} (budget ${budget})", False)
    result = run(cmd, cwd, timeout)
    log(root, f"{label} exited {result.rc}\n{helpers.tail(result.out, 20)}", False)
    return result

def verify(worktree: Path) -> Result:
    return run(["./scripts/verify.sh"], cwd=worktree, timeout=5400)

def persist(root: Path, entry: dict, section: str, message: str, push_base: str | None) -> None:
    helpers.append_ledger(root, entry)
    report = root / ".ai" / "discovery-report.md"
    with report.open("a", encoding="utf-8") as handle:
        if report.stat().st_size == 0:
            handle.write("# MediaDesk Continuous Discovery Report\n")
        handle.write("\n" + section.rstrip() + "\n")
    added = git(root, "add", ".ai/discovery-ledger.jsonl", ".ai/discovery-report.md")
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

def commit_pending(root: Path, worktree: Path, exp_id: str, label: str) -> str | None:
    status = git(worktree, "status", "--porcelain", "--untracked-files=all")
    if status.rc != 0:
        return f"git status failed: {status.out[-500:]}"
    if not status.out.strip():
        return None
    added = git(worktree, "add", "--all")
    if added.rc != 0:
        return f"git add --all failed: {added.out[-500:]}"
    committed = git(worktree, "commit", "-m",
                    f"chore(discovery): commit {label} output for {exp_id}")
    if committed.rc != 0:
        return f"git commit failed: {committed.out[-500:]}"
    log(root, f"committed pending {label} output for {exp_id}", False)
    return None

def ship_ready_problem(worktree: Path, exp_id: str, base: str) -> str | None:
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
    if commits < 2:
        return (f"{exp_id} needs its propose commit plus >=1 implementation commit beyond "
                f"{base}; found {count.out.strip() or 'none'}")
    path = worktree / ".ai" / "features.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        return f"cannot read {path}: {error}"
    entry = next((f for f in data.get("features", []) if f.get("id") == exp_id), None)
    if entry is None:
        return f"{exp_id} is missing from .ai/features.json"
    if entry.get("passes") is not True:
        return f"{exp_id} has not flipped passes:true in .ai/features.json"
    return None

def record_success(root: Path, base: str, exp_id: str, proposal: dict, sha: str,
                   duration: int, tests: int, no_push: bool) -> None:
    entry = {
        "id": exp_id, "status": "merged", "title": proposal["title"],
        "category": proposal["category"], "competitor_source": proposal["competitor_source"],
        "source_url": proposal["source_url"], "commit": sha, "duration_seconds": duration,
        "summary": proposal["description"], "tests": tests, "timestamp": helpers.now_iso(),
        "branch": f"feat/{exp_id.lower()}",
    }
    persist(root, entry, (
        f"## {exp_id} — {proposal['title']}\n- Date: {entry['timestamp']}\n"
        f"- Category: {proposal['category']}\n"
        f"- Competitor: {proposal['competitor_source']} ({proposal['source_url']})\n"
        f"- Commit: `{sha}`\n- Duration: {duration}s\n- Tests: {tests}\n"
        f"- Summary: {proposal['description']}"
    ), f"chore(discovery): record {exp_id} merge", None if no_push else base)

def record_failure(root: Path, exp_id: str, proposal: dict | None, reason: str,
                   duration: int) -> None:
    title = proposal.get("title", "(no proposal)") if proposal else "(discovery failed)"
    entry = {
        "id": exp_id, "status": "quarantined", "title": title,
        "category": proposal.get("category") if proposal else None,
        "source_url": proposal.get("source_url") if proposal else None,
        "reason": reason[:2000], "duration_seconds": duration,
        "timestamp": helpers.now_iso(), "branch": f"feat/{exp_id.lower()}",
    }
    log(root, f"quarantined {exp_id}: {reason.splitlines()[0][:300] if reason else 'unknown'}", False)
    persist(root, entry, (
        f"## {exp_id} — QUARANTINED — {title}\n- Date: {entry['timestamp']}\n"
        f"- Duration: {duration}s\n- Reason: {reason.strip()[:1500]}"
    ), f"chore(discovery): quarantine {exp_id}", None)

def run_cycle(args: argparse.Namespace, root: Path, base: str, exp_id: str,
              category: dict) -> bool:
    start, proposal, worktree = time.monotonic(), None, None
    slug = exp_id.lower()

    def fail(reason: str, prop: dict | None = None) -> bool:
        record_failure(root, exp_id, prop if prop is not None else proposal, reason,
                       round(time.monotonic() - start))
        if worktree is not None:
            helpers.cleanup_worktree(root, slug)
        return False

    if args.dry_run:
        log(root, f"DRY-RUN cycle {exp_id}: category={category['key']} "
                  f"worktree={helpers.worktree_path(root, slug)}", True)
        return True
    try:
        discover = run_claude(discover_prompt(root, exp_id, category), DISCOVER_TOOLS,
                              args.discover_budget_usd, root, root, "Discover Agent",
                              timeout=1800, json_schema=DISCOVER_SCHEMA)
        if discover.rc != 0:
            return fail(f"discover agent failed: {discover.out[-1500:]}")
        try:
            proposal = helpers.parse_claude_json(discover.out)
        except ValueError as error:
            return fail(f"unparseable discover output: {error}")
        errors = helpers.validate_proposal(proposal, helpers.load_features(root),
                                           helpers.load_ledger(root))
        if proposal.get("category") not in {item["key"] for item in helpers.CATEGORIES}:
            errors.append("category is not one of the rotating category keys")
        if errors:
            return fail("; ".join(errors), proposal)

        feature = {"id": exp_id, **proposal, "passes": False}
        worktree = helpers.create_worktree(root, slug, base)
        if worktree is None:
            return fail(f"failed to create worktree {slug}", proposal)
        helpers.clone_node_modules(root, worktree)
        if not helpers.add_feature(worktree, exp_id, proposal):
            return fail("failed to commit feature proposal", proposal)

        run_claude(worker_prompt(worktree, feature), WORKER_TOOLS, args.worker_budget_usd,
                   worktree, root, "Worker", timeout=10800, accept_edits=True)
        pending = commit_pending(root, worktree, exp_id, "worker")
        if pending:
            return fail(pending, proposal)
        verified = verify(worktree)
        if verified.rc != 0:
            heal = ("Your verifier failed. Fix the root cause without weakening tests or the "
                    f"contract, then run ./scripts/verify.sh until it exits 0.\n\n{helpers.tail(verified.out, 80)}")
            run_claude(worker_prompt(worktree, feature, heal), WORKER_TOOLS,
                       args.worker_budget_usd, worktree, root, "Self-heal",
                       timeout=7200, accept_edits=True)
            pending = commit_pending(root, worktree, exp_id, "self-heal")
            if pending:
                return fail(pending, proposal)
            verified = verify(worktree)
        if verified.rc != 0:
            return fail(f"verify failed after self-heal\n{helpers.tail(verified.out, 80)}", proposal)
        problem = ship_ready_problem(worktree, exp_id, base)
        if problem:
            return fail(problem, proposal)

        tests = helpers.parse_test_count(verified.out)
        reviewer = run_claude(review_prompt(worktree, feature, base), REVIEW_TOOLS,
                              args.review_budget_usd, worktree, root, "Reviewer", timeout=1800)
        verdict = helpers.parse_verdict(reviewer.out)
        if verdict != "PASS":
            findings = reviewer.out[-4000:]
            fix = ("An independent reviewer rejected this branch. Address every finding, keep "
                   f"all gates green, then run ./scripts/verify.sh.\n\n{findings}")
            run_claude(worker_prompt(worktree, feature, fix), WORKER_TOOLS,
                       args.worker_budget_usd, worktree, root, "Remediation",
                       timeout=7200, accept_edits=True)
            pending = commit_pending(root, worktree, exp_id, "remediation")
            if pending:
                return fail(pending, proposal)
            verified = verify(worktree)
            if verified.rc == 0:
                problem = ship_ready_problem(worktree, exp_id, base)
                if problem:
                    return fail(problem, proposal)
                reviewer = run_claude(review_prompt(worktree, feature, base, findings),
                                      REVIEW_TOOLS, args.review_budget_usd, worktree, root,
                                      "Reviewer (recheck)", timeout=1800)
                verdict = helpers.parse_verdict(reviewer.out)
        if verified.rc != 0 or verdict != "PASS":
            return fail(f"final verdict={verdict or 'NONE'}, verify rc={verified.rc}\n"
                        f"{helpers.tail(verified.out, 40)}", proposal)
        problem = ship_ready_problem(worktree, exp_id, base)
        if problem:
            return fail(problem, proposal)

        merge = git(root, "merge", "--ff-only", f"feat/{slug}")
        if merge.rc != 0:
            return fail(f"ff-only merge failed: {merge.out[-1000:]}", proposal)
        record_success(root, base, exp_id, proposal,
                       git(root, "rev-parse", "--short", "HEAD").out.strip(),
                       round(time.monotonic() - start), tests, args.no_push)
        helpers.cleanup_worktree(root, slug)
        return True
    except Exception as error:  # noqa: BLE001 - unexpected faults quarantine the cycle
        return fail(f"unexpected loop error: {error!r}")

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=float, default=8.0)
    parser.add_argument("--max-cycles", type=int, default=0)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--worker-budget-usd", type=float, default=12.0)
    parser.add_argument("--discover-budget-usd", type=float, default=2.0)
    parser.add_argument("--review-budget-usd", type=float, default=5.0)
    parser.add_argument("--no-push", action="store_true")
    parser.add_argument("--base", default=os.environ.get("DISCOVERY_BASE_BRANCH"))
    parser.add_argument("--repo", default=None)
    args = parser.parse_args(argv)
    if args.dry_run and args.max_cycles == 0:
        args.max_cycles = 1
    root = Path(args.repo).expanduser().resolve() if args.repo else helpers.default_repo()
    dry, start = args.dry_run, time.monotonic()
    base, completed, hard_streak, soft_streak = helpers.resolve_base(root, args.base), 0, 0, 0
    while True:
        elapsed = time.monotonic() - start
        if (root / ".ai" / "STOP_DISCOVERY").exists():
            log(root, "clean stop: .ai/STOP_DISCOVERY present", dry)
            return 0
        if elapsed >= args.hours * 3600:
            log(root, f"clean stop: time budget exhausted ({elapsed:.0f}s)", dry)
            return 0
        if args.max_cycles > 0 and completed >= args.max_cycles:
            log(root, f"clean stop: reached --max-cycles {args.max_cycles}", dry)
            return 0
        if not dry:
            current = git(root, "rev-parse", "--abbrev-ref", "HEAD").out.strip()
            if current != base:
                log(root, f"BLOCKED: run on base '{base}', currently '{current}'", dry)
                return 2
        exp_id = helpers.next_exp_id(helpers.load_features(root), helpers.load_ledger(root))
        index, category = helpers.category_for(completed)
        log(root, f"cycle {completed + 1}: {exp_id} [{index}] {category['key']}", dry)
        try:
            success = run_cycle(args, root, base, exp_id, category)
        except RuntimeError as error:
            log(root, f"FATAL: {error}", dry)
            return 2
        completed += 1
        if success:
            hard_streak = soft_streak = 0
            continue
        hard_streak += 1
        soft_streak += 1
        if soft_streak >= 3:
            if dry:
                log(root, "DRY-RUN circuit breaker: would sleep 300s", dry)
            else:
                log(root, "circuit breaker: 3 consecutive failures, sleeping 300s", dry)
                time.sleep(300)
            soft_streak = 0
        if hard_streak >= 5:
            log(root, f"exiting: {hard_streak} consecutive failures; human review required", dry)
            return 2

if __name__ == "__main__":
    sys.exit(main())
