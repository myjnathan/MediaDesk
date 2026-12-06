import {
  TABS,
  createUiState,
  setActiveTab,
  toggleSubagents,
  appendChatMessage,
  mergeSnapshot,
  subagentLabel,
  chatReplyFrom,
  replyIdentity,
  createPoller,
  renderMcpServerSelect,
  selectDraft,
  setEditorContent,
  markEditorSaved,
  applyStudioEditResult,
  clearDraftSelection,
  renderDraftList,
  renderCardPages,
  renderGuardrailReport,
  renderSessionGrid,
  sessionNeedsHuman,
} from "./ui-state.mjs";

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
  UNKNOWN_SUBAGENT: "未知的子代理类型。",
  MCP_NOT_CONFIGURED: "尚未配置外部 MCP 服务器。",
  MCP_IMPORT_FAILED: "外部文档导入失败。",
  DRAFT_NOT_FOUND: "草稿不存在或已删除。",
  PUSH_NOT_CONFIGURED: "尚未配置平台草稿箱连接。",
  RENDER_FAILED: "卡片渲染失败，请重试。",
  EDIT_FAILED: "改稿失败，请重试。",
  GUARDRAIL_BLOCKED: "存在合规阻断项，请先处理。",
  SESSION_NOT_READY: "平台会话尚未就绪，请先完成登录。",
  SESSION_EXPIRED: "平台会话已过期，请重新登录。",
  HUMAN_ACTION_REQUIRED: "需要人工验证，请在登录窗口完成验证。",
  DRAFT_UNSUPPORTED: "该平台暂不支持草稿箱推送。",
};

const FALLBACK_TEXT = "操作失败，请稍后重试。";
const INTERRUPTED_TEXT = "连接中断，正在重试…";
const POLL_INTERVAL_MS = 1000;
const MAX_STYLE_LENGTH = 20000;

let state = createUiState();
let poller = null;
let sessionPoller = null;
let platformsCache = [];
let mcpOptionsKey = null;
let styleDirty = false;
let editorCanUndo = false;
let editorCanRedo = false;
const repliedSubagents = new Set();

function byId(id) {
  return document.getElementById(id);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function invoke(channel, payload) {
  return window.creatorhub.invoke(channel, payload);
}

function describeFailure(result) {
  const error = result && result.error ? result.error : null;
  if (error && ERROR_TEXT[error.code]) return ERROR_TEXT[error.code];
  return FALLBACK_TEXT;
}

function errorText(error) {
  if (error && typeof error.message === "string" && error.message.length > 0) {
    return error.message;
  }
  return FALLBACK_TEXT;
}

async function call(channel, payload) {
  const result = await invoke(channel, payload);
  if (!result || result.ok !== true) {
    throw new Error(describeFailure(result));
  }
  return result.data;
}

function setStatus(id, text, tone) {
  const node = byId(id);
  if (!node) return;
  node.textContent = text;
  node.dataset.tone = tone || "";
}

function setConnection(interrupted) {
  const node = byId("connection-status");
  if (!node) return;
  node.textContent = interrupted ? INTERRUPTED_TEXT : "";
  node.dataset.tone = interrupted ? "error" : "";
}

function snapshotOf() {
  return state.snapshot && typeof state.snapshot === "object" ? state.snapshot : null;
}

// --- tabs ---------------------------------------------------------------------

function renderTabs() {
  for (const tab of TABS) {
    const button = byId(`tab-${tab}`);
    const panel = byId(`panel-${tab}`);
    const active = state.activeTab === tab;
    if (button) button.setAttribute("aria-selected", active ? "true" : "false");
    if (panel) panel.hidden = !active;
  }
}

function selectTab(tab) {
  state = setActiveTab(state, tab);
  renderTabs();
  syncSessionPolling();
}

function wireTabs() {
  for (const tab of TABS) {
    const button = byId(`tab-${tab}`);
    if (!button) continue;
    button.addEventListener("click", () => selectTab(tab));
  }
}

function platformId() {
  const platform =
    typeof navigator !== "undefined" && typeof navigator.platform === "string"
      ? navigator.platform
      : "";
  const userAgent =
    typeof navigator !== "undefined" && typeof navigator.userAgent === "string"
      ? navigator.userAgent
      : "";
  const probe = platform || userAgent;
  if (/mac/i.test(probe)) return "darwin";
  if (/win/i.test(probe)) return "win32";
  return "linux";
}

function wireShortcuts() {
  document.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const index = Number(event.key);
    if (Number.isInteger(index) && index >= 1 && index <= TABS.length) {
      event.preventDefault();
      selectTab(TABS[index - 1]);
      return;
    }
    if (event.key.toLowerCase() === "s" && state.activeTab === "workshop" && state.selectedDraftId) {
      event.preventDefault();
      void submitEditorAction("save", editorValues());
    }
  });

  const input = byId("chat-input");
  if (!input) return;
  input.addEventListener("keydown", (event) => {
    // Enter during an IME composition commits the composition, not the message.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      const form = byId("chat-form");
      if (form) {
        event.preventDefault();
        form.requestSubmit();
      }
    } else if (event.key === "Escape") {
      input.value = "";
      input.blur();
    }
  });
}

