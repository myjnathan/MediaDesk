# Tasks

- [x] 8.1 先加真实 DOM 变异自检，确认旧断言对祖级 opacity 红灯
- [x] 8.2 实现有效 opacity、计算色 alpha 与严格自身/后代命中、绘制过滤断言
- [x] 8.3 正常/变异/恢复与宽窄截图回归，更新流程边界
- [x] 8.4 静态门禁、完整 verify 与独立只读复核

验收证据（2026-12-23）：先以旧几何断言跑祖级 `opacity:0` 得到 `Missing expected rejection` 红灯；补沿祖先链连乘有效 opacity、手写 CSS alpha（`rgb/rgba`、括号 `/ alpha`、hex、百分比、none，含文字填充色且仅叶文字）、临时强转实际绘制且无关的 `pointer-events:none` 节点（finally 还原）并严格只接受目标自身/后代命中。真实 Electron smoke 依次拒绝并恢复祖级 opacity、CSS Color 4 透明副标题、`pointer-events:none` 全屏覆盖、关闭按钮不可命中、抽屉 circle(0) 裁剪；通过透明容器+子文字不透明、不可见 `pointer-events:none;opacity:0` 辅助层负例。独立只读复核两轮复现并将不可命中覆盖/祖先替代/CSS4 alpha/容器误拒/不可见层误拒逐项关闭，最终无阻断；仅计算样式启发式与五点采样，未覆盖任意局部遮挡/Shadow DOM/OS 遮挡。完整 verify 8/8（187 tests：186 pass、1 既有 live skip），lint/typecheck/PAI strict 与 diff 检查通过。
