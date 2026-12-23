# Tasks

- [x] 11.1 更新 F25 流程引用归属，先加 A→B、A/B→A/B/C 红灯测试
- [x] 11.2 保存 `{id,text}` 引用快照并按匹配范围过滤成功后的 attachedRefs
- [x] 11.3 独立只读复核、真实 Electron smoke 回归、静态门禁与完整 verify

验收证据（2026-12-23）：首轮红灯 A→B 成功清掉 B、A/B→A/B/C 清掉 C，改为按提交 refIds 过滤后转绿；独立复核补出同 ID 文本更新反例，红灯确认旧 `ref-a` 会误删同 ID 新文本；再改为 `refs: {id,text}[]` 逐条比对 id 与原文本，确认重试 payload 仍发旧快照而成功只消费旧 `(id,text)`、保留同 ID 新文本。`tests/story-confirm-retry.test.ts` 4/4、与 `flow-continuity-headless` 合计 13/13；复核者最小复现测试关闭且未发现新阻断。重跑 build + 真实 Electron `smoke-recovery` 通过；lint/typecheck/knip/git diff check、PAI strict 通过；完整 `./scripts/verify.sh` 计入本轮最终验证。仅本地状态/回环样本，不代表真实模型/平台验收。
