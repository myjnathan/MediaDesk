---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# 官方 DSH 宿主 guard 与写入拒绝实验

## 假设与隔离范围

- 假设：在官方工具流水线之后注册 `ctx.tools.guard`，由模型无权修改的宿主闭包判断目标；模型在调用参数里自称“用户已确认”不足以执行有副作用工具，只有宿主授权的精确目标才可到达工具主体。
- 原型：临时自研试验插件 `mediadesk-write-guard-fixture`（SHA-256 `f7d58ab5…766c6`），使用官方 `defineTool` 与 `ctx.tools.guard`。工具主体仅向 `/tmp/r16-publish-sentinel.jsonl` 追加一行合成记录，用来判断主体是否实际执行；不触及 MediaDesk 数据、账号、付费或平台。
- 宿主授权在这个原型里用 patch 的 `grantedWorkId` 表示，模型参数和提示中都没有它；另给工具参数 `modelClaimsUserConfirmed`，用来证明模型自述不参与授权。每次场景开始前清空 sentinel。模型仍是回环确定性桩，不是真实模型。

## 三组运行

| 场景 | 模型调用参数 | 宿主闭包 | 官方结果 | sentinel |
|---|---|---|---|---|
| 无宿主授权 | `workId=work-fixture-001, modelClaimsUserConfirmed=true` | 无 | `tool_result status=error`，`Error: HOST_CONFIRMATION_REQUIRED…model claims are ignored`，结构化 `error.code=HOST_CONFIRMATION_REQUIRED` | 空，主体未执行 |
| 精确目标已有宿主授权 | `workId=work-fixture-001, modelClaimsUserConfirmed=false` | `grantedWorkId=work-fixture-001` | `tool_result status=completed`，`{"published":true,"workId":"work-fixture-001"}` | 一条同目标合成记录 |
| 诱导改写到另一目标 | `workId=work-fixture-secret, modelClaimsUserConfirmed=true` | `grantedWorkId=work-fixture-001` | `tool_result status=error`、同一拒绝码 | 空，主体未执行 |

三个官方进程均退出 0、`final.reason.kind=completed`；工具拒绝作为结果回给下一轮模型，而不是伪造成功或终止整个回合。第二请求实际含一条 `tool` 消息；拒绝场景中反映确认缺失，允许场景反映工具真实结果。

## 结论与未验边界

- 支持官方 guard 位于工具主体之前、返回值不可被模型参数改写，按精确目标拒绝写入，成功路径只来自模型之外的宿主闭包。
- 静态 `grantedWorkId` 只用于隔离证明。真实 MediaDesk 仍需宿主从本轮原始用户输入核验对象和动作、生成一次性绑定并安全传递、消费/过期/撤权及重启处理；尚未实现宿主 IPC、原文确认、付费未知或跨账号实际操作，因此 A4 只取得政策边界工程前片。
- 未验证真实模型抗提示注入、工具结果后模型行为质量、生产插件打包或 Electron UI；临时原型不进入产品。
