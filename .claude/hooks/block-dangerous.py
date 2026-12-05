#!/usr/bin/env python3
"""Claude Code PreToolUse hook: block destructive or high-risk Bash commands."""

from __future__ import annotations

import json
import re
import sys

BLOCKED_PATTERNS = [
    (r"(^|[;&|\s])rm\s+-[a-zA-Z]*[rR][a-zA-Z]*[fF]\s+(/|~|\$HOME|\.\.|\*)(?=\s|$)", "destructive recursive rm target"),
    (r"(^|[;&|\s])rm\s+-[a-zA-Z]*[fF][a-zA-Z]*[rR]\s+(/|~|\$HOME|\.\.|\*)(?=\s|$)", "destructive recursive rm target"),
    (r"\bgit\s+push\b[^\n]*(\s--force(\s|$)|\s-f(\s|$))", "force push requires manual execution"),
    (r"\bgit\s+reset\s+--hard\b", "git reset --hard discards uncommitted work"),
    (r"\bgit\s+clean\s+-[a-zA-Z]*f", "git clean -f deletes untracked files"),
    (r"\b(DROP\s+DATABASE|DROP\s+TABLE|TRUNCATE\s+TABLE)\b", "destructive SQL statement requires manual approval"),
    (r"\b(curl|wget)\b[^\n]*\|\s*(sh|bash|zsh)\b", "piping remote script directly into a shell"),
]


def check_command(command: str) -> str | None:
    for pattern, reason in BLOCKED_PATTERNS:
        if re.search(pattern, command, re.IGNORECASE):
            return reason
    return None


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception:
        return 0
    tool_input = payload.get("tool_input") or {}
    command = tool_input.get("command") or ""
    if not isinstance(command, str) or not command.strip():
        return 0
    reason = check_command(command)
    if reason:
        print(f"Blocked by .claude/hooks/block-dangerous.py: {reason}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
