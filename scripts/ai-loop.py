#!/usr/bin/env python3
"""Blueprint Multi-Claude-Code Orchestrator (SDD + Worktree + Ralph Loop + Independent Review)."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time


TZ_CN = timezone(timedelta(hours=8))
PAI_ROOT = Path("/Users/beansmac/PAI")

REVIEW_SCHEMA = json.dumps(
    {
        "type": "object",
        "properties": {
            "approved": {"type": "boolean"},
            "blockers": {"type": "array", "items": {"type": "string"}},
            "warnings": {"type": "array", "items": {"type": "string"}},
            "summary": {"type": "string"},
        },
        "required": ["approved", "blockers", "warnings", "summary"],
        "additionalProperties": False,
    }
)


@dataclass(frozen=True)
class Workstream:
    slug: str
    title: str
    goal: str
    scope_notes: str


DEFAULT_WORKSTREAMS: tuple[Workstream, ...] = (
    Workstream(
        slug="adapters-and-briefing",
        title="8平台适配器、本地快照存储与每日AI简报引擎",
        goal=(
            "Implement concrete TypeScript modules under apps/desktop/src/adapters/ for all 8 platforms "
            "(douyin, xiaohongshu, wechat-mp, wechat-channels, woshipm, sspai, uisdc, x) with unified "
            "BasePlatformAdapter, Electron BrowserWindow login metadata, deterministic fixture parsers, "
            "local snapshot store (apps/desktop/src/core/snapshot-store.ts), and BYOK Daily AI Briefing engine "
            "(apps/desktop/src/core/briefing-engine.ts) with full node:test coverage."
        ),
        scope_notes=(
            "STRICT BOUNDARY: files under apps/desktop/src/adapters/* MUST NEVER import or reference 'billing' "
            "(enforced by scripts/check-erasable.mjs). Keep all TypeScript syntax erasable for Node 24 native execution "
            "(no enum, no constructor parameter properties, use .ts import extensions). Preserve existing tests."
        ),
    ),
    Workstream(
        slug="billing-and-open-api",
        title="商业化License后端、API Key管理、MCP网关与Webhook",
        goal=(
            "Extend apps/desktop/src/billing/, apps/desktop/src/api-server/local-api.ts, and "
            "apps/license-server/src/server.ts to support: "
            "(1) API Key CRUD endpoints (POST/GET masked/DELETE) on 127.0.0.1 local-api; "
            "(2) POST /v1/sync endpoint reserving quota with rollback on adapter failure; "
            "(3) POST /mcp JSON-RPC 2.0 endpoint exposing list_platforms, get_account_metrics, generate_daily_briefing "
            "behind Bearer API key auth and quota ledger; "
            "(4) HMAC-SHA256 signed Webhook dispatcher; "
            "(5) license-server endpoints POST /v1/licenses/issue, POST /v1/webhooks/payment (idempotent activation), "
            "and POST /v1/licenses/verify. Add comprehensive node:test integration tests."
        ),
        scope_notes=(
            "API keys must be stored as SHA-256 hashes (prefix + hash only). Never log raw cookies, API keys, or secrets. "
            "Keep all TypeScript syntax erasable for Node 24 native execution."
        ),
    ),
    Workstream(
        slug="electron-desktop-app",
        title="独立Electron桌面客户端主进程、Preload桥接与UI面板",
        goal=(
            "Complete the standalone Electron desktop client under apps/desktop/src/main/index.ts, "
            "apps/desktop/src/preload/index.ts, and apps/desktop/src/renderer/ (index.html, styles.css, app.mjs): "
            "(1) Electron BrowserWindow launcher with contextIsolation: true, nodeIntegration: false, sandbox: true, "
            "plus dynamic import('electron') so pure Node unit tests run without Electron binary/display; "
            "(2) Typed IPC router (createIpcHandlers) connecting platforms list/sync, LocalCredentialVault, "
            "BriefingEngine, QuotaLedger/license activation, and ApiKeyStore; "
            "(3) Clean desktop UI for the 8 creator platforms, QR login trigger, daily AI briefing, billing/quota status, "
            "BYOK LLM config, and local Open API/MCP key management; "
            "(4) Headless unit tests (tests/electron-ipc.test.ts) validating IPC handlers, preload contract, and renderer assets."
        ),
        scope_notes=(
            "Ensure importing apps/desktop/src/main/index.ts inside node --test works without crashing when Electron GUI "
            "is unavailable (guard app.whenReady / BrowserWindow with lazy or optional Electron import). "
            "Keep all TypeScript syntax erasable for Node 24 native execution."
        ),
    ),
)


def run_cmd(
    cmd: list[str],
    *,
    cwd: Path,
    check: bool = True,
    capture: bool = True,
) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(cmd, cwd=str(cwd), stdin=subprocess.DEVNULL, text=True, capture_output=capture)
    if check and proc.returncode != 0:
        detail = (proc.stderr or "") + "\n" + (proc.stdout or "")
        raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(cmd)}\n{detail.strip()}")
    return proc


def parse_claude_json(stdout: str) -> dict:
    for line in reversed(stdout.splitlines()):
        stripped = line.strip()
        if stripped.startswith("{") and stripped.endswith("}"):
            try:
                return json.loads(stripped)
            except json.JSONDecodeError:
                continue
    return {"raw_stdout": stdout}


def invoke_claude(
    *,
    role_name: str,
    cwd: Path,
    prompt: str,
    log_path: Path,
    budget_usd: float,
    read_only: bool = False,
    json_schema: str | None = None,
    resume_session: str | None = None,
    model: str | None = None,
    dry_run: bool = False,
) -> dict:
    cmd = [
        "claude",
        "-p",
        "--output-format",
        "json",
        "--permission-mode",
        "bypassPermissions",
        "--max-budget-usd",
        f"{budget_usd:.2f}",
        "--name",
        role_name,
    ]
    if PAI_ROOT.is_dir():
        cmd.extend(["--add-dir", str(PAI_ROOT)])
    if model:
        cmd.extend(["--model", model])
    if read_only:
        cmd.extend(["--no-session-persistence", "--tools", "Read,Glob,Grep,Bash", "--disallowedTools", "Edit,Write,NotebookEdit"])
    if json_schema:
        cmd.extend(["--json-schema", json_schema])
    if resume_session:
        cmd.extend(["--resume", resume_session])

    cmd.extend(["--", prompt])

    print(f"\n>>> [{role_name}] cwd={cwd.name} budget=${budget_usd:.2f} read_only={read_only}")
    if dry_run:
        log_path.write_text(json.dumps({"dry_run": True, "cmd": cmd}, indent=2, ensure_ascii=False), encoding="utf-8")
        if json_schema:
            return {"structured_output": {"approved": True, "blockers": [], "warnings": [], "summary": "dry-run"}}
        return {"subtype": "success", "session_id": "dry-run", "result": "dry-run"}

    started = time.time()
    proc = subprocess.run(cmd, cwd=str(cwd), stdin=subprocess.DEVNULL, text=True, capture_output=True, timeout=600)
    elapsed = time.time() - started
    payload = parse_claude_json(proc.stdout)
    log_record = {
        "role": role_name,
        "cwd": str(cwd),
        "returncode": proc.returncode,
        "elapsed_sec": round(elapsed, 2),
        "payload": payload,
        "stderr": proc.stderr,
    }
    log_path.write_text(json.dumps(log_record, indent=2, ensure_ascii=False), encoding="utf-8")

    cost = payload.get("total_cost_usd")
    subtype = payload.get("subtype", "unknown")
    print(f"<<< [{role_name}] rc={proc.returncode} subtype={subtype} elapsed={elapsed:.1f}s cost={cost}")

    if proc.returncode != 0 and subtype not in ("success",):
        raise RuntimeError(f"Claude role '{role_name}' failed: rc={proc.returncode}, subtype={subtype}, log={log_path}")
    return payload


def run_verify(cwd: Path, log_path: Path, *, dry_run: bool = False) -> tuple[bool, str]:
    if dry_run:
        log_path.write_text("[DRY-RUN] ./scripts/verify.sh skipped\n", encoding="utf-8")
        return True, "[DRY-RUN] ALL VERIFY CHECKS PASSED."
    proc = subprocess.run(["./scripts/verify.sh"], cwd=str(cwd), stdin=subprocess.DEVNULL, text=True, capture_output=True)
    output = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    log_path.write_text(output, encoding="utf-8")
    return proc.returncode == 0, output


def ensure_worktree(repo_root: Path, slug: str, *, dry_run: bool) -> Path:
    wt_path = repo_root.parent / f"wt-{repo_root.name}-{slug}"
    if dry_run:
        return wt_path
    if wt_path.is_dir():
        print(f"[worktree] reusing existing worktree: {wt_path}")
        return wt_path
    pai_wt = shutil.which("pai-wt") or str(PAI_ROOT / "bin" / "pai-wt")
    branch_exists = subprocess.run(
        ["git", "-C", str(repo_root), "show-ref", "--verify", "--quiet", f"refs/heads/feat/{slug}"]
    ).returncode == 0
    cmd = [pai_wt, "new", slug, "--repo", str(repo_root)]
    if branch_exists:
        cmd.append("--existing")
    run_cmd(cmd, cwd=repo_root, capture=False)
    return wt_path


def cleanup_worktree(repo_root: Path, slug: str, *, dry_run: bool) -> None:
    if dry_run:
        return
    pai_wt = shutil.which("pai-wt") or str(PAI_ROOT / "bin" / "pai-wt")
    run_cmd([pai_wt, "rm", slug, "--repo", str(repo_root), "--delete-branch"], cwd=repo_root, capture=False)


def already_merged(repo_root: Path, slug: str) -> bool:
    marker_file = repo_root / ".ai" / "runs" / "completed.json"
    if not marker_file.is_file():
        return False
    try:
        data = json.loads(marker_file.read_text(encoding="utf-8"))
        return slug in data.get("completed", [])
    except Exception:
        return False


def mark_completed(repo_root: Path, slug: str, summary: dict) -> None:
    marker_file = repo_root / ".ai" / "runs" / "completed.json"
    marker_file.parent.mkdir(parents=True, exist_ok=True)
    data = {"completed": [], "history": {}}
    if marker_file.is_file():
        try:
            data = json.loads(marker_file.read_text(encoding="utf-8"))
        except Exception:
            pass
    if slug not in data["completed"]:
        data["completed"].append(slug)
    data["history"][slug] = summary
    marker_file.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def process_workstream(
    repo_root: Path,
    ws: Workstream,
    run_dir: Path,
    *,
    max_coder_iters: int,
    max_review_cycles: int,
    spec_budget: float,
    coder_budget: float,
    review_budget: float,
    model: str | None,
    interactive_gates: bool,
    no_merge: bool,
    dry_run: bool,
) -> None:
    today = datetime.now(TZ_CN).date().isoformat()
    ws_log_dir = run_dir / ws.slug
    ws_log_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n============================================================")
    print(f"Workstream: {ws.slug} ({ws.title})")
    print(f"============================================================")

    wt_path = ensure_worktree(repo_root, ws.slug, dry_run=dry_run)
    existing_specs = sorted((wt_path / ".ai" / "specs").glob(f"*-{ws.slug}")) if not dry_run and (wt_path / ".ai" / "specs").is_dir() else []
    if existing_specs:
        spec_rel = existing_specs[-1].relative_to(wt_path).as_posix()
    else:
        spec_rel = f".ai/specs/{today}-{ws.slug}"

    # 1. Role 1: Spec & Plan Agent
    spec_exists = not dry_run and (wt_path / spec_rel / "spec.md").is_file() and (wt_path / spec_rel / "tasks.md").is_file()
    if spec_exists:
        print(f"[resume] reusing existing spec: {spec_rel}")
    else:
        spec_prompt = (
            f"You are the Spec & Plan Architect for CreatorHub Desktop.\n"
            f"Read AGENTS.md, CLAUDE.md, and inspect the existing codebase.\n"
            f"Create `{spec_rel}/spec.md` and `{spec_rel}/tasks.md` for workstream '{ws.slug}' ({ws.title}).\n"
            f"Goal:\n{ws.goal}\n\n"
            f"Constraints:\n{ws.scope_notes}\n\n"
            f"Requirements:\n"
            f"- Keep spec.md concise and actionable with clear Non-Goals, file contracts, and >=4 verifiable acceptance cases.\n"
            f"- Break tasks.md into small Red-Green-Verify steps.\n"
            f"- Do NOT implement production code in this step; only create the spec and tasks files."
        )
        invoke_claude(
            role_name=f"spec-{ws.slug}",
            cwd=wt_path if not dry_run else repo_root,
            prompt=spec_prompt,
            log_path=ws_log_dir / "01-spec.json",
            budget_usd=spec_budget,
            model=model,
            dry_run=dry_run,
        )

    if interactive_gates and not dry_run:
        answer = input(f"[Gate 1] Review {wt_path / spec_rel / 'spec.md'}. Continue to coding? [y/N]: ").strip().lower()
        if answer != "y":
            raise RuntimeError(f"Aborted at Gate 1 for {ws.slug}")

    # 2. Role 2: Coder Ralph Loop + Role 3: Independent Reviewer Loop
    coder_session_id: str | None = None
    verify_ok = False
    verify_out = ""
    review_result: dict = {"approved": False, "blockers": ["Not reviewed yet"], "warnings": [], "summary": ""}

    # Resume shortcut: if worktree already has code changes and verify.sh already passes, go straight to Review
    skip_initial_coder = False
    if not dry_run and spec_exists:
        wt_dirty = bool(run_cmd(["git", "-C", str(wt_path), "status", "--porcelain"], cwd=wt_path).stdout.strip())
        if wt_dirty:
            pre_ok, pre_out = run_verify(wt_path, ws_log_dir / "00-resume-verify.log", dry_run=False)
            if pre_ok:
                print("[resume] existing worktree changes already pass ./scripts/verify.sh; jumping to Independent Reviewer.")
                verify_ok = True
                verify_out = pre_out
                skip_initial_coder = True

    for review_cycle in range(1, max_review_cycles + 1):
        for coder_iter in range(1, max_coder_iters + 1):
            if review_cycle == 1 and coder_iter == 1 and skip_initial_coder:
                break
            if review_cycle == 1 and coder_iter == 1:
                coder_prompt = (
                    f"You are the TDD Implementer for workstream '{ws.slug}'.\n"
                    f"Read AGENTS.md, `{spec_rel}/spec.md`, and `{spec_rel}/tasks.md`.\n"
                    f"Implement ALL tasks in `{spec_rel}/tasks.md` using Red-Green-Verify discipline:\n"
                    f"- Write failing unit/integration tests first, then minimal clean implementation.\n"
                    f"- Follow all module boundaries in AGENTS.md and keep TypeScript syntax erasable for Node 24 (`node --test`).\n"
                    f"- Run `./scripts/verify.sh` before finishing and ensure all checks pass.\n"
                    f"- Mark completed items in `{spec_rel}/tasks.md`."
                )
            elif not verify_ok:
                tail = "\n".join(verify_out.splitlines()[-80:])
                coder_prompt = (
                    f"The deterministic gate `./scripts/verify.sh` FAILED on iteration {coder_iter - 1}.\n"
                    f"Fix every error below and re-run `./scripts/verify.sh` until exit code is 0:\n\n"
                    f"```text\n{tail}\n```"
                )
            else:
                blockers_text = "\n".join(f"- {item}" for item in review_result.get("blockers", []))
                coder_prompt = (
                    f"The Independent Read-Only Reviewer REJECTED the diff with these blockers:\n"
                    f"{blockers_text}\n\n"
                    f"Fix all blockers cleanly, add/update tests if needed, and ensure `./scripts/verify.sh` passes."
                )

            coder_payload = invoke_claude(
                role_name=f"coder-{ws.slug}-r{review_cycle}-i{coder_iter}",
                cwd=wt_path if not dry_run else repo_root,
                prompt=coder_prompt,
                log_path=ws_log_dir / f"02-coder-r{review_cycle}-i{coder_iter}.json",
                budget_usd=coder_budget,
                resume_session=coder_session_id if not dry_run else None,
                model=model,
                dry_run=dry_run,
            )
            coder_session_id = coder_payload.get("session_id") or coder_session_id

            verify_ok, verify_out = run_verify(
                wt_path if not dry_run else repo_root,
                ws_log_dir / f"03-verify-r{review_cycle}-i{coder_iter}.log",
                dry_run=dry_run,
            )
            print(f"[verify] cycle={review_cycle} iter={coder_iter} passed={verify_ok}")
            if verify_ok:
                break

        if not verify_ok:
            raise RuntimeError(f"Workstream '{ws.slug}' failed ./scripts/verify.sh after {max_coder_iters} coder iterations.")

        # 3. Role 3: Independent Read-Only Reviewer
        if not dry_run:
            run_cmd(["git", "-C", str(wt_path), "add", "-N", "."], cwd=wt_path)
        review_prompt = (
            f"You are an Independent Read-Only Code Reviewer (fresh session, do not edit any files).\n"
            f"Read AGENTS.md and `{spec_rel}/spec.md`.\n"
            f"Run `git diff --stat main` first, then inspect `git diff main` on the changed source and test files (do not spend turns reading unrelated modules).\n"
            f"Check:\n"
            f"1. All acceptance cases and spec contracts are genuinely implemented and tested.\n"
            f"2. Zero AGENTS.md boundary violations (e.g., adapters importing billing, hardcoded secrets, logging cookies/keys).\n"
            f"3. Concurrency, error handling, and Node 24 TypeScript compatibility.\n"
            f"Respond strictly matching the JSON schema. Set approved=true ONLY if there are zero blockers."
        )
        review_payload = invoke_claude(
            role_name=f"reviewer-{ws.slug}-r{review_cycle}",
            cwd=wt_path if not dry_run else repo_root,
            prompt=review_prompt,
            log_path=ws_log_dir / f"04-review-r{review_cycle}.json",
            budget_usd=review_budget,
            read_only=True,
            json_schema=REVIEW_SCHEMA,
            model=model,
            dry_run=dry_run,
        )
        structured = review_payload.get("structured_output")
        if not isinstance(structured, dict):
            structured = parse_claude_json(str(review_payload.get("result", "")))
        review_result = structured
        print(f"[review] cycle={review_cycle} approved={review_result.get('approved')} summary={review_result.get('summary')}")
        if review_result.get("approved") is True:
            break
        # Force another coder iteration if blockers remain
        verify_ok = True

    if review_result.get("approved") is not True:
        raise RuntimeError(
            f"Workstream '{ws.slug}' not approved after {max_review_cycles} review cycles: {review_result.get('blockers')}"
        )

    if interactive_gates and not dry_run:
        answer = input(f"[Gate 2] Merge {ws.slug} into main? [y/N]: ").strip().lower()
        if answer != "y":
            raise RuntimeError(f"Stopped before merge at Gate 2 for {ws.slug}")

    if dry_run or no_merge:
        print(f"[done] Workstream '{ws.slug}' verified & reviewed (merge skipped: dry_run={dry_run}, no_merge={no_merge}).")
        return

    # 4. Commit in worktree (if dirty), merge into main, re-verify on main, cleanup worktree
    status = run_cmd(["git", "-C", str(wt_path), "status", "--porcelain"], cwd=wt_path).stdout.strip()
    if status:
        run_cmd(["git", "-C", str(wt_path), "add", "-A"], cwd=wt_path)
        run_cmd(["git", "-C", str(wt_path), "commit", "-m", f"feat({ws.slug}): implement and verify {ws.title}"], cwd=wt_path)

    run_cmd(["git", "-C", str(repo_root), "checkout", "main"], cwd=repo_root)
    run_cmd(["git", "-C", str(repo_root), "merge", "--no-ff", f"feat/{ws.slug}", "-m", f"merge: {ws.slug}"], cwd=repo_root)
    main_ok, main_out = run_verify(repo_root, ws_log_dir / "05-verify-main.log", dry_run=False)
    if not main_ok:
        raise RuntimeError(f"Post-merge ./scripts/verify.sh failed on main for {ws.slug}:\n{main_out}")

    cleanup_worktree(repo_root, ws.slug, dry_run=False)
    mark_completed(
        repo_root,
        ws.slug,
        {
            "completed_at": datetime.now(TZ_CN).isoformat(),
            "review_summary": review_result.get("summary", ""),
        },
    )
    print(f"[merged] Workstream '{ws.slug}' merged into main and worktree cleaned up.")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workstream", action="append", help="Run only specified workstream slug(s)")
    parser.add_argument("--max-coder-iters", type=int, default=4, help="Max Ralph Loop iterations per review cycle")
    parser.add_argument("--max-review-cycles", type=int, default=2, help="Max independent review cycles per workstream")
    parser.add_argument("--spec-budget", type=float, default=2.50, help="Max USD per Spec Agent call")
    parser.add_argument("--coder-budget", type=float, default=6.00, help="Max USD per Coder Agent call")
    parser.add_argument("--review-budget", type=float, default=3.00, help="Max USD per Reviewer Agent call")
    parser.add_argument("--model", help="Optional Claude model alias/name (e.g. sonnet, opus)")
    parser.add_argument("--interactive-gates", action="store_true", help="Pause for human confirmation at Gate 1 and Gate 2")
    parser.add_argument("--no-merge", action="store_true", help="Leave verified worktree branch unmerged for manual Gate 2")
    parser.add_argument("--force-rerun", action="store_true", help="Do not skip workstreams marked completed")
    parser.add_argument("--dry-run", action="store_true", help="Log planned Claude Code invocations without executing")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    repo_root = Path(__file__).resolve().parent.parent
    run_stamp = datetime.now(TZ_CN).strftime("%Y%m%d-%H%M%S")
    run_dir = repo_root / ".ai" / "runs" / run_stamp
    run_dir.mkdir(parents=True, exist_ok=True)

    selected = list(DEFAULT_WORKSTREAMS)
    if args.workstream:
        wanted = set(args.workstream)
        selected = [ws for ws in DEFAULT_WORKSTREAMS if ws.slug in wanted]
        if not selected:
            print(f"ERROR: no matching workstreams in {sorted(wanted)}", file=sys.stderr)
            return 1

    for ws in selected:
        if not args.force_rerun and not args.dry_run and already_merged(repo_root, ws.slug):
            print(f"[skip] Workstream '{ws.slug}' already completed (use --force-rerun to re-run).")
            continue
        process_workstream(
            repo_root,
            ws,
            run_dir,
            max_coder_iters=args.max_coder_iters,
            max_review_cycles=args.max_review_cycles,
            spec_budget=args.spec_budget,
            coder_budget=args.coder_budget,
            review_budget=args.review_budget,
            model=args.model,
            interactive_gates=args.interactive_gates,
            no_merge=args.no_merge,
            dry_run=args.dry_run,
        )

    print(f"\nALL WORKSTREAMS FINISHED. Logs saved in: {run_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