// --- snapshot rendering -------------------------------------------------------

function applySnapshot(snapshot) {
  state = mergeSnapshot(state, snapshot);
  renderBilling();
  renderToday();
  renderStyle();
  renderSubagentStrip();
  renderMcpServers();
  renderDrafts();
  renderSchedule();
  syncAssistantReplies();
}

function renderBilling() {
  const snapshot = snapshotOf();
  const badge = byId("billing-status");
  if (!snapshot || !badge) return;
  const today = snapshot.today || {};
  const tier = today.tier === "pro" ? "Pro" : "Free";
  badge.textContent = `${tier} · 剩余 ${Number(today.remaining) || 0}`;
}

function renderToday() {
  const snapshot = snapshotOf();
  if (!snapshot) return;
  const today = snapshot.today || {};
  const date = byId("today-date");
  if (date) date.textContent = new Date().toLocaleDateString("zh-CN");
  const quota = byId("today-quota");
  if (quota) {
    const tier = today.tier === "pro" ? "Pro" : "Free";
    quota.textContent = `额度：${tier} · 剩余 ${Number(today.remaining) || 0}`;
  }
  const count = byId("today-snapshot-count");
  if (count) count.textContent = `快照 ${Array.isArray(today.snapshots) ? today.snapshots.length : 0} 条`;
  const output = byId("briefing-output");
  if (output && today.latestBriefing && typeof today.latestBriefing.summary === "string") {
    output.textContent = today.latestBriefing.summary;
  }
}

function renderStyle() {
  const snapshot = snapshotOf();
  if (!snapshot) return;
  const styleView = snapshot.style && typeof snapshot.style === "object" ? snapshot.style : { exists: false, content: "" };
  const capsule = byId("style-capsule");
  if (capsule) capsule.textContent = styleView.exists ? "STYLE.md · 已保存" : "STYLE.md";
  const input = byId("style-input");
  const content = typeof styleView.content === "string" ? styleView.content : "";
  if (input && !styleDirty && document.activeElement !== input && input.value !== content) {
    input.value = content;
  }
  updateStyleCount();
}

function updateStyleCount() {
  const input = byId("style-input");
  const count = byId("style-count");
  if (input && count) count.textContent = `${input.value.length} / ${MAX_STYLE_LENGTH}`;
}

function syncStyleVisibility() {
  const editor = byId("style-editor");
  const capsule = byId("style-capsule");
  if (editor) editor.hidden = !state.styleOpen;
  if (capsule) capsule.setAttribute("aria-expanded", state.styleOpen ? "true" : "false");
}

function renderSubagentStrip() {
  const snapshot = snapshotOf();
  const records = snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents : [];
  const count = byId("subagent-count");
  const active = records.filter((record) => record.state === "queued" || record.state === "running").length;
  if (count) count.textContent = `运行中 ${active} / 全部 ${records.length}`;

  const list = byId("subagent-list");
  if (list) {
    list.replaceChildren();
    for (const record of records) {
      const label = subagentLabel(record);
      const item = element("li", `subagent-item state-${record.state}`);
      item.append(
        element("span", "subagent-type", label.typeText),
        element("span", `subagent-state ${label.tone}`, label.stateText),
      );
      const progress = Array.isArray(record.progress) ? record.progress : [];
      if (progress.length > 0) {
        item.append(element("p", "subagent-progress", progress[progress.length - 1]));
      }
      if (record.state === "queued" || record.state === "running") {
        const cancel = element("button", "btn small", "取消");
        cancel.type = "button";
        cancel.addEventListener("click", () => {
          void cancelSubagent(record.id);
        });
        item.append(cancel);
      }
      list.append(item);
    }
  }
  syncSubagentVisibility();
}

