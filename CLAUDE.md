# Claude Code Project Rules

@AGENTS.md

## Workflow Discipline (SDD + TDD + Harness)
1. **Plan & Clarify First**: Before editing code on non-trivial tasks, ask about ambiguous edge cases and write `.ai/specs/<YYYY-MM-DD-slug>/spec.md` + `tasks.md`. Wait for human approval on the spec before implementing.
2. **Worktree Isolation**: Prefer working in a dedicated git worktree (`pai-wt new <slug>`) for multi-file features or refactors.
3. **Red-Green-Verify Loop**: Write or update failing tests first, implement minimal code to pass, and run `./scripts/verify.sh` after each task.
4. **Independent Review**: Before final handoff, review the git diff against `spec.md` (security, concurrency, error paths, secret leakage) with fresh eyes.
5. **Evidence Only**: Never claim tests pass or changes work without actually running the commands in this session and quoting real results.
