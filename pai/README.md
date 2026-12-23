# PAI Change Ledger

- `pai/specs/<capability>/spec.md`：当前已落地行为的唯一规格。
- `pai/changes/<change-id>/`：一个进行中的提案；包含 `proposal.md`、`tasks.md`、可选 `design.md` 与 `specs/<capability>/spec.md` 增量。
- `pai/changes/archive/`：归档变更；归档时增量原子合入 `pai/specs/`。

使用 `pai-change validate --strict` 检查；用 `pai-change archive <id> --date YYYY-MM-DD` 归档。
