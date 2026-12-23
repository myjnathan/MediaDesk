# Change: 后台委托经生产 Worker 与宿主能力桥执行

## Why

H4-R4 只有核心能力桥与 fixture；Electron 生产后台仍由主进程 host runner 直接执行真实检索/模型。H4-R5 接线真实生产 worker，使其发起 delegate.execute 能力请求，宿主重读活动委托/账户/prior 后执行真实 runner，并随应用构建与 extraResources 发布。

## What Changes

- Electron shell 后台服务注入 `resolveProductionWorkerEntry`；开发取 emitted sibling，打包优先 resources 下 extraResources；构建插件 emit worker，builder 资源表发布。
- 生产 adapter `executeDelegateStep` 在配置 workerEntry 时用真实权限子进程调用生产 `.mjs`。worker 只校验并转发 step；`allowWorkspaceRead:false` 去掉 cwd workspace 读授权，仅允许 entry 自身。宿主 handler 绑定外层 step、单次调用、重读活动委托/账户并从宿主检查点取 prior。
- 父进程不采用 worker stdout 业务对象，只返回成功宿主 handler 保存的 hostResult；错配、重复、未完成或非对象结果显式失败。Electron worker env 设置 ELECTRON_RUN_AS_NODE。
- 真实 worker 集成测试覆盖正常两步、无效入口零 runner、暂停取消宿主模型 signal；恶意 worker 测试覆盖错配零调用、重复仅一次且拒绝、stdout 篡改无效；关闭 workspace read 仍可桥调用但直读被拒。

## Capabilities

### New Capabilities
- `delegate-production-worker`: 后台生产执行经真实 worker、绑定宿主能力与最小文件权限，并随打包产物发布。

### Modified Capabilities

## Impact

改后台服务/运行时适配、Electron shell/config、core worker `allowWorkspaceRead`、打包资源及测试。故事生产 worker 化、桌面可观察状态与打包后实际后台实测仍未完成；无真实模型凭证或账号访问，无网络隔离声明。
