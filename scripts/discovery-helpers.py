#!/usr/bin/env python3
"""Pure-stdlib helpers for the continuous competitor-discovery loop."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys

CATEGORIES = [
    {"key": "social-scheduling", "label": "Social scheduling & analytics",
     "products": "Postiz, Buffer, Typefully, Hypefury, Taplio, Metricool, Later, Publer, Mixpost"},
    {"key": "cn-creator", "label": "Chinese creator & WeChat/XHS ecosystems",
     "products": "壹伴助手, 秀米, 135编辑器, Doocs MD, md2card, Wechatsync, 新榜, 千帆"},
    {"key": "editorial-pkm", "label": "Editorial writing, AI copilot & PKM",
     "products": "Obsidian, Craft, Notion AI, Ulysses, iA Writer, Bear, Raycast AI, Linear"},
    {"key": "visual-automation", "label": "Visual cards, automation & newsletters",
     "products": "Canva, Ray.so, Shots.so, Ghost, Substack, Readwise, n8n creator flows"},
]
REQUIRED_STRINGS = ("title", "category", "competitor_source", "description", "source_url")
VERDICT_RE = re.compile(r"VERDICT:\s*(PASS|REJECT)\b", re.IGNORECASE)
DEFAULT_PAI_WT = os.environ.get("DISCOVERY_PAI_WT", "/Users/beansmac/PAI/bin/pai-wt")

def default_repo() -> Path:
    env = os.environ.get("DISCOVERY_REPO")
    return Path(env).expanduser().resolve() if env else Path(__file__).resolve().parent.parent

def features_path(repo: Path) -> Path:
    return repo / ".ai" / "features.json"

def ledger_path(repo: Path) -> Path:
    return repo / ".ai" / "discovery-ledger.jsonl"

def load_features(repo: Path) -> list[dict]:
    path = features_path(repo)
    if not path.is_file():
        raise FileNotFoundError(f"required features file missing: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return data.get("features", []) if isinstance(data, dict) else []

def _parse_jsonl(text: str) -> list[dict]:
    entries = []
    for line in text.splitlines():
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict):
            entries.append(item)
    return entries

def load_ledger(repo: Path) -> list[dict]:
    path = ledger_path(repo)
    return _parse_jsonl(path.read_text(encoding="utf-8")) if path.is_file() else []

def exp_number(feature_id: str) -> int | None:
    match = re.fullmatch(r"EXP-(\d+)", str(feature_id).strip())
    return int(match.group(1)) if match else None

def next_exp_id(features: list[dict], ledger: list[dict]) -> str:
    numbers = [exp_number(item.get("id", "")) for item in [*features, *ledger]]
    return f"EXP-{max([n for n in numbers if n is not None], default=0) + 1:03d}"

def category_for(count: int) -> tuple[int, dict]:
    index = max(0, int(count)) % len(CATEGORIES)
    return index, CATEGORIES[index]

def normalize_title(title: str) -> str:
    return " ".join("".join(c if c.isalnum() else " " for c in str(title).lower()).split())

def find_duplicate(title: str, features: list[dict], ledger: list[dict]) -> str | None:
    target = normalize_title(title)
    if target:
        for item in [*features, *ledger]:
            if normalize_title(item.get("title", "")) == target:
                return str(item.get("id", "?"))
    return None

def validate_proposal(proposal: object, features: list[dict], ledger: list[dict]) -> list[str]:
    if not isinstance(proposal, dict):
        return ["proposal must be a JSON object"]
    errors = [f"{field} must be a non-empty string" for field in REQUIRED_STRINGS
              if not isinstance(proposal.get(field), str) or not proposal[field].strip()]
    url = proposal.get("source_url")
    if isinstance(url, str) and url.strip() and not re.match(r"^https?://\S+$", url.strip()):
        errors.append("source_url must be a real http(s) URL")
    checks = proposal.get("e2e_checks")
    if not isinstance(checks, list) or not checks or \
            not all(isinstance(i, str) and i.strip() for i in checks):
        errors.append("e2e_checks must be a non-empty list of non-empty strings")
    points = proposal.get("ui_touchpoints")
    if not isinstance(points, list) or not all(isinstance(i, str) and i.strip() for i in points):
        errors.append("ui_touchpoints must be a list of non-empty strings")
    title = proposal.get("title")
    if isinstance(title, str) and title.strip():
        duplicate = find_duplicate(title, features, ledger)
        if duplicate:
            errors.append(f"duplicate title already tracked as {duplicate}: {title.strip()}")
    return errors

def parse_verdict(text: str) -> str | None:
    matches = VERDICT_RE.findall(text or "")
    return matches[-1].upper() if matches else None

def extract_json_object(text: str) -> dict | None:
    decoder = json.JSONDecoder()
    for index, char in enumerate(text):
        if char == "{":
            try:
                value, _ = decoder.raw_decode(text[index:])
            except json.JSONDecodeError:
                continue
            if isinstance(value, dict):
                return value
    return None

def parse_claude_json(stdout: str) -> dict:
    text = (stdout or "").strip()
    try:
        outer = json.loads(text)
    except json.JSONDecodeError:
        found = extract_json_object(text)
        if found is None:
            raise ValueError("claude output is not JSON")
        return found
    if isinstance(outer, dict):
        for key in ("structured_output", "result"):
            candidate = outer.get(key)
            if isinstance(candidate, dict):
                return candidate
            if isinstance(candidate, str):
                try:
                    parsed = json.loads(candidate.strip())
                except json.JSONDecodeError:
                    parsed = extract_json_object(candidate)
                if isinstance(parsed, dict):
                    return parsed
        if "title" in outer:
            return outer
    raise ValueError("claude output has no structured proposal")

def worktree_path(repo: Path, slug: str) -> Path:
    return repo.parent / f"wt-{repo.name}-{slug}"

def append_ledger(repo: Path, entry: dict) -> None:
    path = ledger_path(repo)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def tail(text: str, lines: int) -> str:
    return "\n".join(text.splitlines()[-lines:])

def read_prompt(root: Path, name: str) -> str:
    path = root / ".ai" / "prompts" / name
    if not path.is_file():
        raise FileNotFoundError(f"required prompt missing: {path}")
    return path.read_text(encoding="utf-8")

def parse_test_count(text: str) -> int:
    for pattern in (r"# tests\s+(\d+)", r"(\d+)\s+tests?\s+pass", r"(\d+)\s+passing"):
        matches = re.findall(pattern, text)
        if matches:
            return int(matches[-1])
    return 0

def _exec(cmd: list[str], cwd: Path) -> tuple[int, str]:
    try:
        proc = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
        return proc.returncode, (proc.stdout or "") + (proc.stderr or "")
    except OSError as error:
        return 127, str(error)

def _git(root: Path, *args: str) -> tuple[int, str]:
    return _exec(["git", "-C", str(root), *args], root)

def resolve_base(root: Path, requested: str | None) -> str:
    if not requested:
        for name in ("main", "master"):
            if _git(root, "show-ref", "--verify", "--quiet", f"refs/heads/{name}")[0] == 0:
                return name
    return requested or "main"

def create_worktree(root: Path, slug: str, base: str) -> Path | None:
    worktree, pai_wt = worktree_path(root, slug), Path(DEFAULT_PAI_WT)
    if pai_wt.is_file():
        rc, _ = _exec([str(pai_wt), "new", slug, "--repo", str(root), "--base", base], root)
        if rc == 0 and worktree.is_dir():
            return worktree
    worktree.parent.mkdir(parents=True, exist_ok=True)
    rc, _ = _git(root, "worktree", "add", "-b", f"feat/{slug}", str(worktree), base)
    return worktree if rc == 0 and worktree.is_dir() else None

def clone_node_modules(root: Path, worktree: Path) -> None:
    source, target = root / "node_modules", worktree / "node_modules"
    if not source.is_dir() or target.exists():
        return
    cmd = ["cp", "-cR"] if sys.platform == "darwin" else ["cp", "-aR"]
    rc, out = _exec([*cmd, str(source), str(target)], root)
    if rc != 0:
        raise RuntimeError(f"node_modules copy failed (rc {rc}): {tail(out, 20)}")

def add_feature(worktree: Path, exp_id: str, proposal: dict) -> bool:
    path = worktree / ".ai" / "features.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data.setdefault("features", []).append({
        "id": exp_id, "milestone": "0.1.1xx-explore", "title": proposal["title"],
        "description": proposal["description"], "depends_on": [],
        "e2e_checks": proposal["e2e_checks"], "category": proposal["category"],
        "competitor_source": proposal["competitor_source"], "source_url": proposal["source_url"],
        "ui_touchpoints": proposal["ui_touchpoints"], "origin": "continuous-discovery",
        "passes": False,
    })
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return _git(worktree, "add", ".ai/features.json")[0] == 0 and \
        _git(worktree, "commit", "-m", f"chore(discovery): propose {exp_id}")[0] == 0

def cleanup_worktree(root: Path, slug: str) -> None:
    pai_wt = Path(DEFAULT_PAI_WT)
    if pai_wt.is_file():
        rc, _ = _exec([str(pai_wt), "rm", slug, "--repo", str(root),
                       "--force", "--delete-branch"], root)
        if rc == 0:
            return
    worktree = worktree_path(root, slug)
    if worktree.is_dir():
        _git(root, "worktree", "remove", "--force", str(worktree))
    _git(root, "branch", "-D", f"feat/{slug}")

def _read_json(path_arg: str) -> object:
    return json.loads(sys.stdin.read() if path_arg == "-" else Path(path_arg).read_text())

def _inputs(args: argparse.Namespace) -> tuple[list[dict], list[dict]]:
    repo = default_repo()
    features = _read_json(args.features).get("features", []) if args.features else load_features(repo)
    ledger = _parse_jsonl(Path(args.ledger).read_text()) if args.ledger else load_ledger(repo)
    return features, ledger

def _cmd_next_id(args: argparse.Namespace) -> int:
    print(next_exp_id(*_inputs(args)))
    return 0

def _cmd_category(args: argparse.Namespace) -> int:
    index, category = category_for(args.count)
    print(f"{index}\t{category['key']}\t{category['label']}")
    return 0

def _cmd_validate(args: argparse.Namespace) -> int:
    errors = validate_proposal(_read_json(args.proposal), *_inputs(args))
    for error in errors:
        print(f"INVALID: {error}", file=sys.stderr)
    if not errors:
        print("OK")
    return 1 if errors else 0

def _cmd_verdict(_args: argparse.Namespace) -> int:
    print(parse_verdict(sys.stdin.read()) or "NONE")
    return 0

def _cmd_parse_claude(_args: argparse.Namespace) -> int:
    try:
        proposal = parse_claude_json(sys.stdin.read())
    except ValueError as error:
        print(f"INVALID: {error}", file=sys.stderr)
        return 1
    print(json.dumps(proposal, ensure_ascii=False))
    return 0

def _cmd_worktree_path(args: argparse.Namespace) -> int:
    repo = Path(args.repo).expanduser().resolve() if args.repo else default_repo()
    print(worktree_path(repo, args.slug))
    return 0

def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    spec = {
        "next-id": (_cmd_next_id, [("--features", None), ("--ledger", None)]),
        "category": (_cmd_category, [("--count", 0)]),
        "validate": (_cmd_validate, [("--proposal", "-"), ("--features", None), ("--ledger", None)]),
        "verdict": (_cmd_verdict, []),
        "parse-claude": (_cmd_parse_claude, []),
        "worktree-path": (_cmd_worktree_path, [("--repo", None), ("--slug", None)]),
    }
    for name, (func, options) in spec.items():
        p = sub.add_parser(name)
        for flag, default in options:
            p.add_argument(flag, default=default, required=flag == "--slug")
        p.set_defaults(func=func)
    return parser

def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)

if __name__ == "__main__":
    sys.exit(main())
