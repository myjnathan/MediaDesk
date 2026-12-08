import type { IpcErrorCode } from "../../shared/ipc-contract.ts";

export const FALLBACK_TEXT = "操作失败，请稍后重试。";
export const INTERRUPTED_TEXT = "连接中断，正在重试…";

export const ERROR_TEXT: Partial<Record<IpcErrorCode, string>> = {
  UNKNOWN_CHANNEL: "未知的本地接口。",
  INVALID_PAYLOAD: "输入不合法，请检查后重试。",
  INTERNAL_ERROR: "本地服务内部错误。",
  QUOTA_EXCEEDED: "本周期额度已用完。",
  REQUEST_CONFLICT: "该请求已结束，请重新发起。",
  SYNC_FAILED: "部分平台同步失败，额度已回滚。",
  VAULT_MISSING_COOKIE: "请先完成对应平台的扫码或 Cookie 登录。",
  MISSING_API_KEY: "请先配置 BYOK LLM API Key。",
  INVALID_LLM_CONFIG: "LLM 配置不完整。",
  LLM_AUTH_FAILED: "LLM 认证失败，请检查 API Key 是否有效。",
  LLM_RATE_LIMITED: "LLM 请求过于频繁（429），请稍后重试。",
  LLM_NETWORK_ERROR: "LLM 网络连接失败，请检查 Base URL 与网络。",
  LLM_UPSTREAM_ERROR: "LLM 服务返回错误，请检查模型与服务状态。",
  BRIEFING_FAILED: "简报生成失败，额度已回滚。",
  INVALID_LICENSE: "License Token 无效或已过期。",
  LICENSE_NOT_CONFIGURED: "本地未配置 License 校验密钥。",
  UNKNOWN_SUBAGENT: "未知的子代理类型。",
  MCP_NOT_CONFIGURED: "尚未配置外部 MCP 服务器。",
  MCP_IMPORT_FAILED: "外部文档导入失败。",
  MCP_INVALID_JSON: "MCP 配置解析失败，请检查粘贴内容。",
  MCP_UNKNOWN_SERVER: "未找到该 MCP 服务器。",
  MCP_SECRET_MISSING: "MCP 密钥尚未配置到 Vault。",
  CLIPBOARD_UNAVAILABLE: "剪贴板不可用，请手动复制。",
  EXPORT_FAILED: "导出失败，请重试。",
  PATH_NOT_ALLOWED: "该路径不允许访问。",
  DRAFT_NOT_FOUND: "草稿不存在或已删除。",
  PUSH_NOT_CONFIGURED: "尚未配置平台草稿箱连接。",
  RENDER_FAILED: "卡片渲染失败，请重试。",
  EDIT_FAILED: "改稿失败，请重试。",
  GUARDRAIL_BLOCKED: "存在合规阻断项，请先处理。",
  SESSION_NOT_READY: "平台会话尚未就绪，请先完成登录。",
  SESSION_EXPIRED: "平台会话已过期，请重新登录。",
  HUMAN_ACTION_REQUIRED: "需要人工验证，请在登录窗口完成验证。",
  DRAFT_UNSUPPORTED: "该平台暂不支持草稿箱推送。",
  SCHEDULE_NOT_FOUND: "排期不存在或已删除。",
  SCHEDULE_INVALID: "排期参数不合法，请检查后重试。",
  TWEET_EMPTY: "推文清洗后为空，无法复制。",
  COMPOSER_UNAVAILABLE: "当前环境无法打开 X 发帖页。",
  COMPANION_UNAVAILABLE: "伴侣服务不可用。",
  COMPANION_INVALID_MODE: "伴侣绑定模式不合法。",
  COMPANION_BIND_FAILED: "伴侣服务无法绑定该地址或端口。",
  COMPANION_NOT_RUNNING: "请先启动伴侣服务再生成配对码。",
  COMPANION_DEVICE_NOT_FOUND: "未找到该已配对设备。",
  REVIEW_NOT_FOUND: "回顾素材不存在或已被移除。",
  ASSET_IN_USE: "该素材仍被草稿引用，请先移除引用再删除。",
  MEDIA_ASSET_MISSING: "素材文件缺失，请重新导入。",
  GOAL_INVALID_PAYLOAD: "写作目标不合法，请输入有效数值与未来日期。",
  NEWSLETTER_INVALID_INPUT: "邮件通讯输入不合法，请检查主题与摘要长度。",
  COVER_INVALID_OPTION: "封面参数不合法，请检查标题、焦点与遮罩强度。",
  COVER_IMAGE_NOT_FOUND: "所选的封面底图已失效，请重新选择素材。",
  BRAND_KIT_INVALID: "品牌资料不合法，请检查名称、颜色与字体组合。",
  BRAND_KIT_NOT_FOUND: "品牌资料不存在或已删除。",
  BRAND_KIT_LIMIT: "最多只能保存五套品牌资料，请先删除一套。",
  BRAND_KIT_IMAGE_INVALID: "Logo 图片无法读取颜色，请更换素材库图片。",
  INVALID_ASSET: "配图素材不存在或已被删除。",
  LIBRARY_INVALID_VIEW: "视图筛选或排序规则不合法，请检查后重试。",
  LIBRARY_VIEW_NOT_FOUND: "该视图不存在或已被删除。",
  LIBRARY_QUEUE_UNAVAILABLE: "排期队列当前不可用，请稍后重试。",
};

export interface LlmPreset {
  baseUrl: string;
  model: string;
  apiKey?: string;
}

const LLM_PRESETS: Record<string, LlmPreset> = {
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  anthropic: { baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-5" },
  google: { baseUrl: "https://generativelanguage.googleapis.com", model: "gemini-2.5-flash" },
  ollama: { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5", apiKey: "ollama" },
};

export function llmPreset(name: string): LlmPreset | null {
  const preset = LLM_PRESETS[name];
  return preset ? { ...preset } : null;
}

const PLATFORM_LABELS: Record<string, string> = {
  "wechat-mp": "公众号",
  xiaohongshu: "小红书",
  douyin: "抖音",
  x: "X",
  "wechat-channels": "视频号",
  woshipm: "人人都是产品经理",
  sspai: "少数派",
  uisdc: "优设",
};

export function platformLabel(platform: string): string {
  return PLATFORM_LABELS[platform] ?? "未知平台";
}

export const SESSION_STATE_TEXT: Record<string, string> = {
  idle: "未登录",
  opening: "打开中",
  awaiting_user: "等待扫码",
  human_action_required: "需要人工验证",
  authenticated: "已登录",
  expired: "已过期",
  closed: "已关闭",
  error: "出错",
};

export function sessionStateText(view: { state?: string } | null | undefined): string {
  const state = view && typeof view.state === "string" ? view.state : "idle";
  return SESSION_STATE_TEXT[state] ?? "未知";
}

export function sessionNeedsHuman(view: { state?: string } | null | undefined): boolean {
  return Boolean(view && view.state === "human_action_required");
}

export const CONNECTION_STATUS_TEXT: Record<string, string> = {
  connected: "已连接",
  auth_failed: "认证失败 (401)",
  spawn_failed: "进程启动失败 (ENOENT)",
  timeout: "连接超时",
  network_error: "网络错误",
  rpc_error: "协议错误",
  invalid_response: "响应无效",
};
