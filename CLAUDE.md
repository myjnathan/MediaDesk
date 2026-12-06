# Claude Code Project Rules

@AGENTS.md

## Workflow Discipline (5-Gate + Poteto Principles + SDD + Harness)
1. **Gate 0 First (Reverse Interview + PRD + UI Prototype)**: Do NOT jump into UI or feature coding until `.ai/specs/00-prd-outline.md` and the UI prototype/design-tokens are human-approved.
2. **Narrow PR + Worktree Isolation**: Keep changes small and atomic inside `pai-wt new <slug>`. Write `.ai/specs/<YYYY-MM-DD-slug>/spec.md` + `tasks.md` first (Gate 1).
3. **Prove It Works (Red-Green-Verify)**: Reproduce bugs or write failing tests first, implement minimal clean code (Laziness Protocol, no slop comments), and run `./scripts/verify.sh`.
4. **Independent Anti-Slop Review (Gate 1.5)**: Audit `git diff` in a fresh read-only context before merging.
5. **Evidence Only (Gate 2)**: Never claim tests pass or UI works without actual runtime/visual evidence in this session.
