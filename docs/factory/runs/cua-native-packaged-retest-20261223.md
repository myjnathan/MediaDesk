# Computer Use 原生实机复测：未签名打包 MediaDesk 普通聊天与工具自主调用

## 条件

2026-12-23 20:06 后重新实测 `cua.getCapabilities()`：macOS，accessibility/screenRecording true，systemInput true，**sessionLocked:false**。用临时 `/tmp/cua-media-hold.mjs` 经 Playwright 启动重建后的未签名 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`，mkdtemp HOME/profile/data，回环确定性 OpenAI-compatible 桩，隔离账号“CUA验收账号”和一条隔离作品“CUA隔离作品”；不触碰正式应用/账号/数据。

原生 CUA `listApps` 发现运行 pid 实例 identity 指向该打包应用。首次窗口不在可见桌面，原生窗口定向点击未进入；`app.activate()` 后重新选择当前窗口，`getWindows` 报告 `isOnScreen:true,onCurrentSpace:true`。窗口截图见图。

## 实机操作与结果

- CUA 原生窗口定向点击 Muse 输入框，`app.typeText("CUA_NATIVE_TEST 你好")` 后截图显示输入文字实际进入左侧输入框。
- `app.pressKey("Return")` 原生回车发送；约3秒后截图显示左侧用户消息“CUA_NATIVE_TEST 你好”和真实官方 DSH 回复：
  `ELECTRON-R25-中文回复 / 第二行保持换行；works_seen=true；works_account=A`。
- 同一截图显示左栏“普通对话由 DeepSeek Harness 直接回答。”、Muse 绿色状态点、fixture-chat，以及右侧真实打开的本机隔离作品四卡与未批准内容。该回合模型桩按请求工具自主调用 MediaDesk `works_list_recent`，读取当前账号 A 的作品；不是测试直接写 UI DOM。
- CUA 是原生窗口截图/点击/键盘；Playwright 仅用于临时启动夹具与预置隔离数据，未执行本次输入或发送。

原始截图（CUA 返回存储对象复制）：
![Computer Use 原生截图：隔离打包应用普通聊天与工具调用](cua-packaged-retest-20261223.webp) → 文件 `evidence/cua-native-ordinary-chat-20261223.webp`，2528×1659，SHA-256 请以文件实算为准。

## 清理与边界

临时夹具／全部子进程与官方 DSH 运行进程终止，临时 HOME `md-cua-native-r2YcA8`、脚本、日志、pid 文件已删除，无残留。本次证明原生 CUA 在解锁后可操作真实未签名打包应用并产生正常聊天+受控业务工具读取；不证明完整人工走查所有写入确认视觉、真实模型、旧外围迁移、多阶段恢复、正式签名分发。未提交推送。