function syncSubagentVisibility() {
  const toggle = byId("btn-subagent-toggle");
  const list = byId("subagent-list");
  if (toggle) toggle.setAttribute("aria-expanded", state.subagentsCollapsed ? "false" : "true");
  if (list) list.hidden = state.subagentsCollapsed;
}

function renderMcpServers() {
  const snapshot = snapshotOf();
  const servers = snapshot && Array.isArray(snapshot.mcpServers) ? snapshot.mcpServers : [];
  const select = byId("mcp-server-select");
  if (!select) return;
  const nextKey = renderMcpServerSelect(document, select, servers, mcpOptionsKey);
  if (nextKey !== null) mcpOptionsKey = nextKey;
}

function draftsOf() {
  const snapshot = snapshotOf();
  return snapshot && Array.isArray(snapshot.drafts) ? snapshot.drafts : [];
}

function renderDrafts() {
  const list = byId("draft-list");
  if (!list) return;
  const rendered = renderDraftList(document, draftsOf(), state.selectedDraftId);
  list.replaceChildren(...rendered.children);
  for (const button of list.querySelectorAll("button[data-draft-id]")) {
    button.addEventListener("click", () => {
      const draft = draftsOf().find((item) => item.id === button.dataset.draftId);
      if (draft) chooseDraft(draft);
    });
  }
  syncEditorFromSnapshot();
}

function chooseDraft(draft) {
  state = selectDraft(state, draft);
  editorCanUndo = false;
  editorCanRedo = false;
  renderEditor(true);
  setStatus("editor-status", "", "");
  setStatus("push-status", "", "");
}

function syncEditorFromSnapshot() {
  if (!state.selectedDraftId || state.editorDirty) return;
  const draft = draftsOf().find((item) => item.id === state.selectedDraftId);
  if (!draft) {
    state = clearDraftSelection(state);
    editorCanUndo = false;
    editorCanRedo = false;
    renderEditor(true);
    return;
  }
  state = {
    ...state,
    editorContent: typeof draft.markdown === "string" ? draft.markdown : "",
    editorTitle: typeof draft.title === "string" ? draft.title : "",
  };
  renderEditor(false);
}

function renderEditor(force) {
  const title = byId("draft-title");
  const editor = byId("draft-editor");
  const context = byId("editor-context");
  const chatContext = byId("chat-context");
  if (title && (force || document.activeElement !== title)) title.value = state.editorTitle;
  if (editor && (force || document.activeElement !== editor)) editor.value = state.editorContent;
  const label = state.selectedDraftId ? `改稿：${state.editorTitle || "未命名"}` : "";
  if (context) context.textContent = state.selectedDraftId ? label : "未选择草稿";
  if (chatContext) chatContext.textContent = state.selectedDraftId ? label : "对话";
  syncEditorButtons();
}

function syncEditorButtons() {
  const selected = state.selectedDraftId !== null;
  const save = byId("btn-editor-save");
  const undo = byId("btn-editor-undo");
  const redo = byId("btn-editor-redo");
  if (save) save.disabled = !selected;
  if (undo) undo.disabled = !selected || !editorCanUndo;
  if (redo) redo.disabled = !selected || !editorCanRedo;
}

function editorValues() {
  const titleNode = byId("draft-title");
  const editorNode = byId("draft-editor");
  return {
    title: titleNode && typeof titleNode.value === "string" ? titleNode.value : state.editorTitle,
    markdown: editorNode && typeof editorNode.value === "string" ? editorNode.value : state.editorContent,
  };
}

function applyEditorResult(result) {
  state = markEditorSaved(state, result);
  editorCanUndo = Boolean(result.canUndo);
  editorCanRedo = Boolean(result.canRedo);
  renderEditor(true);
}

async function submitEditorAction(action, extra = {}) {
  if (!state.selectedDraftId) return;
  try {
    const result = await call("studio:edit", {
      draftId: state.selectedDraftId,
      action,
      ...extra,
    });
    applyEditorResult(result);
    setStatus("editor-status", "已保存。", "ok");
    await refreshSnapshot();
    return result;
  } catch (error) {
    setStatus("editor-status", errorText(error), "error");
    return null;
  }
}

