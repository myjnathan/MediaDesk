# Tasks

- [x] 7.1 先写 F23 窄窗加载/就绪截图与几何检查计划
- [x] 7.2 扩展真实 Electron smoke，断言加载/就绪文案及宽窄视口几何
- [x] 7.3 查看独立截图并核对无裁切/重叠，更新 F23 L3 证据
- [x] 7.4 回归静态门禁与完整 verify
- [x] 7.5 独立只读复核并归档

验收证据（2026-12-23）：`scripts/smoke-model-hydration.mjs` 在 360×640 用 E2E 专用 gate 文件同步挂起/释放 `llm:get-config`，核对加载与就绪两态精确文案，截图 `model-hydration-loading-narrow.png`、`model-hydration-ready-narrow.png` 与 1280×840 `model-hydration-end.png` 已查看：加载副标题完整、标题折两行不与关闭键重叠、就绪副标题完整、宽窗单行无裁切；几何谓词检查可见性/盒相交/正文可视区/溢出。首轮独立复核指出初版几何会漏掉隐藏/重叠/滚出可视区且 5000ms 存在时序竞态，修复为 gate 屏障并增强断言后，复核用 visibility hidden、translateX、负 margin、translateY 变异反例确认现均被捕获，无阻断关闭。lint/typecheck/knip 与 PAI validate strict 通过；完整 `./scripts/verify.sh` 8/8（187 tests：186 pass、1 既有 live skip）。仅本地配置状态 UI，不代表真实模型调用/输出质量。
