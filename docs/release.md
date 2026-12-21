---
created: 2026-12-07
updated: 2026-12-07
---

# MediaDesk 发布与签名

本文件面向维护者，说明品牌图标、代码签名、公证与发布流水线。

## 1. 版本策略

- 保持 `0.1.1xx`，直到创作者核心链路在真机实测通过后进入 `0.2.0`；`v1.0.0` 是公开发布门禁。
- 版本号来源：根 `package.json`（同时同步 `package-lock.json` 与 `packages/dsh-plugin/src/plugin.ts` 清单）。
- 不要把版本号写死进文档或代码；发布标签使用 `v<version>`。

## 2. 品牌图标

桌面图标由 PWA 同一品牌标（`apps/pwa/icon.svg` 的蓝色圆角方块 + 白色 M）生成：

```bash
node scripts/generate-icons.mjs
```

输出到 `build/`：

- `icon.png` — 1024×1024 主图
- `icon.icns` — macOS（含 16–1024 多尺寸）
- `icon.ico` — Windows（16/32/48/64/128/256 PNG 条目）

生成器仅使用 `node:zlib` 与手写 PNG/ICNS/ICO 容器，无原生依赖、跨平台、输出确定（相同输入逐字节一致）。`tests/release-assets.test.ts` 会重新生成并比对哈希，同时校验容器头与构建配置。修改品牌标后重新运行并把 `build/` 下三个文件一并提交。

`electron-builder.yml` 显式引用：

```yaml
mac:
  icon: build/icon.icns
win:
  icon: build/icon.ico
```

## 3. macOS 签名与公证

`electron-builder.yml` 已启用：

```yaml
mac:
  hardenedRuntime: true
  gatekeeperAssess: false
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.inherit.plist
```

`.github/workflows/release.yml` 的 `build-macos` 任务按密钥是否存在自动选择：

1. 存在 `MAC_CSC_LINK`（Developer ID Application 证书，base64 或路径）：
   - 设置 `CSC_IDENTITY_AUTO_DISCOVERY=true`，electron-builder 导入证书并签名（`hardenedRuntime` + entitlements）。
2. 同时存在 `APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`：
   - 追加 `-c.mac.notarize=true`，对 `.app` 进行公证并装订票据。
3. 未配置证书：
   - 回退为未签名快照（`-c.mac.identity=null`），保证 fork/无密钥环境仍可构建。

需配置的仓库 Secrets：

| Secret | 说明 |
| :--- | :--- |
| `MAC_CSC_LINK` | Developer ID Application `.p12` 的 base64 或可访问路径 |
| `MAC_CSC_KEY_PASSWORD` | `.p12` 密码 |
| `APPLE_ID` | Apple ID 邮箱 |
| `APPLE_APP_SPECIFIC_PASSWORD` | App 专用密码（非账号密码） |
| `APPLE_TEAM_ID` | 10 位 Team ID |

> 也可改用 App Store Connect API Key，但需把 `.p8` 落盘后通过 electron-builder 的 API Key 选项传入；当前流水线默认使用 Apple ID + App 专用密码路径。

## 4. Windows 代码签名

`electron-builder.yml` 使用 SHA-256 签名算法（`win.signingHashAlgorithms: [sha256]`）。`build-windows` 任务：

- 存在 `WIN_CSC_LINK` 时导入证书并对 `.exe` 签名；
- 否则以 `CSC_IDENTITY_AUTO_DISCOVERY=false` 产出未签名快照。

| Secret | 说明 |
| :--- | :--- |
| `WIN_CSC_LINK` | Windows 代码签名证书 `.pfx` 的 base64 或路径 |
| `WIN_CSC_KEY_PASSWORD` | `.pfx` 密码 |

## 5. Linux 与发布门禁

- Ubuntu 任务运行完整 `./scripts/verify.sh`（lint、dead-export、错误码、typecheck、单测、构建、Playwright Electron E2E、密钥扫描）并打包 DSH 插件与伴侣服务。
- macOS/Windows 任务依赖该任务通过后才构建安装包。
- 标签 `v*` 触发 `publish-github-release`，汇总三端产物并生成 Release Notes。
- 本地等价命令：

```bash
npm run build
npm run dist:mac     # macOS
npm run dist:win     # Windows
npm run dist:dir     # 未签名目录构建（冒烟）
```

## 6. 发布前检查清单

- [ ] `./scripts/verify.sh` 退出码 0
- [ ] `node scripts/generate-icons.mjs` 无差异（图标已提交）
- [ ] 版本号三处一致
- [ ] macOS 包通过 `codesign --verify --deep --strict` 与 `spctl --assess`
- [ ] Windows 包在 `signtool verify /pa` 下通过
- [ ] 安装包首次启动可配置 BYOK、登录平台、拉取 MCP 草稿并完成一次 Draft-First 推送
- [ ] 伴侣服务仅绑定回环/私有地址，配对与吊销可用
