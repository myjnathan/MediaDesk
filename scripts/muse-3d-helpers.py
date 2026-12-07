#!/usr/bin/env python3
"""Pure-stdlib helpers for the continuous Muse 3D interaction loop."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

MUSE_PREFIX = "MUSE-"
VERDICT_RE = re.compile(r"VERDICT:\s*(PASS|REJECT)\b", re.IGNORECASE)
TEST_PATTERNS = (r"# tests\s+(\d+)", r"(\d+)\s+tests?\s+pass", r"(\d+)\s+passing")


def default_repo() -> Path:
    env = os.environ.get("MUSE_REPO")
    return Path(env).expanduser().resolve() if env else Path(__file__).resolve().parent.parent


def features_path(repo: Path) -> Path:
    return repo / ".ai" / "features.json"


def ledger_path(repo: Path) -> Path:
    return repo / ".ai" / "muse-3d-ledger.jsonl"


def report_path(repo: Path) -> Path:
    return repo / ".ai" / "muse-3d-report.md"


def load_features(repo: Path) -> list[dict]:
    path = features_path(repo)
    if not path.is_file():
        raise FileNotFoundError(f"required features file missing: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return data.get("features", []) if isinstance(data, dict) else []


def muse_features(features: list[dict]) -> list[dict]:
    return [item for item in features if str(item.get("id", "")).startswith(MUSE_PREFIX)]


def is_complete(feature: dict) -> bool:
    return feature.get("passes") is True


def dependencies_met(feature: dict, by_id: dict[str, dict]) -> bool:
    for dep in feature.get("depends_on", []) or []:
        if by_id.get(str(dep), {}).get("passes") is not True:
            return False
    return True


def next_muse_feature(features: list[dict]) -> dict | None:
    """First incomplete MUSE feature whose dependencies all pass, in file order."""
    by_id = {str(item.get("id")): item for item in features}
    for feature in muse_features(features):
        if not is_complete(feature) and dependencies_met(feature, by_id):
            return feature
    return None


def remaining_count(features: list[dict]) -> int:
    return sum(1 for feature in muse_features(features) if not is_complete(feature))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def tail(text: str, lines: int) -> str:
    return "\n".join((text or "").splitlines()[-lines:])


def read_prompt(root: Path, name: str) -> str:
    path = root / ".ai" / "prompts" / name
    if not path.is_file():
        raise FileNotFoundError(f"required prompt missing: {path}")
    return path.read_text(encoding="utf-8")


def read_optional(path: Path) -> str:
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def append_ledger(repo: Path, entry: dict) -> None:
    path = ledger_path(repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")


def append_report(repo: Path, section: str) -> None:
    path = report_path(repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    empty = not path.is_file() or path.stat().st_size == 0
    with path.open("a", encoding="utf-8") as handle:
        if empty:
            handle.write("# MediaDesk Continuous Muse 3D Report\n")
        handle.write("\n" + section.rstrip() + "\n")


def validate_storage(repo: Path) -> list[str]:
    """Ensure the ledger/report paths are writable files under .ai/."""
    ai = repo / ".ai"
    if ai.exists() and not ai.is_dir():
        return [f"{ai} is not a directory"]
    try:
        ai.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        return [f"cannot create {ai}: {error}"]
    errors = []
    for path in (ledger_path(repo), report_path(repo)):
        if path.exists() and path.is_dir():
            errors.append(f"{path} must be a file, not a directory")
        elif not path.parent.is_dir():
            errors.append(f"{path.parent} is missing")
    return errors


def parse_verdict(text: str) -> str | None:
    matches = VERDICT_RE.findall(text or "")
    return matches[-1].upper() if matches else None


def parse_test_count(text: str) -> int:
    for pattern in TEST_PATTERNS:
        matches = re.findall(pattern, text or "")
        if matches:
            return int(matches[-1])
    return 0


def _exec(cmd: list[str], cwd: Path, timeout: float | None = None) -> tuple[int, str]:
    try:
        proc = subprocess.run(
            cmd, cwd=str(cwd), capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
        )
        return proc.returncode, (proc.stdout or "") + (proc.stderr or "")
    except subprocess.TimeoutExpired as error:
        out = error.stdout or ""
        out = out.decode("utf-8", "replace") if isinstance(out, bytes) else out
        return 124, f"TIMEOUT after {timeout}s\n{out}"
    except OSError as error:
        return 127, str(error)


def _git(root: Path, *args: str) -> tuple[int, str]:
    return _exec(["git", "-C", str(root), *args], root)


def resolve_base(root: Path, requested: str | None = None) -> str:
    if not requested:
        for name in ("main", "master"):
            if _git(root, "show-ref", "--verify", "--quiet", f"refs/heads/{name}")[0] == 0:
                return name
    return requested or "main"


def worktree_path(repo: Path, slug: str) -> Path:
    return repo.parent / f"wt-{repo.name}-{slug}"


def create_worktree(root: Path, slug: str, base: str) -> Path | None:
    worktree = worktree_path(root, slug)
    if worktree.exists():
        cleanup_worktree(root, slug)
    worktree.parent.mkdir(parents=True, exist_ok=True)
    rc, _ = _git(root, "worktree", "add", "-b", f"feat/{slug}", str(worktree), base)
    return worktree if rc == 0 and worktree.is_dir() else None


def cleanup_worktree(root: Path, slug: str) -> None:
    worktree = worktree_path(root, slug)
    if worktree.is_dir():
        _git(root, "worktree", "remove", "--force", str(worktree))
    _git(root, "branch", "-D", f"feat/{slug}")


def clone_node_modules(root: Path, worktree: Path) -> None:
    source, target = root / "node_modules", worktree / "node_modules"
    if not source.is_dir() or target.exists():
        return
    if sys.platform == "darwin":
        rc, out = _exec(["cp", "-cR", str(source), str(target)], root)
        if rc == 0:
            return
        shutil.rmtree(target, ignore_errors=True)
    try:
        shutil.copytree(source, target, symlinks=True)
    except OSError as error:
        raise RuntimeError(f"node_modules copy failed: {error}") from error


def sync_node_modules(root: Path, before_sha: str, timeout: float = 3600) -> bool:
    """Run npm ci on the base when a merged stage changed package-lock.json."""
    rc, out = _git(root, "diff", "--name-only", f"{before_sha}..HEAD")
    if rc != 0:
        raise RuntimeError(f"git diff failed (rc {rc}): {tail(out, 10)}")
    if "package-lock.json" not in out.splitlines():
        return False
    rc, out = _exec(["npm", "ci"], root, timeout)
    if rc != 0:
        raise RuntimeError(f"npm ci failed after package-lock change: {tail(out, 20)}")
    return True


def changed_files(root: Path, before_sha: str) -> list[str]:
    rc, out = _git(root, "diff", "--name-only", f"{before_sha}..HEAD")
    return out.splitlines() if rc == 0 else []


def _load_features_arg(path: str | None) -> list[dict]:
    if not path:
        return load_features(default_repo())
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return data.get("features", []) if isinstance(data, dict) else []


def _cmd_next(args: argparse.Namespace) -> int:
    feature = next_muse_feature(_load_features_arg(args.features))
    print(feature["id"] if feature else "NONE")
    return 0


def _cmd_remaining(args: argparse.Namespace) -> int:
    print(remaining_count(_load_features_arg(args.features)))
    return 0


def _cmd_verdict(_args: argparse.Namespace) -> int:
    print(parse_verdict(sys.stdin.read()) or "NONE")
    return 0


def _cmd_check_storage(args: argparse.Namespace) -> int:
    repo = Path(args.repo).expanduser().resolve() if args.repo else default_repo()
    errors = validate_storage(repo)
    for error in errors:
        print(f"INVALID: {error}", file=sys.stderr)
    if not errors:
        print("OK")
    return 1 if errors else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    spec = {
        "next": (_cmd_next, [("--features", None)]),
        "remaining": (_cmd_remaining, [("--features", None)]),
        "verdict": (_cmd_verdict, []),
        "check-storage": (_cmd_check_storage, [("--repo", None)]),
    }
    for name, (func, options) in spec.items():
        command = sub.add_parser(name)
        for flag, default in options:
            command.add_argument(flag, default=default)
        command.set_defaults(func=func)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