function wireEditor() {
  const editor = byId("draft-editor");
  const title = byId("draft-title");
  const save = byId("btn-editor-save");
  const undo = byId("btn-editor-undo");
  const redo = byId("btn-editor-redo");
  const close = byId("btn-editor-close");
  if (editor) {
    editor.addEventListener("input", () => {
      state = setEditorContent(state, editor.value, title ? title.value : undefined);
      setStatus("editor-status", "未保存", "warn");
    });
  }
  if (title) {
    title.addEventListener("input", () => {
      state = setEditorContent(state, state.editorContent, title.value);
      setStatus("editor-status", "未保存", "warn");
    });
  }
  if (save) {
    save.addEventListener("click", () => {
      const values = editorValues();
      void submitEditorAction("save", values);
    });
  }
  if (undo) undo.addEventListener("click", () => void submitEditorAction("undo"));
  if (redo) redo.addEventListener("click", () => void submitEditorAction("redo"));
  if (close) {
    close.addEventListener("click", () => {
      state = clearDraftSelection(state);
      editorCanUndo = false;
      editorCanRedo = false;
      renderEditor(true);
      setStatus("editor-status", "", "");
    });
  }
  syncEditorButtons();
}

function renderSchedule() {
  const snapshot = snapshotOf();
  const drafts = snapshot && Array.isArray(snapshot.drafts) ? snapshot.drafts.length : 0;
  const subagents = snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents.length : 0;
  const draftCount = byId("schedule-draft-count");
  const subagentCount = byId("schedule-subagent-count");
  if (draftCount) draftCount.textContent = `草稿 ${drafts} 篇`;
  if (subagentCount) subagentCount.textContent = `子代理 ${subagents} 个`;
}

function appendBubble(role, text) {
  const log = byId("chat-log");
  if (!log) return;
  const empty = log.querySelector(".chat-empty");
  if (empty) empty.remove();
  const bubble = element("div", `chat-message ${role}`, text);
  log.append(bubble);
  log.scrollTop = log.scrollHeight;
}

function renderChatEmptyState() {
  const log = byId("chat-log");
  if (!log || log.children.length > 0) return;
  const bubble = element("div", "chat-message assistant chat-empty");
  const title = element("p", "chat-empty-title", "欢迎使用 MediaDesk");
  const list = document.createElement("ul");
  list.className = "chat-empty-list";
  list.append(
    element("li", "", "在 STYLE.md 中定义写作风格，AI 会按此改写草稿。"),
    element("li", "", "在工坊通过 MCP 导入 Notion / Google Docs 文档为草稿。"),
    element("li", "", "后台子代理会持续执行任务，进度显示在输入框上方。"),
  );
  bubble.append(title, list);
  log.append(bubble);
}

function syncAssistantReplies() {
  const snapshot = snapshotOf();
  const records = snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents : [];
  for (const record of records) {
    if (!record || record.type !== "chat-reply") continue;
    const identity = replyIdentity(record);
    if (repliedSubagents.has(identity)) continue;
    const reply = chatReplyFrom(record);
    if (reply !== null) {
      repliedSubagents.add(identity);
      appendBubble("assistant", reply);
      continue;
    }
    if (record.state === "failed" || record.state === "cancelled") {
      repliedSubagents.add(identity);
      appendBubble("assistant", "对话处理失败，请稍后重试。");
    }
  }
}

// --- chat & subagents ---------------------------------------------------------

async function submitChat(event) {
  event.preventDefault();
  const input = byId("chat-input");
  const text = input && typeof input.value === "string" ? input.value.trim() : "";
  if (text.length === 0) return;
  input.value = "";
  state = appendChatMessage(state, { role: "user", text });
  appendBubble("user", text);

  if (state.selectedDraftId) {
    try {
      const result = await call("studio:edit", {
        draftId: state.selectedDraftId,
        action: "rewrite",
        message: text,
      });
      state = applyStudioEditResult(state, result);
      editorCanUndo = result.canUndo;
      editorCanRedo = result.canRedo;
      renderEditor(true);
      setStatus("editor-status", "改稿已应用并保存。", "ok");
      appendBubble("assistant", "已根据你的要求改写草稿。");
      await refreshSnapshot();
    } catch (error) {
      appendBubble("assistant", errorText(error));
    }
    return;
  }

  try {
    await call("subagents:start", { type: "chat-reply", input: { message: text } });
    await refreshSnapshot();
  } catch (error) {
    appendBubble("assistant", errorText(error));
  }
}

