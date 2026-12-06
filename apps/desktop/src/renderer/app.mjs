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
  buildScheduleWeek,
  renderScheduleWeek,
  renderScheduleList,
  renderDraftBatchResults,
  scheduleCatchUpSummary,
  syncScheduleEmptyState,
  llmPreset,
} from "./ui-state.mjs";

const ERROR_TEXT = {
  UNKNOWN_CHANNEL: "未知的本地接口。",
  INVALID_PAYLOAD: "输入不合法，请检查后重试。",
  INTERNAL_ERROR: "本地服务内部错误。",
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
  SCHEDULE_NOT_FOUND: "排期不存在或已删除。",
  SCHEDULE_INVALID: "排期参数不合法，请检查后重试。",
  TWEET_EMPTY: "推文清洗后为空，无法复制。",
  COMPOSER_UNAVAILABLE: "当前环境无法打开 X 发帖页。",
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
let mcpPresets = [];
let selectedPresetId = null;
let styleDirty = false;
let editorCanUndo = false;
let editorCanRedo = false;
let scheduleItems = [];
let scheduleScan = null;
let scheduleView = "week";
let scheduleAnchor = new Date().toISOString();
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
  if (state.activeTab === "schedule") void loadSchedule();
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

async function createLocalDraft() {
  try {
    const data = await call("drafts:create", {});
    await refreshSnapshot();
    if (data && data.draft) chooseDraft(data.draft);
    setStatus("draft-status-line", "已新建草稿。", "ok");
  } catch (error) {
    setStatus("draft-status-line", errorText(error), "error");
  }
}

function wireEditor() {
  const newDraft = byId("btn-new-draft");
  const editor = byId("draft-editor");
  const title = byId("draft-title");
  const save = byId("btn-editor-save");
  const undo = byId("btn-editor-undo");
  const redo = byId("btn-editor-redo");
  const close = byId("btn-editor-close");
  if (newDraft) newDraft.addEventListener("click", () => void createLocalDraft());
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
  const drafts = snapshot && Array.isArray(snapshot.drafts) ? snapshot.drafts : [];
  const subagents = snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents.length : 0;
  const draftCount = byId("schedule-draft-count");
  const subagentCount = byId("schedule-subagent-count");
  if (draftCount) draftCount.textContent = `草稿 ${drafts.length} 篇`;
  if (subagentCount) subagentCount.textContent = `子代理 ${subagents} 个`;
  renderScheduleDraftOptions(drafts);
}

function renderScheduleDraftOptions(drafts) {
  const select = byId("schedule-draft");
  if (!select) return;
  const previous = typeof select.value === "string" ? select.value : "";
  select.replaceChildren();
  if (drafts.length === 0) {
    const option = element("option", "", "暂无草稿");
    option.value = "";
    option.disabled = true;
    select.append(option);
    return;
  }
  for (const draft of drafts) {
    const option = element("option", "", draft.title || "未命名");
    option.value = draft.id;
    select.append(option);
  }
  if (drafts.some((draft) => draft.id === previous)) select.value = previous;
}

function enrichScheduleItems() {
  const drafts = draftsOf();
  return scheduleItems.map((item) => {
    const draft = drafts.find((entry) => entry.id === item.draftId);
    return {
      ...item,
      title: draft && typeof draft.title === "string" ? draft.title : "",
    };
  });
}

function renderScheduleCatchup() {
  const banner = byId("schedule-catchup");
  if (!banner) return;
  const scan = scheduleScan && typeof scheduleScan === "object" ? scheduleScan : {};
  const derived = scheduleCatchUpSummary(scheduleItems, new Date().toISOString());
  const count = Math.max(Number(scan.catchUpCount) || 0, derived.count);
  banner.hidden = count <= 0;
  banner.textContent =
    count > 0
      ? scan.message || derived.message || `您有 ${count} 条定时创作计划已到时间`
      : "";
}

function renderScheduleViews() {
  const weekButton = byId("btn-schedule-view-week");
  const listButton = byId("btn-schedule-view-list");
  const weekView = byId("schedule-week-view");
  const listView = byId("schedule-list-view");
  const showWeek = scheduleView === "week";
  if (weekButton) weekButton.setAttribute("aria-pressed", showWeek ? "true" : "false");
  if (listButton) listButton.setAttribute("aria-pressed", showWeek ? "false" : "true");
  if (weekView) weekView.hidden = !showWeek;
  if (listView) listView.hidden = showWeek;

  const items = enrichScheduleItems();
  const week = buildScheduleWeek(scheduleAnchor, items);
  const label = byId("schedule-week-label");
  if (label) label.textContent = week.label;
  const grid = byId("schedule-week-grid");
  if (grid) renderScheduleWeek(document, grid, week);
  const list = byId("schedule-list");
  if (list) renderScheduleList(document, list, items);
  syncScheduleEmptyState(byId("schedule-empty"), scheduleItems);
  renderScheduleCatchup();
}

async function loadSchedule() {
  try {
    const data = await call("schedule:list");
    scheduleItems = data && Array.isArray(data.items) ? data.items : [];
    scheduleScan = data && data.scan && typeof data.scan === "object" ? data.scan : null;
    renderScheduleViews();
  } catch (error) {
    setStatus("schedule-status-line", errorText(error), "error");
  }
}

function selectedValue(id) {
  const node = byId(id);
  return node && typeof node.value === "string" ? node.value : "";
}

function shiftScheduleWeek(days) {
  const parsed = new Date(scheduleAnchor);
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  scheduleAnchor = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days).toISOString();
  renderScheduleViews();
}

