---
status: isolated-electron-readonly-tool-pass
date: 2026-12-23
---

# MediaDesk 自研业务插件经官方 DSH 执行并调用真实只读宿主服务

## 组成

- `dsh-host-bridge.ts`：主进程持有的 `127.0.0.1` 随机端口 HTTP 能力桥。每次实例随机256位 bearer，常量时间比较；只接受 `POST /v1/works/recent`，body≤2048字节、limit整数1–20；其他路径404，未认证401，操作异常500通用错误。不是通用 RPC/文件/命令代理。
- `createConfiguredDshChat` 注册真实操作：宿主直接调用已有 `listBilingualDocuments(dataDir)`，在当前认证创作账号范围读取作品，只投影 `id/goal/updatedAt/xhs(title,revision,approval,cards)/x(text,revision,approval,posts)`。模型不能传账号ID，不返回余额、密钥或账号内部路径。
- `mediadesk-business.mjs`：MediaDesk自有官方Cordis插件资源，动态导入所加载官方DSH的 `@deepseek-ai/dsh-tools` helper；只注册 `works_list_recent(limit)`，请求宿主桥并返回官方输出 schema 声明的工作摘要。无 shell/文件/网络通用参数。
- 运行时仍先加载纯文档禁用策略，移除官方31个编码代理工具，再插入自有插件。生成的服务私有目录含 provider/plugin 覆盖，密钥与桥token仅在子进程环境；桥随服务关闭释放。

## 隔离真实 Electron 实测

`scripts/smoke-dsh-chat.mjs` 在隔离真实 Electron、活跃临时BYOK和显式隔离Node24.22.3/官方DSH上：

1. 从自有左栏发送普通消息。
2. 第一次模型请求的工具声明精确为 `["works_list_recent"]`，没有任何官方原生工具；Bearer为临时回环模型密钥。
3. 确定性回环模型自主选择发出 OpenAI tool call `works_list_recent({"limit":5})`。
4. 官方DSH工具流水线加载并执行自研插件；插件访问随机回环桥，宿主在隔离新账号读取真实作品库。新账号没有作品，因此真实投影为 `{"works":[]}`（空不等于伪造数据）。
5. 第二次模型请求真实包含 `assistant` 与 `tool` 角色；工具结果文本含 `"works":[`。模型据此生成最终中文多行回复并显示在自有左栏；DOM断言 `works_seen=true`。
6. 无renderer page/console error；退出后无官方进程残留；隔离home/data被测试清除。

此前 Electron 零工具普通聊天走查仍成立；现在官方默认能力被禁用，但自有审核插件可以按业务范围提供读工具。

## 尚未完成

- 仅一个只读工具 `works_list_recent`；隔离新账号返回空列表，尚未以有内容的真实作品验证标题/摘要展示，也未实现故事/委托/任务的整套接口。
- 还没有模型自主调用后的书面中间确认、写工具/付费/撤权；`HostGrantLedger` 尚未和插件/宿主桥消费贯通。
- 仍依赖 `/tmp` 隔离官方安装，不是真正随包/安装版；未真实供应商或模型质量验收，未做CUA人工观感终验。
- 工具结果在自有左栏目前只表现为最终助手回复；未展示可折叠调用轨迹、逐轮停止、资料引用或多会话。

## R26 增补：委托只读工具

宿主桥新增同一认证、同一边界规则的 `POST /v1/delegates/list`。主进程在 Electron 装配处把它绑定到既有 `BackgroundDelegateService.list()`（按当前认证账号过滤），只投影 `id/platform/status/updatedAt` 与可选候选标题/摘要；不返回旧 Harness 观测、最后错误内部文本或 accountId。自研插件新增第二个官方 `defineTool`：`delegates_list(limit)`，limit整数1–20默认10，仍只读，不创建/暂停/恢复/撤销/发布。重新跑真实Electron业务工具走查通过：模型工具声明精确为 `delegates_list`、`works_list_recent` 两项，模型调用作品工具的完整结果链保持正常。

## R27 增补：模型自主触发两个工具

同一隔离真实 Electron 会话先发作品请求，模型自主调用 `works_list_recent`；结果回传后，再发“查看后台委托 DELEGATES_R26”，模型自主调用 `delegates_list`。回环桩按角色真实响应：

- 共4次模型HTTP请求：作品决定/作品结果后回复/委托决定/委托结果后回复；每次Bearer为该次隔离BYOK临时key，tools精确为两个自有工具。
- 第3次请求仍可见第1轮作品工具历史，末角色为用户的新请求；第3次回复发出委托工具调用。
- 第4次请求含至少两条 `tool` 角色；工具文本同时含真实宿主投影 `"works":[]` 与 `"delegates":[]`，最终回复显示 `delegates_seen=true`。
- 空数组来自全新隔离账号的真实服务读回，不伪装非空账户；退出无官方进程残留。

仍待有内容隔离样本、跨账号尝试与错误/超时实机；本轮不提升产品验收等级。

## R28 增补：非空账号、内容投影与运行中切换隔离

扩展真实隔离 Electron 走查，使用产品自己的 IPC 创建两个本机创作账号并保存真实格式数据，不直接改数据库、不询问真实平台：

- 账号甲：通过 `creator:accounts create/select` 创建；通过 `studio:works bilingual-save` 保存含四页合法图层图卡的作品「隔离作品甲-R28」；通过 `schedule:local delegate-create` 在当前账号创建本地委托「隔离委托甲-R28」。
- 账号乙：同样保存「隔离作品乙-R28」并创建「隔离委托乙-R28」。两账号 ID 与两个作品 ID 分别不同。

活跃账号乙时重启真实 Electron，同一 DSH 会话及真实官方工具流水线：

1. 模型调用 `works_list_recent` 后，最新官方 tool 结果含乙标题与乙的创作目标，**不含甲的标题/目标**；最终回复携带 `works_account=B`。
2. 模型再调用 `delegates_list`，最新 tool 结果含乙的 `draftId`「隔离委托乙-R28」，不含甲的委托；最终回复 `delegates_account=B`。此前委托未产出候选稿时缺少可识别主题，因此真实投影补充了用户自己的安全字段 `draftId`（仍无内部 error、旧观测或 accountId）。
3. 在同一运行中 Electron/DSH 会话通过真实 `creator:accounts select` 切回甲；再询问作品，模型再次调用 `works_list_recent`，最新 tool 结果含「隔离作品甲-R28」、**不含乙作品**，最终回复 `works_account=A`。
4. 三次模型决策加三次最终生成共6次真实回环请求；每次工具声明仍仅两项自有工具，Bearer仍仅临时BYOK，无renderer错误/残留进程。所有账号与数据位于隔离home、测试结束清理。

桥增补单测：同一认证路由 `/v1/delegates/list` 仅返回 `limit` 内投影，无bearer拒绝401。桥/配置/IPC聚焦测试8/8。仍为固定回环模型、自建隔离样本，不能替代真实供应商模型、全部资料/任务或正式随包验收。
