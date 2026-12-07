# MediaDesk 用户指南

MediaDesk（creatorhub-desktop）是面向独立创作者与自媒体人的本地 AI 创作工作台。所有草稿、账号会话、STYLE.md 与简报默认只保存在本机，云模型调用使用你自己的 API Key（BYOK）。

> 核心闭环：外部 MCP 只读拉稿 → STYLE.md 左聊右改 + 段落 Diff + 合规 Guardrail → 一键公众号内联排版 / 小红书 3:4 卡片导出 → 串行 Draft-First 推入各平台草稿箱 → 排期唤醒 → iPhone PWA 远程审阅。

---

## 1. 安装与启动

### 正式安装包

- **macOS**：下载 `MediaDesk-<version>.dmg`（Apple Silicon / Intel），拖入「应用程序」。正式签名版本会显示 Developer ID 发行者并通过 Apple 公证。
- **Windows**：下载 `MediaDesk-Setup-<version>.exe`（安装版）或 `MediaDesk-<version>.portable.exe`（便携版）。
- **iPhone PWA**：不需要 App Store。由桌面端伴侣服务提供，见第 8 节。

> 本地快照或未签名构建首次打开时，macOS 可能提示「无法验证开发者」，请右键 →「打开」；Windows SmartScreen 选择「更多信息」→「仍要运行」。正式发布包应带签名，若下载渠道提供签名校验值请先核对。

### 从源码运行（开发）

```bash
npm ci
npm run build
npm run dev            # electron-vite 开发模式
./scripts/verify.sh    # lint + typecheck + tests + build + E2E + secret scan
```

数据目录位于 Electron `userData`（macOS 为 `~/Library/Application Support/MediaDesk`）。存储为单个 SQLite 数据库（Node 24 `node:sqlite`，WAL），首次启动会自动迁移旧版 JSON 数据；迁移失败会整体回滚并报错，不会留下半迁移状态。

---

## 2. 首次配置：BYOK 大模型

1. 打开「账号」面板 →「BYOK LLM 配置」。
2. 选择预设或手动填写：
   - **DeepSeek**：`https://api.deepseek.com/v1`，模型 `deepseek-chat`
   - **OpenAI**：`https://api.openai.com/v1`，模型 `gpt-4o-mini`
   - **Ollama 本地**：`http://127.0.0.1:11434/v1`，模型如 `qwen2.5`
3. 填入 API Key，点击「测试连接」。失败会显示脱敏后的具体原因（401 鉴权、429 限流、网络、超时或响应格式错误），不会记录或展示密钥。
4. Key 仅加密保存在本机 Vault，不会上传到 MediaDesk 服务器。本地数据同步、BYOK 调用、MCP 拉取、工坊编辑导出、Draft-First 推送与本地 API 永久免费。

---

## 3. 平台账号与会话

支持 8 个平台：微信公众号、小红书、抖音、微信视频号、人人都是产品经理、少数派、优设、X。

- 「账号」页点击平台卡片会打开隔离的登录窗口（独立 `persist:mediadesk-<platform>` 会话）。
- 扫码/登录完成后，会话状态变为「已登录」；遇到验证码、滑块、短信或身份验证时，窗口会前置并标记「需要人工验证」，MediaDesk 不绕过任何风控。
- 会话 Cookie 只允许来自平台官方域（如 `.sspai.com`、`.woshipm.com`、`.uisdc.com`、`.weixin.qq.com`），其余域一律丢弃。
- 已登录会话可用于拉取账号指标（粉丝数、近 7 日浏览/播放），页面上下文请求由真实 Chromium 会话签发（包括平台自身签名与 HttpOnly Cookie）。

### Phase-2 平台说明

| 平台 | 指标来源 | 草稿推送 |
| :--- | :--- | :--- |
| 微信视频号 | 视频号创作者后台同源接口 | 需要会话提供的已核验 HTTPS 草稿端点 |
| 人人都是产品经理 | 创作者资料同源接口 | 需要会话提供的已核验 HTTPS 草稿端点 |
| 少数派 | 用户资料同源接口 | 需要会话提供的已核验 HTTPS 草稿端点 |
| 优设 | 创作者资料同源接口 | 需要会话提供的已核验 HTTPS 草稿端点 |

MediaDesk 从不猜测或硬编码未经验证的编辑器接口；缺少已核验端点时，Draft-First 会以明确错误停止，而不是静默假装成功。

---

## 4. 外部 MCP 只读拉稿（Pull-Only）

1. 打开工坊的 MCP 抽屉，粘贴以下任一形式：
   - MCP Server URL
   - 本地命令（stdio）
   - JSONC 配置片段
   - `claude` CLI 配置
2. MediaDesk 解析并连接服务器，只启用读取类工具；写入类工具在界面上显示为禁用，调用会被拦截。
3. 选择 Notion / Google Docs / Obsidian 文档，一键导入为工坊草稿（Markdown）。
4. **MCP 严格只读**：MediaDesk 永不改写 Notion/Docs 原文，也不向你未授权的外部服务写入。

---

## 5. 工坊：STYLE.md、对话改写与 Diff

