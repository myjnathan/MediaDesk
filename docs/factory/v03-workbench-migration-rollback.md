# MediaDesk v0.3 官方工作台迁移与回退说明

## 当前等级

本地工程验证、本地未签名目录打包与本地 ad-hoc 验证完成。不是正式发布版：

- 默认创作入口仍为旧工作区；官方工作台通过设置中的可选开关隔离启用。
- 真实授权供应商模型质量、完整业务动作链、C4 第三方弹窗正式接线未放行。
- `publishable:false`，没有 Developer ID 签名或 Apple 公证。

## 启用官方工作台

1. 使用本地开发 Electron 或由 `npm run dist:dir` 生成的本地目录应用。
2. 打开 MediaDesk 设置。
3. 点击“启用官方工作台”。
4. MediaDesk 保存本机入口偏好并重载窗口。
5. home 右侧显示受管官方原生 view；旧 `ConversationPane` 与输入框卸载，避免并行两个可写聊天会话。
6. 资料、作品、任务顶部导航和其他业务页继续保留。

本机偏好键：

```text
localStorage["mediadesk.workbench.enable"] = "1"
```

该偏好只控制当前设备入口，不迁移作品、账号、模型凭据或账号授权。

## 运行时解析

- 打包应用：`resourcesPath/dsh/{runtime,plugins,mediadesk-policy.patch.yml,web-extension}`。
- 开发：`cwd/apps/desktop/resources/dsh`。
- 官方运行时固定为随包 DSH `0.3.0-rc.4`、Node `v24.22.3`。
- 控制器校验固定 manifest 后才启动；认证入口只在 main 内存消费一次，不写入报告或渲染器状态。
- 只读 `web-extension` 在隔离临时 `DSH_HOME/profiles/web` 中初始化并加载；失败映射 `EXTENSION_SETUP_FAILED`，不会回退到旧 Harness 或自动重启。

## 单一会话与层级

- 官方工作台启用时，旧自写聊天栏完全卸载；顶部导航和其他业务页保留。
- 打开 MediaDesk 抽屉、候选审阅 dialog 时先请求隐藏原生 view；关闭后恢复。
- 离开 home 先隐藏并 dispose，返回时按生命周期队列重新启动新装配。
- 应用主 frame 重载或导航时 main 侧触发 dispose，避免遗留官方进程。
- 同一时刻只运行一个受管官方工作台实例；失败仅允许用户显式重试。

## 回退

### 图形入口

1. 打开设置。
2. 点击“关闭官方工作台并返回旧创作区”。
3. MediaDesk 保存关闭偏好并重载窗口。
4. 旧 `CreationWorkspace` 与旧对话输入恢复；官方工作台卸载、官方进程停止。

### 开发／排障

```text
移除或设为 "0": localStorage["mediadesk.workbench.enable"]
重新加载窗口
```

必要时完全退出并重新启动 MediaDesk。当前不会自动删除旧数据、旧作品或旧配置。

## 验证命令

```text
./scripts/verify.sh
node scripts/smoke-dsh-workbench-ui.mjs docs/factory/runs/dsh-workbench-ui-smoke-20261224.json
MEDIADESK_PACKAGED_BIN="$PWD/release/mac-arm64/MediaDesk.app/Contents/MacOS/MediaDesk" \
  node scripts/smoke-dsh-workbench-ui.mjs docs/factory/runs/dsh-workbench-ui-packaged-smoke-20261224.json
```

构建清单与签名报告：

```text
node scripts/report-packaged-build.mjs release/mac-arm64/MediaDesk.app docs/factory/runs/mediadesk-packaged-build-manifest-20261224.json
node scripts/sign-macos-artifact.mjs local-adhoc release/mac-arm64/MediaDesk.app docs/factory/runs/mediadesk-macos-local-signing-20261224.json
```

`local-adhoc` 仅本机临时验证，不可分发。正式签名模式缺凭据或尚未实现时会退出并不调用签名／公证工具。

## 明确未验范围

- 不读取正式 Vault，不打印或提交凭据。
- 不调用真实供应商模型；回环夹具、官方隔离运行时测试和清单不等于真实模型质量。
- 不把本地未签名目录应用写成正式安装包、已公证或已发布。
- 不把扩展注册 marker 或只读组件 VM 测试写成真实工具调用／候选批准／业务确认链通过。
- C4 第三方弹窗正式接线保持 No-Go；不自动启用连接器、插件、付费服务或模型能力。
