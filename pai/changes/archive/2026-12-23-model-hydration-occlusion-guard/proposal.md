# Change: F23 头像抽屉视觉断言补强透明度、有效可见性与遮挡

## Why

F23-L3 的几何断言已覆盖盒边界、自身可见性、重叠和正文可视区，但复核记录仍指出祖先 `opacity:0`、透明文字、外部遮挡不会被捕获，视觉 smoke 可能对“几何存在但人看不见”的回归给出假阴性。应以真实 Electron 变异反例先红灯，再补有效可见性、文字 alpha 与命中测试，并在正常状态恢复后继续宽窗回归；不改产品 UI。

## What Changes

- `scripts/smoke-model-hydration.mjs` 就绪态先真实制造 DOM 变异并要求断言拒绝：头像抽屉自身 `opacity:0`（祖先链透明）、副标题 `color/-webkit-text-fill-color: color-mix(..., transparent)` CSS Color 4 透明、覆盖整个视口且 `pointer-events:none` 的 fixed 层、关闭按钮 `pointer-events:none`、抽屉 `clip-path: circle(0px)`；每次清理后重新通过正常几何断言，并验证容器 `color:transparent` 但子文字不透明的负例仍通过。
- 在无内联样式 CSP 冲突的 CSSOM 上施加/撤销变异（不使用被 CSP 拒绝的 `<style>` 注入）。先跑红灯：祖级 opacity 变异下旧断言未拒绝。
- `assertAvatarGeometry` 新增沿祖先链连乘 `opacity` 的有效透明度、计算色 alpha 解析（`rgb/rgba`、括号 `/ alpha`、hex、`none`、百分比，含文字填充色且仅检查实际承载文字元素）；命中检查在采样前仅对无包含关系、实际绘制内容的 `pointer-events:none` 元素临时强制可命中（`finally` 还原），以不可见透明辅助层作负例不误拒；只接受目标自身或后代，覆盖不可命中覆盖层、不可点击关闭按钮与 clip-path 裁掉内容。
- 同步流程/架构边界说明与 PAI 记录；不改变产品源码、IPC、截图内容或验收等级。

## Capabilities

### New Capabilities
- `model-hydration-occlusion-guard`: 窄窗头像抽屉证据对祖先透明、透明文本与外部遮挡的变异自检能力。

### Modified Capabilities

## Impact

仅扩展隔离 E2E 脚本与验证文档；不修改产品源码。覆盖祖级透明度、计算色透明和外层遮挡样本，不等同任意局部遮挡/全站视觉或真实模型验收。
