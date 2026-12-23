---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# 官方 DSH 工具插件往返实验（W2 前片）

## 范围

- 目的：验证 MediaDesk 自研侧只需用官方 `defineTool` 与 `ctx.tools.register()` 注册业务能力，模型声明、调用校验、执行、错误结果和下一轮模型上下文由官方 DSH 原生工具流水线负责。
- 环境：上一份 [运行时实验](dsh-bundling-spike-20261223.md) 的隔离 npm 安装；临时 `HOME/DSH_HOME` 与回环确定性模型桩。没有真实供应商、平台账号、产品配置或正式 Electron。
- 原型：临时自研插件 `mediadesk-works-readonly-fixture`（实验后 `/tmp` 原型 SHA-256 `32115f26…e925`），导出 `name`、`inject=['tools']`、`apply(ctx, config)`，从官方包导入 `defineTool`。只在配置绑定的合成账号 `acct_fixture_a` 内读取合成 JSON；模型没有账号参数。此原型不是已接入的 MediaDesk 生产服务。

## 真实运行结果

官方 `dsh --profile headless --patch <隔离覆盖> --permission-mode read-only --json` 通过 patch 的 `insert` 入口加载本地插件，`--dump-config` 含该入口。模型桩返回标准 `tool_calls` 后：

- 模型声明由官方原生注册表提供，**24 个工具**，其中 `works_list` 可见；调用前没有自建工具选择或执行循环。
- 官方事件流依次包含 `session → status → tool_call → tool_result → text → final`。
- `tool_call`：`callId=call_fixture_works_01`、`tool=works_list`、`input={"limit":2}`。
- `tool_result`：`status=completed`，实际结果是 `readOnly:true` 及当前账号的两部合成作品「潮汐观测」「灯塔笔记」，没有另一账号的「另一账号私有作品」。
- 第二次模型请求的 `roles=[system,user,user,assistant,tool]`、`tool_names_count=24`、`tool_message_count=1`，并含当前账号标题、`readOnly`，不含另一账号标题。模型桩随后输出 `TOOL-OBSERVED:潮汐观测;LEAK=false`；官方进程退出 0，`final.reason.kind=completed`。
- 工具前后合成本地作品 JSON 的 SHA-256 同为 `fc811cd748e27c0ba08937db5c075ee02b72ea0c130202870754dbc47142d0e1`，支持该次调用只读、没有写回。

## 拒绝反例与边界

- 同一模型桩发出 `works_list({"limit":99})`，官方 `tool_call` 保留原始参数，`tool_result` 为 `status=error`、`result="Error: limit is outside the allowed range"`，没有返回作品数据；随后模型桩因结果中没有授权标题而输出 `NO_AUTHORIZED_TITLE`。这是工具失败不终止整轮、不伪称成功的工程证据。
- 两项均是确定性模型桩对**隔离合成数据和试验插件**的验证，不等同于真实模型稳定选择工具、真实 MediaDesk 作品服务、原文确认/权限主体身份、取消与重入、审计隐私或网页界面。实验原型未进入产品包、依赖或正式 profile。
- W2 后续需将该边界落到 MediaDesk 自有插件与宿主桥，先只读、再写工具；A4 的创建/撤权/付费必须由宿主原文核验，模型传入的文字和“已确认”不可作为授权。