async function createSchedule(event) {
  if (event) event.preventDefault();
  const draftId = selectedValue("schedule-draft");
  if (!draftId) {
    setStatus("schedule-status-line", "请先选择草稿。", "error");
    return;
  }
  const raw = selectedValue("schedule-planned-at");
  if (raw.length === 0) {
    setStatus("schedule-status-line", "请选择计划时间。", "error");
    return;
  }
  const plannedAt = new Date(raw);
  if (Number.isNaN(plannedAt.getTime())) {
    setStatus("schedule-status-line", "计划时间不合法。", "error");
    return;
  }
  await submitScheduleCreate({
    draftId,
    platform: selectedValue("schedule-platform") || "wechat-mp",
    plannedAt: plannedAt.toISOString(),
  });
}

async function saveScheduleDraft() {
  const draftId = selectedValue("schedule-draft");
  if (!draftId) {
    setStatus("schedule-status-line", "请先选择草稿。", "error");
    return;
  }
  await submitScheduleCreate({
    draftId,
    platform: selectedValue("schedule-platform") || "wechat-mp",
    plannedAt: null,
  });
}

async function submitScheduleCreate(payload) {
  try {
    await call("schedule:create", payload);
    setStatus(
      "schedule-status-line",
      payload.plannedAt ? "已创建定时排期（仅提醒，不自动发布）。" : "已保存为排期草稿。",
      "ok",
    );
    await loadSchedule();
  } catch (error) {
    setStatus("schedule-status-line", errorText(error), "error");
  }
}

async function handleScheduleAction(event) {
  const target = event && event.target;
  const button =
    target && typeof target.closest === "function" ? target.closest("button[data-action]") : null;
  if (!button) return;
  const id = button.dataset.scheduleId;
  if (!id) return;
  try {
    if (button.dataset.action === "complete") {
      await call("schedule:complete", { id });
      setStatus("schedule-status-line", "已标记完成。", "ok");
    } else if (button.dataset.action === "reschedule") {
      const input =
        button.parentElement && typeof button.parentElement.querySelector === "function"
          ? button.parentElement.querySelector("input.schedule-reschedule-input")
          : null;
      const raw = input && typeof input.value === "string" ? input.value : "";
      const plannedAt = raw.length > 0 ? new Date(raw) : null;
      if (!plannedAt || Number.isNaN(plannedAt.getTime())) {
        setStatus("schedule-status-line", "请选择改期时间。", "error");
        return;
      }
      await call("schedule:reschedule", { id, plannedAt: plannedAt.toISOString() });
      setStatus("schedule-status-line", "已更新计划时间。", "ok");
    } else {
      return;
    }
    await loadSchedule();
  } catch (error) {
    setStatus("schedule-status-line", errorText(error), "error");
  }
}

