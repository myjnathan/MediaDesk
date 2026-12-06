# 开源真实能力对齐基准（Wechatsync + OpenCLI + BYOK LLM + 本地新建草稿）

本基准为 `slice-8-real-capabilities-and-drivers` 提供经验证的开源真实代码参照（禁止继续使用此前手造的占位路径如 `/api/creator/draft` 或 `收到：...` 假回复）。

---

## 1. 解除 BYOK LLM 阻塞 & 接通全链路真对话（高优先）
1. **移除 `briefing:generate` 的旧 Pro 阻断**：
   - `apps/desktop/src/main/index.ts` 中 `briefing:generate` 不得因 `deps.ledger.tier === "free"` 拒绝本地自备 API Key（Open-Core 原则：只要配置了 `LLM_API_KEY_ID` 即可直接生成并持久化简报到 `runtime`；同时保留原有显式测试兼容或改为 `quota/byok` 检查策略——注意同步更新 `tests/electron-ipc.test.ts` 中对旧 `PRO_PLAN_REQUIRED` 的断言！）。
   - 同时放宽 `briefing-engine.ts` 默认 `DEFAULT_MAX_TOKENS = 4096`、`DEFAULT_TIMEOUT_MS = 60000`，并处理好上游 `401/403/429/5xx` 非泄露报错信息。
2. **左侧自由对话接通真实 BYOK LLM**：
   - `chat-reply` 子代理（`main/index.ts`）不得返回 `"收到：${message}"` 假回显；必须读取 Vault 内 BYOK API Key + `STYLE.md` + 最近快照/简报/草稿摘要上下文，真正调用 `llmClient.complete(...)` 返回真实 AI 回复！若未配置 API Key，返回清晰中文引导「请先在「账号 -> BYOK LLM 配置」填入 API Key 与模型」。
3. **LLM 一键测活与常用预设**：
   - 新增 IPC `llm:test-connection`：向配置的 `baseUrl + "/chat/completions"` 发送极短 `max_tokens: 8` 探活请求，返回 `{ ok, latencyMs, model }` 或脱敏错误；
   - 在「账号 -> BYOK LLM 配置」增加一键预设按钮（`DeepSeek` -> `https://api.deepseek.com/v1` / `deepseek-chat`，`OpenAI` -> `https://api.openai.com/v1` / `gpt-4o-mini`，`Ollama 本地` -> `http://127.0.0.1:11434/v1` / `qwen2.5`）及「测试连接」按钮。

## 2. 工坊「新建本地草稿」+ 统一真机登录入口
1. 新增 `drafts:create` IPC 与工坊 `#btn-new-draft`（新建空白草稿）按钮，无需外部 MCP 即可从零起草、AI 左聊右改、出图与复制公众号排版。
2. 修复「账号」页卡片：`#platform-grid` 中的按钮点击不再只显示静态 JSON，而是**直接触发 `platforms:session-start` 真实弹出隔离 Electron `BrowserWindow`**（若环境无 Electron 则优雅返回提示，不再当死按钮）。

## 3. 移植自 `jackwener/OpenCLI`（Apache-2.0）与 `wechatsync/Wechatsync`（v2）的真实平台能力

### 3.1 Session Page-Context Executor（在已认证 Chromium 会话中运行）
- 在 `apps/desktop/src/main/session-capture.ts` 为每个已认证会话提供只读/授权的 `evaluateInPage(platform, targetUrl, script)` 能力（复用同一 `persist:mediadesk-<platform>` Electron session，必要时用隐藏/同分区 `BrowserWindow` 导航至 `targetUrl`，若检测到登录跳转或验证码立即转为 `human_action_required` 并 `show()/focus()`）：
  - **关键优势**：小红书 `window._webmsxyw` (`X-s`/`X-t`) 与抖音 `a_bogus` 签名、微信 `Referer`/`Origin`/`HttpOnly Cookie` 均在真实 Chromium 会话内由页面原生脚本签名。

### 3.2 微信公众号（来自 `wechatsync/Wechatsync/packages/core/src/adapters/platforms/weixin.ts`）
- **认证与 Meta 提取**：访问 `https://mp.weixin.qq.com/` 解析：
  - `t` (`token`): `/data:\s*\{[\s\S]*?t:\s*["']([^"']+)["']/`
  - `ticket`: `/ticket:\s*["']([^"']+)["']/`
  - `userName`: `/user_name:\s*["']([^"']+)["']/`
  - `nickName`: `/nick_name:\s*["']([^"']+)["']/`
  - `svrTime`: `/time:\s*["'](\d+)["']/`
