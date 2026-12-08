#!/usr/bin/env python3
"""Emit a single GitHub Actions ::error annotation from a captured CI log.

Usage: ci-failure-summary.py <exit-code> <log-path> <title> [max-failing] [tail-lines]

The annotation summarises the exit code, up to `max-failing` `✖` failing test
lines and the last `tail-lines` log lines (so the final `[e2e] <phase>` is
visible). Newlines, carriage returns and percent signs are percent-encoded as
GitHub expects (%0A/%0D/%25), and credential-looking substrings are redacted so
nothing secret reaches the annotation.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

FAILING = "✖"  # ✖ as written by node:test / the verify gate
SECRET = re.compile(
    r"(ghp_[A-Za-z0-9]{20,}"
    r"|sk-[A-Za-z0-9_-]{20,}"
    r"|AKIA[0-9A-Z]{16}"
    r"|ch_live_[A-Za-z0-9]{16,}"
    r"|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)"
)
REDACTED = "[REDACTED]"


def escape(value: str) -> str:
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def redact(value: str) -> str:
    return SECRET.sub(REDACTED, value)


def read_log(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []


def failing_lines(lines: list[str], limit: int) -> list[str]:
    picked = [
        redact(line.strip())
        for line in lines
        if FAILING in line and "failing tests" not in line
    ]
    return picked[:limit]


def build_message(lines: list[str], status: int, max_failing: int, tail: int) -> str:
    parts = [f"exit code {status}"]
    failing = failing_lines(lines, max_failing)
    if failing:
        parts.append("failing tests:")
        parts.extend(failing)
    if tail > 0 and lines:
        parts.append(f"last {tail} lines:")
        parts.extend(redact(line) for line in lines[-tail:])
    return "\n".join(parts)


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        sys.stderr.write(
            "usage: ci-failure-summary.py <exit-code> <log-path> <title> "
            "[max-failing] [tail-lines]\n"
        )
        return 2
    status = int(argv[0]) if argv[0].lstrip("-").isdigit() else 1
    lines = read_log(Path(argv[1]))
    title = (
        argv[2]
        .replace("%", "%25")
        .replace("\r", "%0D")
        .replace("\n", "%0A")
        .replace(":", "%3A")
        .replace(",", "%2C")
    )
    max_failing = int(argv[3]) if len(argv) > 3 else 10
    tail = int(argv[4]) if len(argv) > 4 else 12
    message = escape(build_message(lines, status, max_failing, tail))
    # Write raw UTF-8 bytes so `✖` never trips a Windows cp1252 console encoding.
    sys.stdout.buffer.write(f"::error title={title}::{message}\n".encode("utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
