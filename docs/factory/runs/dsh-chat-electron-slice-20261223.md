---
status: isolated-electron-engineering-pass
date: 2026-12-23
---

# MediaDesk 自有左栏 × 官方 DSH：隔离真实 Electron 普通聊天

## 生产接线

- `dsh-chat-runtime.ts` 从当前活跃 BYOK 供应商取 `model/apiFormat/baseUrl`，密钥只放子进程环境 `MEDIADESK_DSH_PROVIDER_KEY`；生成的 `provider.patch.yml` 在隔离 data 的 `agent-runtime/`，权限0600且不含密钥。
- 打包路径只接受固定 `resources/dsh/{node,runtime,mediadesk-policy.patch.yml}`，缺任一即不可用；开发/E2E 用显式绝对隔离路径。没有把 `/tmp` 路径写入产品默认。
- `electron-shell.ts` 按活跃配置创建服务，受信 `webContents.send("dsh-chat:snapshot", snapshot)` 推送，生命周期关闭先优雅关 DSH；未配置时处理器仍诚实不可用。`electron-builder.yml` 已纳入策略覆盖文件；完整 Node/DSH 包尚未捆绑。
- 自有 `useDshChat` 仅经 preload 命名事件与 `dsh:chat` status/send 通信；`DshConversationPane` 复用 MediaDesk 现有左栏样式，不复制官方前端代码。运行时不可用保持旧左栏，不冒充已切换。

## 真实 Electron 结果

`scripts/smoke-dsh-chat.mjs` 使用现有 `launchSmoke` 隔离真实 Electron，显式传入隔离 Node24.22.3 与官方 DSH，外部回环确定性模型响应中文多行文本：

1. 第一进程通过真实 `llm:set-config` 保存临时 BYOK：`fixture-chat`、回环 baseURL、临时 key；确认 `dsh:chat` 不可用，关闭。
2. 第二进程使用同一隔离 user/data 启动，主进程解析活跃配置与官方路径，`dsh:chat.status.available=true`、phase=`stopped`。
3. 真实渲染器出现自有 `[data-dsh-chat="ordinary"]` 左栏，填写并点击发送。
4. DOM 出现用户原文与真实官方回复 `ELECTRON-R25-中文回复\n第二行保持换行`；输入恢复可用。
5. 回环模型请求一次，Bearer 为临时密钥，`tools.length=0`，首次请求含 user、不含其未来 assistant 回复。
6. 隔离 data 的 `agent-runtime/provider.patch.yml` 含 `fixture-chat` 路由且不含临时密钥；无 renderer page error/console error。
7. 退出后检查无残留官方 DSH 进程。测试结束删除隔离 home/data；不接触正式数据或真实平台。

## 未验与边界

- 仍依赖显式隔离 `/tmp` 官方安装，不是正式安装包/ASAR 外资源/签名公证或统一发布验证；真实供应商、非 openai-completions 格式实机未验。
- 新左栏在运行时可用时接管普通聊天，但当前只有纯文本、零模型工具。没有 MediaDesk 业务工具、逐轮停止按钮（运行中按钮明确禁用且不伪称可停）、资料引用、多会话恢复或独立思考控制。
- 复用了旧左栏外观与 partner 设置，不表示产品完成验收；旧故事/委托路径未迁，真实模型质量、CUA人工观感与最终打包仍待。
