---
status: isolated-unsigned-package-engineering-pass
date: 2026-12-23
---

# 固定官方 DSH 运行时随包与独立 macOS 应用实测

## 可复现构建输入

- `scripts/bundle-dsh-runtime.mjs` 从版本锁定输入安装固定官方 `@deepseek-ai/dsh@0.3.0-rc.4`（精确依赖）与 `node@24.22.3`，生成到已忽略的 `apps/desktop/resources/dsh/runtime/`，不把数百MB依赖或平台二进制提交进源码。
- `runtime-input/package.json` 与 `runtime-input/package-lock.json` 固定根依赖和全部传递包完整性哈希。Lockfile 从本轮之前已实际验证的隔离官方安装规范化，解析到官方 DSH `0.3.0-rc.4`，共738个 package lock记录；本次 `npm ci --omit=dev` 实际安装667包。
- 安装保留官方正常生命周期脚本，曾误用 `--ignore-scripts` 导致 Node 二进制未下载，脚本的精确路径/版本校验拒绝成功；修正后正常安装，最终 Node 实际运行 `--version` 为 `v24.22.3`。
- 清单 `runtime/manifest.json` 记录官方包名、精确版本、MIT元数据、固定Node版本、平台架构和相对入口。官方 DSH 与 Node 架构子包自带 LICENSE 随目录保留。
- `electron-builder.yml` 仅把生成的 `runtime`、策略覆盖文件和自研插件放入 `Contents/Resources/dsh/`。生成目录体量约931MB，macOS arm64未签名目录包约1.4GB。

## 打包与隔离产物

运行 `npm run build` 后，以 `electron-builder --dir -c.mac.identity=null -c.directories.output=release-dsh-bundle-smoke` 构建到独立忽略目录。未覆盖既有 `release`，未安装到 `/Applications/MediaDesk.app`。

核对实际 `.app/Contents/Resources/dsh` 含：

```text
mediadesk-policy.patch.yml
plugins/mediadesk-business.mjs
runtime/manifest.json
runtime/node/node_modules/node/bin/node  (可执行)
runtime/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js
```

打包应用内 Node 运行版本为 v24.22.3，manifest 为官方 DSH 0.3.0-rc.4、MIT、darwin/arm64。

## 测试

- 用**新捆绑目录**的绝对 Node/官方入口作为监督器集成输入，原监督器/服务两项官方集成2/2通过；新打包路径解析单测确认只选固定资源路径并忽略开发env覆盖。
- 聚焦配置/桥测试6/6通过；`lint` 最初误扫第三方运行时的 `@anthropic-ai/sdk` 源码，后将生成目录明确排除自研检查器；自有源码检查、typecheck、knip均通过。
- 真 `.app` 可执行作为 `MEDIADESK_PACKAGED_BIN` 运行 `scripts/smoke-dsh-chat.mjs`，**不传** `MEDIADESK_DSH_OFFICIAL_NODE/ENTRY` 或任何 `/tmp` 运行时路径。脚本以 packaged 模式只运行隔离用户目录和回环模型。
- 打包应用完整通过：真实产品IPC创建甲乙账号/非空作品/本地委托；两次自研只读工具自主调用；乙仅见乙数据；同会话切回甲仅见甲作品；6次模型回环请求；tools仅两项；无renderer错误、无官方进程残留。

这补齐“官方运行时真正放入应用包并由已打包主进程解析”的工程证据；此前 Electron 走查依赖显式 `/tmp` 运行时。

## 边界

- 仅本机 darwin-arm64 工程目录包；不是兼容 x64/Windows/Linux 的矩阵，也不是DMG/ZIP发布或签名公证安装版。Electron可执行仅自带链接签名/ad-hoc，无Developer ID、公证或 Gatekeeper 分发验收。
- 模型与供应商仍是隔离确定性回环；工具仍只读，不含写入授权、故事/任务完整接口、取消/重排或真实模型质量。
- 生成大目录/包被git忽略，最终分发仍需在正式打包流水线执行固定版本安装、校验、许可清单与供应链/安全审查；未做独立供应链审计。