async function cancelSubagent(id) {
  try {
    await call("subagents:cancel", { id });
    await refreshSnapshot();
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

function wireSubagents() {
  const toggle = byId("btn-subagent-toggle");
  if (!toggle) return;
  toggle.addEventListener("click", () => {
    state = toggleSubagents(state);
    syncSubagentVisibility();
  });
}

// --- STYLE.md ----------------------------------------------------------------

function wireStyle() {
  const capsule = byId("style-capsule");
  const input = byId("style-input");
  const save = byId("btn-style-save");
  if (capsule) {
    capsule.addEventListener("click", () => {
      state = { ...state, styleOpen: !state.styleOpen };
      syncStyleVisibility();
      if (state.styleOpen && input) input.focus();
    });
  }
  if (input) {
    input.addEventListener("input", () => {
      styleDirty = true;
      updateStyleCount();
    });
  }
  if (save) save.addEventListener("click", () => void saveStyle());
}

async function saveStyle() {
  const input = byId("style-input");
  const content = input && typeof input.value === "string" ? input.value : "";
  try {
    await call("style:save", { content });
    styleDirty = false;
    setStatus("style-status", "已保存 STYLE.md。", "ok");
    await refreshSnapshot();
  } catch (error) {
    setStatus("style-status", errorText(error), "error");
  }
}

// --- MCP import ---------------------------------------------------------------

function wireMcpImport() {
  const form = byId("mcp-import-form");
  if (!form) return;
  form.addEventListener("submit", (event) => {
    void importDraft(event);
  });
}

async function importDraft(event) {
  event.preventDefault();
  const select = byId("mcp-server-select");
  const documentInput = byId("mcp-document-id");
  const titleInput = byId("mcp-title");
  const serverId = select && typeof select.value === "string" ? select.value : "";
  const documentId = documentInput && typeof documentInput.value === "string" ? documentInput.value.trim() : "";
  const title = titleInput && typeof titleInput.value === "string" ? titleInput.value.trim() : "";
  if (serverId.length === 0) {
    setStatus("mcp-status", "请先在 mcp-servers.json 注册 MCP 服务器。", "error");
    return;
  }
  if (documentId.length === 0) {
    setStatus("mcp-status", "请填写文档 ID。", "error");
    return;
  }
  const payload = { serverId, documentId };
  if (title.length > 0) payload.title = title;
  try {
    await call("mcp:import-draft", payload);
    setStatus("mcp-status", "已导入为草稿。", "ok");
    if (documentInput) documentInput.value = "";
    if (titleInput) titleInput.value = "";
    await refreshSnapshot();
  } catch (error) {
    setStatus("mcp-status", errorText(error), "error");
  }
}

// --- studio: cards, WeChat, guardrail, draft-first push -----------------------

function selectedTheme() {
  const node = byId("card-theme");
  return node && typeof node.value === "string" ? node.value : "apple";
}

function selectedPlatform(id) {
  const node = byId(id);
  return node && typeof node.value === "string" ? node.value : "wechat-mp";
}

async function renderCardPreview() {
  const values = editorValues();
  if (values.markdown.trim().length === 0) {
    setStatus("card-status", "请先选择草稿或输入正文。", "error");
    return;
  }
  try {
    const result = await call("studio:render-card", {
      markdown: values.markdown,
      title: values.title,
      theme: selectedTheme(),
    });
    const preview = byId("card-preview");
    if (preview) preview.replaceChildren(...renderCardPages(document, result.pages).children);
    const suffix = result.captured ? "已生成 PNG" : "PNG 需桌面运行";
    setStatus("card-status", `共 ${result.pages.length} 页，${suffix}。`, result.captured ? "ok" : "");
  } catch (error) {
    setStatus("card-status", errorText(error), "error");
  }
}

async function renderWechatSource() {
  const values = editorValues();
  if (values.markdown.trim().length === 0) {
    setStatus("wechat-status", "请先选择草稿或输入正文。", "error");
    return;
  }
  try {
    const result = await call("studio:wechat-theme", {
      markdown: values.markdown,
      title: values.title,
      theme: selectedTheme(),
    });
    const output = byId("wechat-output");
    if (output) output.value = result.html;
    setStatus("wechat-status", "已生成公众号 HTML。", "ok");
  } catch (error) {
    setStatus("wechat-status", errorText(error), "error");
  }
}

async function copyWechatSource() {
  const output = byId("wechat-output");
  const text = output && typeof output.value === "string" ? output.value : "";
  if (text.length === 0) {
    setStatus("wechat-status", "请先生成公众号 HTML。", "error");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    setStatus("wechat-status", "已复制到剪贴板。", "ok");
  } catch (error) {
    setStatus("wechat-status", "复制失败，请手动选择源码复制。", "error");
  }
}

async function runGuardrailPreview() {
  const values = editorValues();
  try {
    const report = await call("studio:guardrail", {
      markdown: values.markdown,
      title: values.title,
      platform: selectedPlatform("guardrail-platform"),
    });
    const target = byId("guardrail-report");
    if (target) {
      target.replaceChildren(...renderGuardrailReport(document, report).children);
    }
    setStatus(
      "guardrail-summary",
      `阻断 ${report.counts.block} 项，提醒 ${report.counts.warn} 项。`,
      report.ok ? "ok" : "error",
    );
  } catch (error) {
    setStatus("guardrail-summary", errorText(error), "error");
  }
}

async function pushToDrafts() {
  if (!state.selectedDraftId) {
    setStatus("push-status", "请先选择草稿。", "error");
    return;
  }
  if (state.editorDirty) {
    setStatus("push-status", "请先保存草稿。", "error");
    return;
  }
  try {
    await call("studio:push-drafts", {
      draftId: state.selectedDraftId,
      platform: selectedPlatform("push-platform"),
    });
    setStatus("push-status", "已推入草稿箱（未发布）。", "ok");
    await refreshSnapshot();
  } catch (error) {
    setStatus("push-status", errorText(error), "error");
  }
}

function wireStudio() {
  const card = byId("btn-render-card");
  const wechat = byId("btn-render-wechat");
  const copy = byId("btn-copy-wechat");
  const guardrail = byId("btn-guardrail");
  const push = byId("btn-push-drafts");
  if (card) card.addEventListener("click", () => void renderCardPreview());
  if (wechat) wechat.addEventListener("click", () => void renderWechatSource());
  if (copy) copy.addEventListener("click", () => void copyWechatSource());
  if (guardrail) guardrail.addEventListener("click", () => void runGuardrailPreview());
  if (push) push.addEventListener("click", () => void pushToDrafts());
}

// --- accounts ----------------------------------------------------------------

function renderPlatforms(platforms) {
  const grid = byId("platform-grid");
  if (!grid) return;
  grid.replaceChildren();
  for (const platform of platforms) {
    const card = element("article", "platform-card");
    const head = element("div", "platform-card-head");
    head.append(
      element("h3", "platform-name", platform.displayName),
      element("span", "platform-id", platform.id),
    );
    card.append(head);
    card.append(element("p", "platform-meta", platform.loginMode === "browser-qr" ? "扫码登录" : "Cookie 登录"));
    const login = element("button", "btn-qr", "打开扫码登录");
    login.type = "button";
    login.addEventListener("click", () => {
      void startQrLogin(platform);
    });
    card.append(login);
    grid.append(card);
  }
}

async function loadPlatforms() {
  try {
    const platforms = await call("platforms:list");
    platformsCache = Array.isArray(platforms) ? platforms : [];
    renderPlatforms(platforms);
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

function renderSessions(views) {
  const grid = byId("session-grid");
  if (grid) {
    grid.replaceChildren(
      ...renderSessionGrid(document, views, (platform) => void startSession(platform)).children,
    );
  }
  const alert = byId("session-alert");
  if (alert) alert.hidden = !views.some((view) => sessionNeedsHuman(view));
}

async function fetchSessionStatuses() {
  const views = [];
  for (const platform of platformsCache) {
    const view = await call("platforms:session-status", { platform: platform.id });
    views.push({ ...view, displayName: platform.displayName });
  }
  return views;
}

async function refreshSessions() {
  try {
    renderSessions(await fetchSessionStatuses());
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

function syncSessionPolling() {
  if (state.activeTab === "accounts") {
    if (!sessionPoller) {
      sessionPoller = createPoller(
        () => fetchSessionStatuses(),
        (views) => renderSessions(views),
        {
          setInterval: (callback, intervalMs) => window.setInterval(callback, intervalMs),
          clearInterval: (handle) => window.clearInterval(handle),
        },
        POLL_INTERVAL_MS,
        () => setStatus("status-line", INTERRUPTED_TEXT, "error"),
      );
      sessionPoller.start();
    }
    void refreshSessions();
  } else if (sessionPoller) {
    sessionPoller.stop();
    sessionPoller = null;
  }
}

async function startSession(platformId) {
  try {
    const view = await call("platforms:session-start", { platform: platformId });
    setStatus(
      "status-line",
      `${platformId} 会话：${view.state}。`,
      view.state === "authenticated" ? "ok" : "",
    );
    await refreshSessions();
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function startQrLogin(platform) {
  try {
    const meta = await call("platforms:qr-login", { platform: platform.id });
    const partition = meta && typeof meta.partition === "string" ? `（分区 ${meta.partition}）` : "";
    setStatus("status-line", `${platform.displayName} 登录窗口已就绪${partition}。`, "ok");
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function syncAll() {
  setStatus("status-line", "正在同步全部平台…");
  try {
    const data = await call("platforms:sync", {});
    const count = data && Array.isArray(data.snapshots) ? data.snapshots.length : 0;
    setStatus("status-line", `已同步 ${count} 个平台，剩余额度 ${data.remainingQuota}。`, "ok");
    await Promise.all([loadBilling(), refreshSnapshot()]);
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function generateBriefing() {
  const output = byId("briefing-output");
  if (output) output.textContent = "正在生成…";
  try {
    const data = await call("briefing:generate", {});
    if (output) output.textContent = data.summary;
    await Promise.all([loadBilling(), refreshSnapshot()]);
  } catch (error) {
    if (output) output.textContent = errorText(error);
  }
}

async function loadBilling() {
  try {
    const data = await call("billing:status");
    const badge = byId("billing-status");
    if (badge) {
      badge.textContent = `${data.tier === "pro" ? "Pro" : "Free"} · 剩余 ${data.remaining}`;
    }
    const detail = byId("billing-detail");
    if (detail) {
      detail.textContent = data.license
        ? `License：${data.license.userId}，到期 ${data.license.expiresAt}`
        : "尚未激活订阅。";
    }
  } catch (error) {
    setStatus("status-line", errorText(error), "error");
  }
}

async function activateLicense(event) {
  event.preventDefault();
  const input = byId("license-token");
  const token = input && typeof input.value === "string" ? input.value.trim() : "";
  if (token.length === 0) {
    setStatus("license-message", "请输入 License Token。", "error");
    return;
  }
  try {
    const data = await call("billing:activate", { token });
    setStatus("license-message", `已激活 ${data.tier}，额度 ${data.remaining}。`, "ok");
    input.value = "";
    await Promise.all([loadBilling(), refreshSnapshot()]);
  } catch (error) {
    setStatus("license-message", errorText(error), "error");
  }
}

async function loadLlmConfig() {
  try {
    const config = await call("llm:get-config");
    if (config.configured) {
      setStatus("llm-status", `已配置 ${config.model}（${config.apiKeyPreview}）。`, "ok");
      const model = byId("llm-model");
      const baseUrl = byId("llm-base-url");
      const temperature = byId("llm-temperature");
      if (model) model.value = config.model;
      if (baseUrl) baseUrl.value = config.baseUrl;
      if (temperature) temperature.value = String(config.temperature);
    } else {
      setStatus("llm-status", "尚未配置 BYOK API Key。");
    }
  } catch (error) {
    setStatus("llm-status", errorText(error), "error");
  }
}

async function saveLlmConfig(event) {
  event.preventDefault();
  const apiKeyNode = byId("llm-api-key");
  const modelNode = byId("llm-model");
  const baseUrlNode = byId("llm-base-url");
  const temperatureNode = byId("llm-temperature");
  const apiKey = apiKeyNode ? apiKeyNode.value.trim() : "";
  const model = modelNode ? modelNode.value.trim() : "";
  const baseUrl = baseUrlNode ? baseUrlNode.value.trim() : "";
  const temperature = temperatureNode ? Number(temperatureNode.value) : NaN;
  if (apiKey.length === 0 || model.length === 0) {
    setStatus("llm-status", "API Key 与模型均为必填。", "error");
    return;
  }
  const payload = { apiKey, model, temperature: Number.isFinite(temperature) ? temperature : 0.2 };
  if (baseUrl.length > 0) payload.baseUrl = baseUrl;
  try {
    await call("llm:set-config", payload);
    if (apiKeyNode) apiKeyNode.value = "";
    await loadLlmConfig();
  } catch (error) {
    setStatus("llm-status", errorText(error), "error");
  }
}

function renderApiKeys(keys) {
  const list = byId("api-key-list");
  if (!list) return;
  list.replaceChildren();
  if (keys.length === 0) {
    list.append(element("li", "key-empty", "暂无本地 Key。"));
    return;
  }
  for (const key of keys) {
    const item = element("li", "key-item");
    item.append(
      element("span", "key-masked", key.masked),
      element("span", `key-state ${key.revoked ? "revoked" : "active"}`, key.revoked ? "已撤销" : "有效"),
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

async function loadApiKeys() {
  try {
    const keys = await call("apikeys:list");
    renderApiKeys(keys);
  } catch (error) {
    setStatus("api-key-once", errorText(error), "error");
  }
}

async function createApiKey() {
  try {
    const data = await call("apikeys:issue");
    setStatus("api-key-once", `新 Key（仅显示一次）：${data.plainKey}`, "ok");
    await loadApiKeys();
  } catch (error) {
    setStatus("api-key-once", errorText(error), "error");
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

function wireAccounts() {
  const sync = byId("btn-sync-all");
  const briefing = byId("btn-briefing");
  const createKey = byId("api-key-create");
  const licenseForm = byId("license-form");
  const llmForm = byId("llm-form");
  if (sync) sync.addEventListener("click", () => void syncAll());
  if (briefing) briefing.addEventListener("click", () => void generateBriefing());
  if (createKey) createKey.addEventListener("click", () => void createApiKey());
  if (licenseForm) licenseForm.addEventListener("submit", (event) => void activateLicense(event));
  if (llmForm) llmForm.addEventListener("submit", (event) => void saveLlmConfig(event));
}

// --- startup & polling --------------------------------------------------------

async function loadSnapshot() {
  try {
    const snapshot = await call("workspace:snapshot");
    setConnection(false);
    seedFinishedReplies(snapshot);
    applySnapshot(snapshot);
  } catch (error) {
    setConnection(true);
    setStatus("status-line", INTERRUPTED_TEXT, "error");
  }
}

function seedFinishedReplies(snapshot) {
  const records = snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents : [];
  for (const record of records) {
    if (!record || record.type !== "chat-reply") continue;
    if (record.state === "succeeded" || record.state === "failed" || record.state === "cancelled") {
      repliedSubagents.add(replyIdentity(record));
    }
  }
}

async function refreshSnapshot() {
  try {
    const snapshot = await call("workspace:snapshot");
    setConnection(false);
    applySnapshot(snapshot);
  } catch (error) {
    setConnection(true);
    setStatus("status-line", INTERRUPTED_TEXT, "error");
  }
}

function startPolling() {
  if (poller) return;
  poller = createPoller(
    () => call("workspace:snapshot"),
    (snapshot) => {
      setConnection(false);
      applySnapshot(snapshot);
    },
    {
      setInterval: (callback, intervalMs) => window.setInterval(callback, intervalMs),
      clearInterval: (handle) => window.clearInterval(handle),
    },
    POLL_INTERVAL_MS,
    () => setConnection(true),
  );
  poller.start();
}

function wireChat() {
  const form = byId("chat-form");
  if (!form) return;
  form.addEventListener("submit", (event) => void submitChat(event));
}

async function init() {
  document.body.dataset.platform = platformId();
  wireTabs();
  wireChat();
  wireShortcuts();
  wireStyle();
  wireSubagents();
  wireMcpImport();
  wireAccounts();
  wireEditor();
  wireStudio();
  renderTabs();
  syncSubagentVisibility();
  syncStyleVisibility();
  renderEditor(true);
  renderChatEmptyState();

  await loadSnapshot();
  await Promise.all([loadPlatforms(), loadBilling(), loadLlmConfig(), loadApiKeys()]);
  syncSessionPolling();
  startPolling();
}

window.addEventListener("beforeunload", () => {
  if (poller) poller.stop();
  if (sessionPoller) sessionPoller.stop();
});

void init();
