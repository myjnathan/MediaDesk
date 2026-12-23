# model-hydration-occlusion-guard Specification

## Purpose

Keep F23 narrow-window visual evidence truthful by proving its geometry assertions reject ancestor/self transparency, transparent text and external overlays rather than only checking static boxes.

## ADDED Requirements

### Requirement: 视觉几何断言必须捕获不可见与遮挡变异

就绪态头像抽屉的视觉断言 SHALL 计算沿祖先链连乘的有效 opacity，要求被测元素有效可见；SHALL 解析计算文字颜色及 `-webkit-text-fill-color` 的 alpha（含 CSS Color 4 `/ alpha`、hex、百分比），并仅对实际承载文字的元素拒绝透明；SHALL 仅对实际绘制内容且无包含关系的 `pointer-events:none` 节点临时强制可命中后，用 `elementFromPoint` 五点采样确认目标自身或后代可命中（不接受祖先替代）。E2E SHALL 在真实 Electron 中施加祖级 `opacity:0`、CSS Color 4 透明副标题、`pointer-events:none` 全屏覆盖层、关闭按钮 `pointer-events:none` 与抽屉 `clip-path:circle(0px)` 变异，断言均被拒绝并撤销恢复；容器透明但子文字不透明、以及 `pointer-events:none; opacity:0` 不可见辅助层的负例 SHALL 通过，再继续宽窗回归与截图。

#### Scenario: 对抗变异均被拒绝且正常文本不被误拒

- **WHEN** 就绪态窄窗头像抽屉依次被施加抽屉 `opacity:0`、副标题计算色透明、不可命中的全视口覆盖层、关闭按钮不可命中、抽屉裁剪
- **THEN** 每次几何断言抛出明确违规，清理后正常几何断言再次通过；仅容器颜色透明而文字子节点不透明、以及不可见辅助层不被误拒

#### Scenario: 正常态与宽窗回归保持

- **WHEN** 变异清理完成并恢复 1280×840
- **THEN** 窄窗/宽窗正常几何、精确文案与截图全部通过，既有 gate 屏障和模型配置流程不变

### Requirement: 变异守卫的范围明确

该守卫 SHALL 仅覆盖祖先透明度、计算色透明和五个采样点的外部遮挡；任意小块局部遮挡、Shadow DOM 或操作系统级遮挡不属于本轮已验范围，视觉证据仍只对应本地配置状态 UI。

#### Scenario: 记录未验边界

- **WHEN** 更新流程与状态证据
- **THEN** 明确说明未覆盖任意局部遮挡/全站视觉/真实模型，不把变异守卫通过写成产品验收
