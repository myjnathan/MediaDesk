#!/usr/bin/env python3
"""MediaDesk Harness loop orchestrator backed by .ai/PROJECT.md and .ai/features.json."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
PROJECT_DOC = ROOT / ".ai" / "PROJECT.md"
FEATURES_FILE = ROOT / ".ai" / "features.json"
PROGRESS_FILE = ROOT / ".ai" / "progress.txt"
BASELINE_FILE = ROOT / ".ai" / "loc-baseline.json"
PROMPTS_DIR = ROOT / ".ai" / "prompts"


def is_project_approved() -> bool:
    if not PROJECT_DOC.is_file():
        return False
    text = PROJECT_DOC.read_text(encoding="utf-8")
    return bool(re.search(r"^\s*[-*]?\s*Status:\s*approved\b", text, re.IGNORECASE | re.MULTILINE))


def load_features() -> list[dict]:
    if not FEATURES_FILE.is_file():
        raise FileNotFoundError(f"Missing {FEATURES_FILE}")
    data = json.loads(FEATURES_FILE.read_text(encoding="utf-8"))
    return data.get("features", [])


def load_ratchet_caps() -> dict[str, int]:
    if not BASELINE_FILE.is_file():
        return {}
    return json.loads(BASELINE_FILE.read_text(encoding="utf-8")).get("ratchet_caps", {})


def find_unblocked(features: list[dict], target_id: str | None = None) -> list[dict]:
    passed_ids = {f["id"] for f in features if f.get("passes") is True}
    candidates = []
    for item in features:
        if item.get("passes") is True:
            continue
        if target_id and item.get("id") != target_id:
            continue
        if all(dep in passed_ids for dep in item.get("depends_on", [])):
            candidates.append(item)
    return candidates


def find_loc_violations(max_src: int = 400, max_test: int = 500) -> tuple[list[str], list[str]]:
    caps = load_ratchet_caps()
    skip = {".git", "node_modules", "dist", "release", "build", "target", ".venv", "venv", "vendor", "__pycache__", ".ai"}
    exts = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".rs"}
    breaches: list[str] = []
    debt: list[str] = []
    for cur_root, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in skip and not d.startswith(".")]
        for name in files:
            path = Path(cur_root) / name
            if path.suffix not in exts:
                continue
            rel = path.relative_to(ROOT).as_posix()
            if rel.startswith("tests/fixtures/"):
                continue
            lines = len(path.read_text(encoding="utf-8", errors="ignore").splitlines())
            lower = rel.lower()
            is_test = "/test" in lower or lower.startswith("tests/") or ".test." in lower or ".spec." in lower
            limit = max_test if is_test else max_src
            cap = caps.get(rel, limit)
            if lines > cap:
                breaches.append(f"{rel} ({lines} > cap {cap})")
            if lines > limit:
                debt.append(f"{rel} ({lines}/{limit})")
    return sorted(breaches), sorted(debt)


def build_prompt(role: str, feature: dict | None, note_items: list[str]) -> str:
    template = (PROMPTS_DIR / f"{role}.md").read_text(encoding="utf-8")
    tail = "\n".join(PROGRESS_FILE.read_text(encoding="utf-8").splitlines()[-10:]) if PROGRESS_FILE.is_file() else ""
    parts = [template, "\n## Current Runtime State"]
    if note_items:
        parts.append("Files exceeding target/cap:\n- " + "\n- ".join(note_items))
    if feature:
        parts.append("Assigned Feature JSON:\n```json\n" + json.dumps(feature, indent=2, ensure_ascii=False) + "\n```")
    if tail:
        parts.append("Recent .ai/progress.txt:\n```text\n" + tail + "\n```")
    return "\n\n".join(parts)


def cmd_status(_args: argparse.Namespace) -> int:
    features = load_features()
    total = len(features)
    passed = sum(1 for f in features if f.get("passes") is True)
    unblocked = find_unblocked(features)
    breaches, debt = find_loc_violations()
    print(f"PROJECT.md approved: {is_project_approved()}")
    print(f"Features:            {passed}/{total} passed")
    print(f"Next unblocked:      {unblocked[0]['id'] + ' - ' + unblocked[0]['title'] if unblocked else 'NONE'}")
    print(f"Ratchet breaches:    {len(breaches)}")
    print(f"Legacy LOC debt:     {len(debt)} files > target")
    for item in debt:
        print(f"  - {item}")
    return 0


def cmd_next(_args: argparse.Namespace) -> int:
    unblocked = find_unblocked(load_features())
    print(json.dumps(unblocked[0], indent=2, ensure_ascii=False) if unblocked else "NONE")
    return 0


def run_claude(prompt: str, *, read_only: bool, dry_run: bool) -> int:
    cmd = ["claude", "-p", prompt, "--max-budget-usd", os.environ.get("AI_LOOP_BUDGET_USD", "12")]
    if read_only:
        cmd.extend(["--strict-mcp-config", "--tools", "Read,Grep,Glob,Bash", "--allowedTools", "Read,Grep,Glob,Bash(git diff*),Bash(git status),Bash(git log*)"])
    else:
        cmd.extend([
            "--permission-mode", "acceptEdits",
            "--allowedTools",
            "Read,Edit,Write,Grep,Glob,Bash(npm *),Bash(npx *),Bash(node *),Bash(./scripts/*),"
            "Bash(python3 scripts/ai-loop.py *),Bash(git add*),Bash(git commit*),Bash(git status*),"
            "Bash(git diff*),Bash(git log*),Bash(git mv*),Bash(mkdir*),Bash(ls*),Bash(wc*)",
        ])
    if dry_run:
        mode = "READ-ONLY REVIEWER" if read_only else "STATELESS WORKER"
        print(f"[DRY-RUN] Would run {mode}: claude -p <{len(prompt)} chars>")
        return 0
    env = os.environ.copy()
    env.setdefault("CLAUDE_CODE_MAX_OUTPUT_TOKENS", "128000")
    cmd.extend(["--output-format", "json"])
    remaining = float(cmd[4])
    for attempt in range(3):
        if remaining <= 0 or (ROOT / ".ai" / "PAUSE").exists():
            return 2
        cmd[4] = str(remaining)
        proc = subprocess.run(cmd, cwd=ROOT, env=env, text=True, capture_output=True)
        try:
            result = json.loads(proc.stdout)
        except ValueError:
            return 2
        if not isinstance(result, dict):
            return 2
        output = str(result.get("result", "")).strip()
        capped = (result.get("stop_reason") == "max_tokens" or
                  (result.get("is_error") is True and "output token maximum" in output))
        if capped and not read_only and attempt < 2:
            cost = result.get("total_cost_usd")
            if not isinstance(cost, (int, float)) or not 0 <= cost < remaining:
                return 2
            remaining -= cost
            cmd[2] = prompt + "\nResume from saved artifacts. Complete only missing work. Never replay external writes."
            print("Output truncated. Continuing within the remaining budget.", file=sys.stderr)
            continue
        if capped or proc.returncode or result.get("is_error") is not False:
            print("Claude invocation failed. Preserve artifacts for inspection.", file=sys.stderr)
            return 2
        if read_only:
            print(output)
            return 0 if output == "VERDICT: PASS" else 1
        return 0  # Only verification and independent review can accept the work.
    return 2


def cmd_run(args: argparse.Namespace) -> int:
    if not is_project_approved():
        print("BLOCKED: .ai/PROJECT.md is not marked 'Status: approved'. Review & approve Gate 0 first.", file=sys.stderr)
        return 2
    if not args.allow_dirty and (ROOT / ".git").exists():
        dirty = subprocess.check_output(["git", "-C", str(ROOT), "status", "--porcelain"], text=True).strip()
        if dirty:
            print("BLOCKED: working tree has uncommitted changes (commit, stash, or pass --allow-dirty).", file=sys.stderr)
            return 2

    for shift in range(1, args.max_shifts + 1):
        breaches, _ = find_loc_violations()
        if args.gc or breaches:
            print(f"=== Shift {shift}: Architectural GC ===")
            rc = run_claude(build_prompt("gc", None, breaches), read_only=False, dry_run=args.dry_run)
            if rc != 0 or args.gc or args.dry_run:
                return rc
            continue

        unblocked = find_unblocked(load_features(), args.feature)
        if not unblocked:
            print("No remaining unblocked features.")
            return 0
        target = unblocked[0]
        print(f"=== Shift {shift}: {target['id']} — {target['title']} ===")
        rc = run_claude(build_prompt("worker", target, []), read_only=False, dry_run=args.dry_run)
        if rc != 0:
            return rc
        if not args.dry_run:
            if subprocess.run(["./scripts/verify.sh"], cwd=ROOT, check=False).returncode != 0:
                return 1
            if run_claude(build_prompt("reviewer", target, []), read_only=True, dry_run=False) != 0:
                return 1
        else:
            run_claude(build_prompt("reviewer", target, []), read_only=True, dry_run=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status", help="Show North Star approval, progress, and LOC debt status")
    sub.add_parser("next", help="Print next unblocked feature JSON")
    p_run = sub.add_parser("run", help="Run stateless worker or GC shift(s)")
    p_run.add_argument("--feature", help="Target a specific unblocked feature ID")
    p_run.add_argument("--gc", action="store_true", help="Run Architectural GC shift")
    p_run.add_argument("--max-shifts", type=int, default=1, help="Max shifts per run (default: 1)")
    p_run.add_argument("--allow-dirty", action="store_true", help="Allow running with dirty git tree")
    p_run.add_argument("--dry-run", action="store_true", help="Print planned action without calling claude")
    args = parser.parse_args(argv)
    return {"status": cmd_status, "next": cmd_next, "run": cmd_run}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