function wireSchedule() {
  const weekButton = byId("btn-schedule-view-week");
  const listButton = byId("btn-schedule-view-list");
  const prev = byId("btn-schedule-prev-week");
  const next = byId("btn-schedule-next-week");
  const form = byId("schedule-create-form");
  const saveDraft = byId("btn-schedule-save-draft");
  const list = byId("schedule-list");
  if (weekButton) {
    weekButton.addEventListener("click", () => {
      scheduleView = "week";
      renderScheduleViews();
    });
  }
  if (listButton) {
    listButton.addEventListener("click", () => {
      scheduleView = "list";
      renderScheduleViews();
    });
  }
  if (prev) prev.addEventListener("click", () => shiftScheduleWeek(-7));
  if (next) next.addEventListener("click", () => shiftScheduleWeek(7));
  if (form) form.addEventListener("submit", (event) => void createSchedule(event));
  if (saveDraft) saveDraft.addEventListener("click", () => void saveScheduleDraft());
  if (list) list.addEventListener("click", (event) => void handleScheduleAction(event));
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

function selectedScale() {
  const node = byId("card-scale");
  return node && node.value === "2" ? 2 : 1;
}

async function copyWechatRich() {
  const values = editorValues();
  if (values.markdown.trim().length === 0) {
    setStatus("wechat-status", "请先选择草稿或输入正文。", "error");
    return;
  }
  try {
    const result = await call("studio:copy-wechat", {
      markdown: values.markdown,
      title: values.title,
      theme: selectedTheme(),
    });
    const warn = Array.isArray(result.warnings) ? result.warnings.length : 0;
    setStatus(
      "wechat-status",
      warn > 0
        ? `已复制公众号排版（${warn} 条提示）。`
        : "已复制公众号排版，请到公众号后台按 Cmd+V / Ctrl+V 粘贴。",
      "ok",
    );
  } catch (error) {
    setStatus("wechat-status", errorText(error), "error");
  }
}

async function exportCards(format) {
  const values = editorValues();
  if (values.markdown.trim().length === 0) {
    setStatus("export-status", "请先选择草稿或输入正文。", "error");
    return;
  }
  try {
    const result = await call("studio:export-cards", {
      markdown: values.markdown,
      title: values.title,
      theme: selectedTheme(),
      scale: selectedScale(),
      format,
    });
    const open = byId("btn-open-export");
    if (result.cancelled) {
      setStatus("export-status", "已取消导出。", "");
      if (open) open.disabled = true;
      return;
    }
    state.exportPath = result.zipPath || result.directory;
    if (open) open.disabled = false;
    setStatus("export-status", `已导出 ${result.pageCount} 页到 ${result.directory}`, "ok");
  } catch (error) {
    setStatus("export-status", errorText(error), "error");
  }
}

async function revealExport() {
  if (!state.exportPath) return;
  try {
    await call("studio:reveal-export", { path: state.exportPath });
  } catch (error) {
    setStatus("export-status", errorText(error), "error");
  }
}

const CONNECTION_STATUS_TEXT = {
  connected: "已连接",
  auth_failed: "认证失败 (401)",
  spawn_failed: "进程启动失败 (ENOENT)",
  timeout: "连接超时",
  network_error: "网络错误",
  rpc_error: "协议错误",
  invalid_response: "响应无效",
};

function openMcpDrawer() {
  const drawer = byId("mcp-drawer");
  if (drawer) {
    drawer.open = true;
    if (typeof drawer.scrollIntoView === "function") {
      drawer.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }
  return refreshMcpServers();
}

function renderMcpPresets() {
  const list = byId("mcp-preset-list");
  if (!list) return;
  list.replaceChildren();
  for (const preset of mcpPresets) {
    const item = element("li", preset.id === selectedPresetId ? "draft-item selected" : "draft-item");
    const button = element("button", "draft-select", preset.label || preset.id);
    button.type = "button";
    button.addEventListener("click", () => {
      selectedPresetId = preset.id;
      renderMcpPresets();
      populatePresetForm(preset);
    });
    item.append(button);
    list.append(item);
  }
}

function populatePresetForm(preset) {
  const form = byId("mcp-preset-form");
  if (!form) return;
  form.replaceChildren();
  form.dataset.presetId = preset.id;
  for (const field of preset.fields) {
    const input = document.createElement("input");
    input.id = `mcp-preset-field-${field.key}`;
    input.type = field.kind === "secret" ? "password" : "text";
    input.autocomplete = "off";
    input.dataset.presetField = field.key;
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.required) input.required = true;
    const label = element("label", "", field.label || field.key);
    label.setAttribute("for", input.id);
    form.append(label, input);
  }
  const submit = element("button", "btn primary", `保存 ${preset.label || preset.id}`);
  submit.type = "submit";
  form.append(submit);
}

function collectPresetValues(form) {
  const values = {};
  for (const input of form.querySelectorAll("input[data-preset-field]")) {
    values[input.dataset.presetField] = typeof input.value === "string" ? input.value.trim() : "";
  }
  return values;
}

function buildPresetConfig(preset, values) {
  const config = { id: preset.id, name: preset.label || preset.id, transport: preset.transport };
  if (preset.id === "notion-remote") {
    config.url = values.url;
    config.headers = { Authorization: values.Authorization };
  } else if (preset.id === "notion-stdio") {
    config.command = "npx";
    config.args = ["-y", "@notionhq/notion-mcp-server"];
    config.env = { NOTION_API_KEY: values.NOTION_API_KEY };
  } else if (preset.id === "google-docs") {
    config.command = "npx";
    config.args = ["-y", "@modelcontextprotocol/server-gdrive"];
    config.env = { GOOGLE_OAUTH_TOKEN: values.GOOGLE_OAUTH_TOKEN };
  } else if (preset.id === "filesystem") {
    config.command = "npx";
    config.args = ["-y", "@modelcontextprotocol/server-filesystem", values.path];
  }
  return config;
}

async function submitPresetForm(event) {
  event.preventDefault();
  const form = byId("mcp-preset-form");
  if (!form) return;
  const preset = mcpPresets.find((item) => item.id === selectedPresetId);
  if (!preset) {
    setStatus("mcp-drawer-status", "请先选择一个预设。", "error");
    return;
  }
  const values = collectPresetValues(form);
  for (const field of preset.fields) {
    if (field.required && (values[field.key] || "").length === 0) {
      setStatus("mcp-drawer-status", `请填写${field.label || field.key}。`, "error");
      return;
    }
  }
  try {
    await call("mcp:save-server", { server: buildPresetConfig(preset, values) });
    for (const input of form.querySelectorAll("input")) {
      if (input.type === "password") input.value = "";
    }
    setStatus("mcp-drawer-status", `已保存 ${preset.label || preset.id}（密钥已存入 Vault）。`, "ok");
    await refreshMcpServers();
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

async function importMcpJson() {
  const input = byId("mcp-json-input");
  const document = input && typeof input.value === "string" ? input.value.trim() : "";
  if (document.length === 0) {
    setStatus("mcp-drawer-status", "请粘贴 MCP 地址 / npx 命令 / JSONC 或 claude mcp add。", "error");
    return;
  }
  try {
    const result = await call("mcp:import-json", { json: document });
    setStatus(
      "mcp-drawer-status",
      `已导入 ${result.imported.length} 个服务器（密钥已存入 Vault）。`,
      "ok",
    );
    await refreshMcpServers();
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

async function refreshMcpServers() {
  try {
    const result = await call("mcp:list-servers", {});
    mcpPresets = Array.isArray(result.presets) ? result.presets : [];
    renderMcpPresets();
    const list = byId("mcp-server-list");
    if (!list) return;
    list.replaceChildren();
    for (const server of result.servers) {
      const row = element("li", "draft-row");
      const label = `${server.name} · ${server.transport} · ${server.configured ? "已配置" : "未配置"}`;
      row.append(element("span", "draft-title", label));
      const tools = element("button", "btn small", "工具");
      tools.type = "button";
      tools.addEventListener("click", () => void listMcpTools(server.id));
      const test = element("button", "btn small", "测试连接");
      test.type = "button";
      test.addEventListener("click", () => void testMcpConnection(server.id));
      const remove = element("button", "btn small", "移除");
      remove.type = "button";
      remove.addEventListener("click", () => void removeMcpServer(server.id));
      row.append(tools, test, remove);
      list.append(row);
    }
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

async function removeMcpServer(id) {
  try {
    await call("mcp:remove-server", { id });
    setStatus("mcp-drawer-status", "已移除 MCP 服务器。", "ok");
    await refreshMcpServers();
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

async function listMcpTools(id) {
  try {
    const result = await call("mcp:list-tools", { id });
    const list = byId("mcp-tool-list");
    if (!list) return;
    list.replaceChildren();
    for (const tool of result.tools) {
      const row = element("li", "guardrail-row");
      row.append(
        element(
          "span",
          tool.enabled === false ? "draft-title muted" : "draft-title",
          tool.enabled === false ? `${tool.name}（Pull-Only 阻断）` : tool.name,
        ),
      );
      list.append(row);
    }
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

async function testMcpConnection(id) {
  try {
    const result = await call("mcp:test-connection", { id });
    const text =
      result.status === "connected"
        ? `已连接 · 发现 ${result.toolCount} 个只读工具`
        : CONNECTION_STATUS_TEXT[result.status] || result.status;
    setStatus("mcp-drawer-status", text, result.status === "connected" ? "ok" : "error");
  } catch (error) {
    setStatus("mcp-drawer-status", errorText(error), "error");
  }
}

function wireMcpDrawer() {
  const workshop = byId("btn-open-mcp-workshop");
  const accounts = byId("btn-open-mcp-accounts");
  const form = byId("mcp-preset-form");
  const importJson = byId("btn-mcp-import-json");
  if (workshop) workshop.addEventListener("click", () => void openMcpDrawer());
  if (accounts) {
    accounts.addEventListener("click", () => {
      selectTab("workshop");
      void openMcpDrawer();
    });
  }
  if (form) form.addEventListener("submit", (event) => void submitPresetForm(event));
  if (importJson) importJson.addEventListener("click", () => void importMcpJson());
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

function selectedPlatforms() {
  const select = byId("push-platforms");
  if (!select || !select.options) return [];
  return Array.from(select.options)
    .filter((option) => option.selected)
    .map((option) => option.value);
}

async function pushDraftsBatch() {
  if (!state.selectedDraftId) {
    setStatus("push-batch-status", "请先选择草稿。", "error");
    return;
  }
  if (state.editorDirty) {
    setStatus("push-batch-status", "请先保存草稿。", "error");
    return;
  }
  const platforms = selectedPlatforms();
  if (platforms.length === 0) {
    setStatus("push-batch-status", "请选择至少一个平台。", "error");
    return;
  }
  try {
    const data = await call("studio:push-drafts-batch", {
      draftId: state.selectedDraftId,
      platforms,
    });
    const results = data && Array.isArray(data.results) ? data.results : [];
    const container = byId("push-batch-status");
    if (container) {
      renderDraftBatchResults(document, container, results);
      const pushed = results.filter((result) => result.status === "pushed").length;
      container.dataset.tone = results.length > 0 && pushed === results.length ? "ok" : "error";
    }
    await loadSchedule();
    await refreshSnapshot();
  } catch (error) {
    setStatus("push-batch-status", errorText(error), "error");
  }
}

async function copyCompliantTweet() {
  if (!state.selectedDraftId) {
    setStatus("tweet-status", "请先选择草稿。", "error");
    return;
  }
  if (state.editorDirty) {
    setStatus("tweet-status", "请先保存草稿。", "error");
    return;
  }
  try {
    const data = await call("x:copy-compliant-tweet", { draftId: state.selectedDraftId });
    const warnings = data && Array.isArray(data.warnings) ? data.warnings : [];
    const suffix = warnings.length > 0 ? `（已处理 ${warnings.length} 条提醒）` : "";
    setStatus("tweet-status", `已复制合规文本并打开 X 发帖页（未发布）${suffix}。`, "ok");
  } catch (error) {
    setStatus("tweet-status", errorText(error), "error");
  }
}

function wireStudio() {
  const card = byId("btn-render-card");
  const wechat = byId("btn-render-wechat");
  const copy = byId("btn-copy-wechat");
  const rich = byId("btn-copy-wechat-rich");
  const png = byId("btn-export-png");
  const zip = byId("btn-export-zip");
  const openExport = byId("btn-open-export");
  const guardrail = byId("btn-guardrail");
  const push = byId("btn-push-drafts");
  const pushBatch = byId("btn-push-drafts-batch");
  const copyTweet = byId("btn-copy-tweet");
  if (card) card.addEventListener("click", () => void renderCardPreview());
  if (wechat) wechat.addEventListener("click", () => void renderWechatSource());
  if (copy) copy.addEventListener("click", () => void copyWechatSource());
  if (rich) rich.addEventListener("click", () => void copyWechatRich());
  if (png) png.addEventListener("click", () => void exportCards("png"));
  if (zip) zip.addEventListener("click", () => void exportCards("zip"));
  if (openExport) openExport.addEventListener("click", () => void revealExport());
  if (guardrail) guardrail.addEventListener("click", () => void runGuardrailPreview());
  if (push) push.addEventListener("click", () => void pushToDrafts());
  if (pushBatch) pushBatch.addEventListener("click", () => void pushDraftsBatch());
  if (copyTweet) copyTweet.addEventListener("click", () => void copyCompliantTweet());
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
    const actions = element("div", "platform-actions");
    const login = element("button", "btn btn-qr", "打开登录");
    login.type = "button";
    login.dataset.platform = platform.id;
    login.addEventListener("click", () => {
      void startSession(platform.id);
    });
    actions.append(login);
    if (platform.id === "x") {
      const composer = element("button", "btn", "打开 X 发帖页");
      composer.type = "button";
      composer.addEventListener("click", () => {
        void openXComposer();
      });
      actions.append(composer);
    }
    card.append(actions);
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

async function openXComposer() {
  const text = state.selectedDraftId ? state.editorContent || state.editorTitle : "";
  try {
    await call("x:open-composer", { text });
    setStatus("status-line", "已打开 X 发帖页（未发布）。", "ok");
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

function applyLlmPreset(name) {
  const preset = llmPreset(name);
  if (!preset) return;
  const apiKeyNode = byId("llm-api-key");
  const modelNode = byId("llm-model");
  const baseUrlNode = byId("llm-base-url");
  if (modelNode) modelNode.value = preset.model;
  if (baseUrlNode) baseUrlNode.value = preset.baseUrl;
  if (apiKeyNode && typeof preset.apiKey === "string") apiKeyNode.value = preset.apiKey;
  setStatus("llm-test-status", `已填入 ${name} 预设，保存后生效。`);
}

async function testLlmConnection() {
  const apiKeyNode = byId("llm-api-key");
  const modelNode = byId("llm-model");
  const baseUrlNode = byId("llm-base-url");
  const payload = {};
  const apiKey = apiKeyNode ? apiKeyNode.value.trim() : "";
  const model = modelNode ? modelNode.value.trim() : "";
  const baseUrl = baseUrlNode ? baseUrlNode.value.trim() : "";
  if (apiKey) payload.apiKey = apiKey;
  if (model) payload.model = model;
  if (baseUrl) payload.baseUrl = baseUrl;
  setStatus("llm-test-status", "正在测试连接…");
  try {
    const result = await call("llm:test-connection", payload);
    if (result && result.ok) {
      setStatus("llm-test-status", `连接成功：${result.model} · ${result.latencyMs}ms`, "ok");
    } else {
      const detail = result && typeof result.message === "string" ? result.message : "";
      const code = result && result.status ? `HTTP ${result.status}` : "连接失败";
      setStatus("llm-test-status", detail ? `${code}：${detail}` : code, "error");
    }
  } catch (error) {
    setStatus("llm-test-status", errorText(error), "error");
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
  const presetDeepseek = byId("llm-preset-deepseek");
  const presetOpenai = byId("llm-preset-openai");
  const presetOllama = byId("llm-preset-ollama");
  const llmTest = byId("btn-llm-test");
  if (sync) sync.addEventListener("click", () => void syncAll());
  if (briefing) briefing.addEventListener("click", () => void generateBriefing());
  if (createKey) createKey.addEventListener("click", () => void createApiKey());
  if (licenseForm) licenseForm.addEventListener("submit", (event) => void activateLicense(event));
  if (llmForm) llmForm.addEventListener("submit", (event) => void saveLlmConfig(event));
  if (presetDeepseek) presetDeepseek.addEventListener("click", () => applyLlmPreset("deepseek"));
  if (presetOpenai) presetOpenai.addEventListener("click", () => applyLlmPreset("openai"));
  if (presetOllama) presetOllama.addEventListener("click", () => applyLlmPreset("ollama"));
  if (llmTest) llmTest.addEventListener("click", () => void testLlmConnection());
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
  wireMcpDrawer();
  wireAccounts();
  wireEditor();
  wireStudio();
  wireSchedule();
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
