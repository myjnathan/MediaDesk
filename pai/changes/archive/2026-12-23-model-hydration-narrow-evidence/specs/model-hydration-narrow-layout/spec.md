# model-hydration-narrow-layout Specification

## Purpose

Verify that local model-configuration loading and ready status copy stays readable and unclipped inside a narrow avatar drawer, using deterministic Electron synchronization, observable overlap/viewport geometry and independent screenshots rather than copy-only assertions.

## ADDED Requirements

### Requirement: 窄窗加载态与就绪态头像抽屉精确可读且几何有效

仅当 `MEDIADESK_E2E=1` 且指定 gate 文件时，`llm:get-config` SHALL 在文件存在期间挂起（20ms 轮询、8 秒安全上限），移除后继续；非 E2E 运行 SHALL 忽略该变量。应用在 360×640 视口且 gate 挂起时，头像抽屉 SHALL 完整显示「当前创作身份 · 正在读取模型配置」，不得显示「仅本机演示空间」或「演示模式」，模型按钮 SHALL 为「正在读取模型…」。释放后配置模型并重新挂起重载，就绪态 SHALL 精确显示「当前创作身份 · 本机工作区，已配置模型」与模型名 `ux-fixture`。

两种状态下抽屉 SHALL 位于视口内；标题、副标题、账号名、关闭按钮 SHALL 可见且互不重叠；文本容器不得超出父容器、不得水平溢出或非滚动纵向裁切；账号名、副标题与身份块 SHALL 位于可滚动正文的当前可视区内；页面不得横向溢出。

#### Scenario: gate 挂起加载态窄窗

- **WHEN** 测试先创建 gate 文件、以 E2E 环境变量启动真实 Electron，在 360×640 打开头像抽屉
- **THEN** 精确文案与加载态断言通过，可见性/重叠/正文可视区/溢出几何断言通过，保存独立 narrow loading 截图

#### Scenario: gate 同步释放后的就绪态窄窗与宽窗回归

- **WHEN** 移除 gate、经 `llm:set-config` 保存 `ux-fixture`，重新创建 gate、重载并再次移除 gate 完成水合，在 360×640 与 1280×840 打开同一头像抽屉
- **THEN** 精确显示模型名与已配置副标题，两个视口的几何断言通过，分别保存 narrow ready 与 wide 结束截图

### Requirement: 视觉证据不扩大为模型或产品验收

截图与断言 SHALL 仅证明本地配置状态文案、抽屉可见性/换行/重叠与裁切边界，不得声称真实模型连通、生成质量、真实平台账号或 `product` 验收通过。

#### Scenario: 说明证据边界

- **WHEN** 流程文档记录 L3-F23 结果
- **THEN** 明确标注仅本地配置状态 UI 的局部截图，真实模型输出与产品采用仍待外部证据