- **STYLE.md**：你的写作风格基线。打开编辑后先载入已保存内容；未修改直接保存不会清空。
- **左聊右改**：左侧与 AI 多轮对话，右侧保持草稿。AI 返回的是**段落级 Diff 提案**，不会直接改稿；逐段「采纳/拒绝」后再应用。
- **冲突保护**：草稿基线在提案后发生变化时，应用会返回冲突，你需要基于最新内容重新生成，避免覆盖手工修改。
- **Guardrail**：按目标平台检查敏感词、外链白名单、标题/正文字数上限与图片可用性。命中阻断项时不会推送。
- **公众号排版**：一键生成可直接粘贴的内联样式 HTML（含双 MIME 剪贴板）。
- **3:4 卡片**：按平台风格分页导出小红书 3:4 卡片图。

### Guardrail 平台上限（节选）

| 平台 | 标题上限 | 正文上限 | 外链白名单 |
| :--- | ---: | ---: | :--- |
| 微信公众号 | 64 | 20000 | `mp.weixin.qq.com` |
| 小红书 | 20 | 1000 | 无 |
| 抖音 | 55 | 1000 | 无 |
| 微信视频号 | 30 | 1000 | `channels.weixin.qq.com`、`weixin.qq.com` |
| 少数派 | 40 | 20000 | `sspai.com` |
| 人人都是产品经理 | 40 | 20000 | `woshipm.com` |
| 优设 | 60 | 20000 | `uisdc.com` |
| X | 280 | 25000 | `x.com`、`twitter.com` |

---

## 6. Draft-First 串行推送

- 所有推送都是**草稿箱写入**，`autoPublish` 永远为 `false`；MediaDesk 绝不会自动点击发布按钮。
- 支持单平台与批量串行推送。每个平台独立记录成功/失败；失败不会中断其余平台，也不会把失败伪装成成功。
- 推送前自动执行 Guardrail；命中阻断时该目标进入「需要处理」状态。
- X 仅提供「复制推文」与系统级打开 composer，不存在自动发布路径。
- 若平台返回 401/403，会话标记为过期，需要重新登录。

---

## 7. 排期与唤醒补偿

- 在「排期」页创建定时任务，选择草稿、目标平台与时间。
- 调度器每 60 秒扫描一次；电脑休眠后唤醒会立即补偿错过的任务。
- 成功补偿会触发原生系统通知与 Dock/任务栏角标；24 小时前的陈旧任务会被跳过。
- 若 Guardrail 预检失败，任务标记「需要处理」，不会推送，也不会重复通知。

---

## 8. 伴侣服务与 iPhone PWA

1. 「账号」→「伴侣服务」，选择绑定模式：
   - **localhost**：仅本机
   - **Tailscale / 私有局域网**：只绑定具体的私有地址
   - 服务**永远拒绝** `0.0.0.0` 与公网地址。
2. 生成一次性配对：5 分钟内有效、6 位配对码、5 次失败即作废。
3. iPhone 与电脑同网后，用 Safari 打开显示的地址，扫码或手动输入配对码；会话 Token 保存在 IndexedDB，30 天有效，可在桌面端按设备立即吊销。
4. 安装到主屏幕后可作为 PWA 使用：今日简报、勿扰安静时段、草稿列表、3:4 预览、远程改写与 Draft-First 推送。离线时显示降级横幅，不产生未处理异常。

---

## 9. DeepSeek Harness（DSH）插件

一条命令安装：

```bash
npx mediadesk-dsh-install
```

安装器会自动发现 `$DSH_HOME`、写入有效清单，并生成仅绑定 `127.0.0.1` 的本地 API Key，无需手工编辑。安装后 DSH 可通过 4 个 MediaDesk 工具访问本地能力（拉稿、生成简报、导入 MCP、Draft-First）。错误的 API Key 一律返回 401。

可选参数：`--dsh-home <path>`、`--api-key <key>`、`--server-url <url>`、`--bundle <path>`。

---

## 10. 安全与隐私

- 账号 Cookie、API Key、设备 Token 均加密保存在本机；错误信息与日志不会包含密钥或 Cookie 原文。
- 伴侣服务强制鉴权，默认只绑定回环或私有地址；配对码一次性、限时、限次。
- 外部 MCP 只读；Draft-First 只写草稿；不绕过 CAPTCHA/滑块。
- 你可以随时在「账号」页吊销伴侣设备、删除本地数据目录以重置。

---

## 11. 常见问题

| 现象 | 处理 |
| :--- | :--- |
| AI 回复提示未配置 Key | 在「账号 → BYOK LLM 配置」填入 Key 并点「测试连接」。 |
| 401 / 会话过期 | 重新打开该平台登录窗口完成登录。 |
| 429 / 限流 | 稍后重试或更换模型/配额。 |
| 推送提示缺少已核验草稿端点 | 该平台需要先建立可核验的编辑器会话；MediaDesk 不会猜测接口。 |
| iPhone 打不开伴侣页面 | 确认同一网络、选择正确绑定模式，且桌面端伴侣服务已启动。 |
| 迁移后旧草稿不见了 | 检查启动日志中的迁移错误；迁移失败会回滚且不封存标记，可修复后重试。 |

更多发布与签名细节见 [release.md](./release.md)。
