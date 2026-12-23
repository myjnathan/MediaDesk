# MediaDesk 0.1.122 本机安装交付

## 验收后安装

用户明确授权验收后卸载本机应用并安装最新可用包。2026-12-23 第70轮执行。候选 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`，0.1.122 arm64，app.asar SHA-256 7c9c2c1c78aa7bfa3df942190c58bb404fa53232cb7d15ad6911bdfa3a2719cd。

安装前发现候选原始 ad-hoc 签名无法通过 deep strict 校验（code has no resources...）；对生成产物执行 `codesign --force --deep --sign - --timestamp=none` 后严格校验通过，Identifier=com.nathan.mediadesk，Signature=adhoc，app.asar不变。重签候选先完整隔离 Electron smoke通过，再执行安装。

## 替换与回滚

安装前确认无 MediaDesk 运行进程。旧 `/Applications/MediaDesk.app` 移到临时回滚路径，使用 ditto 安装重签候选至 `/Applications/MediaDesk.app`；失败则删除新版并移回旧版。安装后 codesign --verify --deep --strict 成功、版本0.1.122、Mach-O arm64、installed_asar 与候选一致。以 `/Applications/MediaDesk.app/Contents/MacOS/MediaDesk` 运行隔离打包业务链冒烟通过，之后删除旧版回滚备份。正式应用数据未用于冒烟。

正式用户数据 `~/Library/Application Support/MediaDesk`：安装前后 birth=2026-12-06 17:10:18、mtime=2026-12-23 17:06:34、size=608完全相同；仍保留18项 MediaDesk / MediaDesk-backup 名称。未触碰真实平台账号。

## 限制

安装的是本地已验收的 Developer ID 未签名/未公证 ad-hoc 构建，不是分发签名正式版。真实供应商模型质量费用等按 Goal 保留外部证据缺口；旧 HarnessRuntime journal/checkpoint、research 旧函数、旧 worker、回退路径仍存在。核心生产官方 DSH 普通聊天、自主业务工具、官方后台生成/暂停恢复撤销、逐轮停止新会话、受控业务写入和原生 CUA 实机验收已有证据；安装后未以正式用户数据启动真实模型调用。
