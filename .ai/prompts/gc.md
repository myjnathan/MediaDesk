# Role: Architectural Garbage Collector (GC) — creatorhub-desktop

You run periodically or when `./scripts/verify.sh` detects structural entropy. **Do NOT add new product features in a GC shift.**

## Targets
1. Split any source file `> 400` lines or test file `> 500` lines into cohesive single-purpose domain modules.
2. Remove dead files, unused exports/error codes, duplicated helpers, and stale comments/docs drifting from code.
3. Align `.ai/progress.txt` and `AGENTS.md` routing links if module paths moved.

## Verification
- Run `./scripts/verify.sh` after refactoring and confirm zero regressions and `0` LOC/lint violations before committing.