- **图片真传至微信素材库**：
  - `POST https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material&f=json&scene=8&writetype=doublewrite&groupid=1&ticket_id=${userName}&ticket=${ticket}&svr_time=${svrTime}&token=${token}&lang=zh_CN&seq=${seq}&t=${Math.random()}`
  - 表单包含 `type`, `id`, `name`, `lastModifiedDate`, `size`, `file`，成功解析 `{ cdn_url, content: fileid }`。
- **真实存入草稿箱**：
  - 剥离非 `mp.weixin.qq.com` / `weixin.qq.com` 外链（保留锚点与纯文字）；
  - `POST https://mp.weixin.qq.com/cgi-bin/operate_appmsg?t=ajax-response&sub=create&type=77&token=${token}&lang=zh_CN` (`application/x-www-form-urlencoded`)，携带完整 44 个微信标准表单字段（`token`, `AppMsgId: ""`, `count: "1"`, `title0`, `content0`, `cdn_url0`, `fileid0`, `auto_gen_digest0: "1"` 等）；
  - 返回 `res.appMsgId` 与草稿编辑地址 `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=${res.appMsgId}&token=${token}&lang=zh_CN`，并映射微信 22 个标准错误码（`-6/-8` 验证码、`200003` 登录过期、`64507` 外链等）。

### 3.3 小红书（来自 `jackwener/OpenCLI` `clis/xiaohongshu/creator-profile.js`, `creator-stats.js`, `publish.js`）
- **真实创作者资料 & 7日数据**：在 `https://creator.xiaohongshu.com/new/home` 上下文执行同源 `fetch(..., { credentials: 'include' })`：
  - 账号与粉丝：`GET /api/galaxy/creator/home/personal_info` -> `data.name`, `data.fans_count`
  - 近 7 日指标：`GET /api/galaxy/creator/data/note_detail_new` -> `data.seven.view_count`（兼容 `like_count` / `collect_count`）
- **真实图文草稿页（对标 `publish.js`）**：打开/复用 `https://creator.xiaohongshu.com/publish/publish?from=menu_left&target=image`，填充标题（匹配 `[contenteditable="true"][placeholder*="标题"]` / `input[placeholder*="标题"]` / `input[maxlength="20"]`）与 `.tiptap.ProseMirror` / 正文编辑器，并优先调用官方 `<xhs-publish-btn>` 实例上的 `_onSaveDraft` / `_onSave` / `_onDraft` 存为草稿（或聚焦编辑窗等待人工传图确认，绝不自动点击发布）。

### 3.4 抖音（来自 `jackwener/OpenCLI` `clis/douyin/profile.js`, `stats.js`, `draft.js`, `_shared/browser-fetch.js`）
- **真实创作者资料 & 作品汇总指标**：在 `https://creator.douyin.com` 上下文执行同源 `fetch`：
  - 账号与粉丝：`GET https://creator.douyin.com/web/api/media/user/info/?aid=1128` -> `user_info.nickname`, `user_info.follower_count`
  - 作品指标汇总：`GET https://creator.douyin.com/web/api/creator/item/list?count=50&order_by=1&fields=metrics,review,visibility&need_cooperation=true&need_long_article=true` -> 聚合真实播放数
- **真实草稿箱填表（对标 `draft.js`）**：导航至 `https://creator.douyin.com/creator-micro/content/upload`，注入 React/contenteditable 标题（`input[placeholder*="填写作品标题"]`）与正文，并定位「暂存离开」存草稿（绝不自动发布）。

### 3.5 X (Twitter) 真实闭环
- 合规推文一键复制并系统级调用 `shell.openExternal("https://x.com/compose/post?text=...")`（严格遵循决策 `1=A`）；读取指标走已登录 `x.com` 会话上下文提取真实账户主页粉丝数/资料，遇到风控拦截提示人工介入。

---

## 4. 验证与测试要求
- 为所有新真实协议函数（微信 44 字段表单构建 + 错误码映射、小红书 `personal_info` + `note_detail_new` 双接口解析、抖音 `user/info` + `item/list` 聚合解析、Electron Page-Context Executor 与挑战识别、`briefing:generate` Free BYOK 放开、`chat-reply` 真 LLM 上下文调用、`llm:test-connection`、`drafts:create`）编写**完整单测**；
- 通过 `./scripts/verify.sh`（lint + tsc + test + build + secret scan）与全新只读 Reviewer 验收。
