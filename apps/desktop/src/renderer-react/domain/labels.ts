import type { IpcErrorCode } from "../../shared/ipc-contract.ts";

export const FALLBACK_TEXT = "操作失败，请稍后重试。";

export const ERROR_TEXT: Partial<Record<IpcErrorCode, string>> = {
  UNKNOWN_CHANNEL: "未知的本地接口。",
  INVALID_PAYLOAD: "输入不合法，请检查后重试。",
  INTERNAL_ERROR: "本地服务内部错误。",
  REQUEST_CONFLICT: "该请求已结束，请重新发起。",
  MISSING_API_KEY: "请先配置 BYOK LLM API Key。",
  INVALID_LLM_CONFIG: "LLM 配置不完整。",
  LLM_NETWORK_ERROR: "LLM 网络连接失败，请检查 Base URL 与网络。",
  MCP_NOT_CONFIGURED: "尚未配置外部 MCP 服务器。",
  MCP_IMPORT_FAILED: "外部文档导入失败。",
  MCP_INVALID_JSON: "MCP 配置解析失败，请检查粘贴内容。",
  MCP_UNKNOWN_SERVER: "未找到该 MCP 服务器。",
  MCP_SECRET_MISSING: "MCP 密钥尚未配置到 Vault。",
  EDIT_FAILED: "改稿失败，请重试。",
};

export const CONNECTION_STATUS_TEXT: Record<string, string> = {
  connected: "已连接",
  auth_failed: "认证失败 (401)",
  spawn_failed: "进程启动失败 (ENOENT)",
  timeout: "连接超时",
  network_error: "网络错误",
  rpc_error: "协议错误",
  invalid_response: "响应无效",
};
