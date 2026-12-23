# Change: 补齐 F23 窄窗加载与就绪态独立截图证据

## Why

F23 已通过状态文案单测与宽窗 Electron 水合检查，但仍缺 360×640 真实窄窗下加载态与配置就绪态头像抽屉的独立视觉截图，最初用固定延时还留有慢机时序竞态，初版几何断言也只证明盒模型关系。需以确定性主进程屏障和无固定等待的真实 Electron 检查，补齐可见性、重叠、可视区裁切与精确文案断言，并保存 360×640 加载/就绪及 1280×840 宽窗截图；不改变产品界面逻辑或把本地状态写成真实模型成功。

## What Changes

- `handlers-llm.ts` 增补仅 `MEDIADESK_E2E=1` 生效的 gate 文件屏障 `MEDIADESK_E2E_LLM_GET_CONFIG_GATE`（8 秒安全上限）：文件存在期间挂起 `llm:get-config`，测试移除后释放；旧延迟环境变量仍保留给既有调用。扩展 `scripts/smoke-model-hydration.mjs` 在挂起时于 360×640 打开头像抽屉，精确断言「当前创作身份 · 正在读取模型配置」、不含「仅本机演示空间」、模型按钮为「正在读取模型…」，保存 `model-hydration-loading-narrow.png`。
- 几何断言增加计算样式可见/显示/不透明度与 `getClientRects` 检查、账号名/副标题/标题/关闭按钮实际盒相交检查、账号名/副标题/身份块必须位于滚动正文当前可视区；保留父容器/抽屉边界、横纵溢出及整页横向溢出检查。就绪态精确断言 `ux-fixture` 与「当前创作身份 · 本机工作区，已配置模型」全文，避免冲突尾随文字漏检。
- 重新配置模型前移除 gate；写入 `ux-fixture` 后重新置 gate 并重载，先验证加载态再移除 gate，验证就绪后保存 `model-hydration-ready-narrow.png`；恢复 1280×840 重检几何并保存 `model-hydration-end.png`；`finally` 清理 gate，截图隔离目录保留供查看。
- 更新 `docs/prd/flows.md` F23 L2/L3 证据；不改 UI CSS/状态逻辑、模型调用或验收等级。

## Capabilities

### New Capabilities
- `model-hydration-narrow-layout`: 本地模型读取中/就绪态在窄窗头像抽屉中的文案、可见性、重叠与裁切可验证性。

### Modified Capabilities

## Impact

修改主进程仅测试门控的配置读取 barrier、隔离 E2E 脚本、流程文档与 PAI 记录；不改生产 UI 或真实模型路径。截图只覆盖本地配置状态 UI，不涉及真实模型结果、真实账号或平台发布。
