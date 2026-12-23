# 官方后台执行跳过旧 worker 能力包装

`DelegateRunner` 新增 `directExecution`。`createBackgroundDelegateRunner` 在配置有效官方 DSH 时同时标记 `abortOnPause` 与 `directExecution`；`executeDelegateStep` 对此直接调用主进程 runner，不再启动旧 `harness-production-worker.mjs` 的 `delegate.execute` 能力包装。draft 仍由 `generateWithDsh` 启动真实官方 DSH 子进程并经隔离 runtime；research 仍调用现有 `creatorResearch`，但不再经过旧 worker 外壳。未配置官方的回退 runner 无标记，仍使用既有 worker 路径，旧文件未删除。

`BackgroundDelegateService` 仍以旧 HarnessRuntime journal/checkpoint 管理外部步骤状态，这是尚未迁出的调度壳；不能声称旧 Harness 已完全删除。真实执行草稿由官方 DSH 子进程承担。

## 验证

- `delegate-runtime-orchestration` 的官方直执行测试传 `directExecution:true` 且 workerEntry 为不存在的旧 worker 路径；两步骤仍真实完成，证明不会尝试启动该包装。相关 worker/orchestrator 聚焦10项全通过，类型与Lint通过。
- 开发 Electron 完整隔离链通过：后台官方请求4、旧后台请求0；R34/R35官方草稿实际completed，R35暂停后恢复第二草稿完成；交互确认、排期取消、卡片重排保持。
- 重建未签名打包应用同一完整链通过（见本轮最终记录）。

## 未完成

research仍非官方代理研究，外层旧 Harness checkpoint/journal/存储仍参与，旧worker文件与旧回退保留。真实供应商、故事批准/改稿、逐轮取消、跨进程恢复、签名分发与CUA终验未完成。
