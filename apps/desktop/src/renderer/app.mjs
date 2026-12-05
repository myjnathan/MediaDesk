const ERROR_TEXT = {
  UNKNOWN_CHANNEL: "未知的本地接口。",
  INVALID_PAYLOAD: "输入不合法，请检查后重试。",
  INTERNAL_ERROR: "本地服务内部错误。",
  PRO_PLAN_REQUIRED: "该功能需要 Pro 订阅。",
  QUOTA_EXCEEDED: "本周期额度已用完。",
  REQUEST_CONFLICT: "该请求已结束，请重新发起。",
  SYNC_FAILED: "部分平台同步失败，额度已回滚。",
  VAULT_MISSING_COOKIE: "请先完成对应平台的扫码或 Cookie 登录。",
  MISSING_API_KEY: "请先配置 BYOK LLM API Key。",
  INVALID_LLM_CONFIG: "LLM 配置不完整。",
  BRIEFING_FAILED: "简报生成失败，额度已回滚。",
  INVALID_LICENSE: "License Token 无效或已过期。",
  LICENSE_NOT_CONFIGURED: "本地未配置 License 校验密钥。",
};

function invoke(channel, payload) {
  return window.creatorhub.invoke(channel, payload);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function errorText(error) {
  if (error && typeof error.message === "string" && error.message.length > 0) {
    return error.message;
  }
  return "操作失败，请稍后重试。";
}

function describeFailure(result) {
  const error = result && result.error ? result.error : null;
  if (error && ERROR_TEXT[error.code]) return ERROR_TEXT[error.code];
  return "操作失败，请稍后重试。";
}

async function call(channel, payload) {
  const result = await invoke(channel, payload);
  if (!result || result.ok !== true) {
    throw new Error(describeFailure(result));
  }
  return result.data;
}

function setStatus(id, text, tone) {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = text;
  node.dataset.tone = tone || "";
}

function renderPlatforms(platforms) {
  const grid = document.getElementById("platform-grid");
  grid.replaceChildren();
  for (const platform of platforms) {
    const card = element("article", "platform-card");
    const head = element("div", "platform-card-head");
    head.append(
      element("h3", "platform-name", platform.displayName),
      element("span", "platform-id", platform.id),
    );
    const meta = element(
      "p",
      "platform-meta",
      platform.loginMode === "browser-qr" ? "扫码登录" : "Cookie / OAuth",
    );
    const login = element("button", "btn-qr", "打开扫码登录");
    login.type = "button";
    login.addEventListener("click", () => {
      void startQrLogin(platform);
    });
    card.append(head, meta, login);
    grid.append(card);
  }
}

async function startQrLogin(platform) {
  try {
    const meta = await call("platforms:qr-login", { platform: platform.id });
    setStatus("status-line", `${platform.displayName} 登录窗口已就绪（分区 ${meta.partition}）。`, "ok");
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function syncAll() {
  setStatus("status-line", "正在同步全部平台…");
  try {
    const data = await call("platforms:sync", {});
    setStatus(
      "status-line",
      `已同步 ${data.snapshots.length} 个平台，剩余额度 ${data.remainingQuota}。`,
      "ok",
    );
    await loadBilling();
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function generateBriefing() {
  const output = document.getElementById("briefing-output");
  output.textContent = "正在生成…";
  try {
    const data = await call("briefing:generate", {});
    output.textContent = data.summary;
    await loadBilling();
  } catch (error) {
    output.textContent = errorText(error);
  }
}

async function loadBilling() {
  try {
    const data = await call("billing:status");
    const badge = document.getElementById("billing-status");
    badge.textContent = `${data.tier === "pro" ? "Pro" : "Free"} · 剩余 ${data.remaining}`;
    const detail = document.getElementById("billing-detail");
    detail.textContent = data.license
      ? `License：${data.license.userId}，到期 ${data.license.expiresAt}`
      : "尚未激活订阅。";
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function activateLicense(event) {
  event.preventDefault();
  const input = document.getElementById("license-token");
  const message = document.getElementById("license-message");
  const token = typeof input.value === "string" ? input.value.trim() : "";
  if (token.length === 0) {
    message.textContent = "请输入 License Token。";
    message.dataset.tone = "error";
    return;
  }
  try {
    const data = await call("billing:activate", { token });
    message.textContent = `已激活 ${data.tier}，额度 ${data.remaining}。`;
    message.dataset.tone = "ok";
    input.value = "";
    await loadBilling();
  } catch (error) {
    message.textContent = errorText(error);
    message.dataset.tone = "error";
  }
}

async function loadLlmConfig() {
  try {
    const config = await call("llm:get-config");
    if (config.configured) {
      setStatus("llm-status", `已配置 ${config.model}（${config.apiKeyPreview}）。`, "ok");
      document.getElementById("llm-model").value = config.model;
      document.getElementById("llm-base-url").value = config.baseUrl;
      document.getElementById("llm-temperature").value = String(config.temperature);
    } else {
      setStatus("llm-status", "尚未配置 BYOK API Key。");
    }
  } catch (error) {
    setStatus("llm-status", errorText(error), "error");
  }
}

async function saveLlmConfig(event) {
  event.preventDefault();
  const apiKey = document.getElementById("llm-api-key").value.trim();
  const model = document.getElementById("llm-model").value.trim();
  const baseUrl = document.getElementById("llm-base-url").value.trim();
  const temperature = Number(document.getElementById("llm-temperature").value);
  if (apiKey.length === 0 || model.length === 0) {
    setStatus("llm-status", "API Key 与模型均为必填。", "error");
    return;
  }
  const payload = { apiKey, model, temperature: Number.isFinite(temperature) ? temperature : 0.2 };
  if (baseUrl.length > 0) payload.baseUrl = baseUrl;
  try {
    await call("llm:set-config", payload);
    document.getElementById("llm-api-key").value = "";
    await loadLlmConfig();
  } catch (error) {
    setStatus("llm-status", errorText(error), "error");
  }
}

function renderApiKeys(keys) {
  const list = document.getElementById("api-key-list");
  list.replaceChildren();
  if (keys.length === 0) {
    list.append(element("li", "key-empty", "暂无本地 Key。"));
    return;
  }
  for (const key of keys) {
    const item = element("li", "key-item");
    const state = key.revoked ? "已撤销" : "有效";
    item.append(
      element("span", "key-masked", key.masked),
      element("span", `key-state ${key.revoked ? "revoked" : "active"}`, state),
    );
    const revoke = element("button", "btn small", "撤销");
    revoke.type = "button";
    revoke.disabled = Boolean(key.revoked);
    revoke.addEventListener("click", () => {
      void revokeApiKey(key);
    });
    item.append(revoke);
    list.append(item);
  }
}

async function revokeApiKey(key) {
  try {
    await call("apikeys:revoke", { id: key.id });
    await loadApiKeys();
  } catch (error) {
    setStatus("api-key-once", errorText(error), "error");
  }
}

async function loadApiKeys() {
  try {
    const keys = await call("apikeys:list");
    renderApiKeys(keys);
  } catch (error) {
    setStatus("api-key-once", errorText(error), "error");
  }
}

async function createApiKey() {
  const once = document.getElementById("api-key-once");
  try {
    const data = await call("apikeys:issue");
    once.textContent = `新 Key（仅显示一次）：${data.plainKey}`;
    once.dataset.tone = "ok";
    await loadApiKeys();
  } catch (error) {
    once.textContent = errorText(error);
    once.dataset.tone = "error";
  }
}

async function init() {
  document.getElementById("btn-sync-all").addEventListener("click", () => {
    void syncAll();
  });
  document.getElementById("btn-briefing").addEventListener("click", () => {
    void generateBriefing();
  });
  document.getElementById("api-key-create").addEventListener("click", () => {
    void createApiKey();
  });
  document.getElementById("license-form").addEventListener("submit", (event) => {
    void activateLicense(event);
  });
  document.getElementById("llm-form").addEventListener("submit", (event) => {
    void saveLlmConfig(event);
  });

  try {
    const platforms = await call("platforms:list");
    renderPlatforms(platforms);
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }

  await Promise.all([loadBilling(), loadLlmConfig(), loadApiKeys()]);
}

void init();
