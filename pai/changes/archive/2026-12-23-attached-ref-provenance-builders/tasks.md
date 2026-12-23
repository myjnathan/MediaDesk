# Tasks

- [x] 13.1 先写真实纯构造器单测并确认缺失模块红灯
- [x] 13.2 提取文件/Wiki 引用 builder，生产 hooks 改用并验证等价
- [x] 13.3 独立只读复核、静态检查、真实 Electron smoke 与完整 verify

验收证据（2026-12-23）：先红灯缺失 `attach-ref.ts`；新增 `buildFileAttachedRef` / `buildTopicAttachedRef`（28 行）并让实际 `useLibrary.citeFile/citeTopic` 调用（useLibrary 380 行）。新测试 2/2 覆盖摘要→手记回退、1400 字截断、来源/文件夹依赖；专题要点/观点/空项、离线依据计数、依赖去重保序（含离线依据）。与 confirm 7 + flow 9 合计 18/18；独立只读复核确认生产行为等价、接线真实、未发现可复现缺陷（仅未做 React Hook 级点击测试，接线经代码核对）。lint/typecheck/knip/PAI strict、build + 真实 Electron smoke 通过；完整 verify 以本次最终验证为准。仅本地构造逻辑与回环样本，不代表真实账号/模型验收。
