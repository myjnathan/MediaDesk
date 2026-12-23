# Design: Harness session、sandbox 与 worker

## 来源与取舍

- DeepSeek Harness `dsh-session` / `dsh-session-checkpoint-policy` / `dsh-goal-round-driver`：会话是带顺序号的追加事件，先落检查点再推进下一轮；持久化失败停止推进，不用模型内部状态做恢复依据。
- DeepSeek Harness `dsh-sandbox-policy` / `dsh-sandbox-local`：默认 `read-only`，显式 `workspace-write`，策略解析与执行前重新校验工作区根。
- DeepSeek Harness `dsh-exec-host` / `dsh-session-persistence-sqlite`：主进程拥有控制面、worker 只收请求并返回协议响应；worker 资源由宿主限额和回收。
- PAI 本地规则：实现与独立只读复核分离，未知外部结果不自动重放。

不直接复制 DSH 的 Cordis/Loader 或数据库架构：MediaDesk 当前是 Electron + 独立 core，先复用现有 `StorageDriver`，保持核心模块零 Electron 依赖。

## 模块边界

| 文件 | 责任 |
|---|---|
| `packages/core/src/harness/types.ts` | 会话、步骤、事件与错误类型 |
| `packages/core/src/harness/session.ts` | 事件校验、折叠、追加与持久化快照 |
| `packages/core/src/harness/sandbox-policy.ts` | 工作区根规范化与逐调用复验 |
| `packages/core/src/harness/worker.ts` | Node 权限旗标启动、路径通配拒绝、最小环境、协议、超时/输出/进程组终止 |
| `packages/core/src/harness/runtime.ts` | 意图先落盘、同进程会话单飞、恢复、暂停/恢复/取消、显式重试 |

## 已知边界

- Node 权限模型约束受信 worker 的文件读写和子进程能力；本轮不声称限制网络，也不代替操作系统级沙箱。入口脚本属受信加载代码，不能含秘密且禁止位于可写根内。真实不可信模型生成代码接入前必须补 OS 级隔离。
- 同一进程内同一 `StorageDriver` 实例的持久化锁与会话单飞已通过测试；跨进程并发写同一会话仍是未支持边界。Windows 进程树回收也缺少本机实测。
- 本轮完成纯 core + 真实子进程/持久化验收；不接入现有故事生成与后台委托 UI，不改 IPC 数量。
