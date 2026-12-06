export const TABS = ["today", "workshop", "schedule", "accounts"];

export const TAB_LABELS = {
  today: "今日",
  workshop: "工坊",
  schedule: "排期",
  accounts: "账号",
};

const MAX_MESSAGES = 200;

const TYPE_TEXT = {
  "chat-reply": "对话",
  guardrail: "合规预检",
  echo: "回声",
};

const STATE_TEXT = {
  queued: "排队中",
  running: "运行中",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

const STATE_TONE = {
  queued: "muted",
  running: "running",
  succeeded: "ok",
  failed: "error",
  cancelled: "muted",
};

export function createUiState() {
  return {
    activeTab: "today",
    subagentsCollapsed: true,
    styleOpen: false,
    selectedDraftId: null,
    exportPath: null,
    editorContent: "",
    editorTitle: "",
    editorDirty: false,
    messages: [],
    snapshot: null,
  };
}

export function setActiveTab(state, tab) {
  if (!TABS.includes(tab) || state.activeTab === tab) return state;
  return { ...state, activeTab: tab };
}

export function toggleSubagents(state) {
  return { ...state, subagentsCollapsed: !state.subagentsCollapsed };
}

export function appendChatMessage(state, message) {
  const messages = [...state.messages, message];
  const capped = messages.length > MAX_MESSAGES ? messages.slice(messages.length - MAX_MESSAGES) : messages;
  return { ...state, messages: capped };
}

export function mergeSnapshot(state, snapshot) {
  return { ...state, snapshot };
}

export function subagentLabel(record) {
  const type = record && typeof record.type === "string" ? record.type : "";
  const value = record && typeof record.state === "string" ? record.state : "";
  return {
    typeText: TYPE_TEXT[type] ?? (type.length > 0 ? type : "未知"),
    stateText: STATE_TEXT[value] ?? "未知",
    tone: STATE_TONE[value] ?? "muted",
  };
}

export function chatReplyFrom(record) {
  if (!record || record.state !== "succeeded") return null;
  const result = record.result;
  if (result && typeof result === "object" && typeof result.reply === "string") return result.reply;
  return null;
}

export function replyIdentity(record) {
  if (!record || typeof record !== "object") return "";
  const id = typeof record.id === "string" ? record.id : "";
  const createdAt = typeof record.createdAt === "string" ? record.createdAt : "";
  return `${createdAt}|${id}`;
}

export function createPoller(fetchSnapshot, onSnapshot, timers, intervalMs = 1000, onError = null) {
  let handle = null;
  let running = false;
  let inflight = false;

  const tick = async () => {
    if (inflight) return;
    inflight = true;
    try {
      const snapshot = await fetchSnapshot();
      if (running) onSnapshot(snapshot);
    } catch (error) {
      if (running && typeof onError === "function") onError(error);
    } finally {
      inflight = false;
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      handle = timers.setInterval(() => {
        void tick();
      }, intervalMs);
    },
    stop() {
      running = false;
      if (handle !== null) {
        timers.clearInterval(handle);
        handle = null;
      }
    },
    isRunning() {
      return running;
    },
  };
}

export function renderMcpServerSelect(document, select, servers, previousKey = null) {
  const key = servers.map((server) => server.id).join("|");
  if (key === previousKey) return null;
  select.replaceChildren();
  if (servers.length === 0) {
    const option = document.createElement("option");
    option.textContent = "在 mcp-servers.json 注册 Notion / Google Docs";
    option.value = "";
    option.disabled = true;
    option.selected = true;
    select.append(option);
    select.disabled = true;
    return key;
  }
  select.disabled = false;
  for (const server of servers) {
    const option = document.createElement("option");
    option.textContent = server.name || server.id;
    option.value = server.id;
    select.append(option);
  }
  return key;
}

export function renderTabBar(document, state) {
  const bar = document.createElement("div");
  bar.className = "workspace-tabs";
  for (const tab of TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "workspace-tab";
    button.textContent = TAB_LABELS[tab];
    button.setAttribute("role", "tab");
    button.setAttribute("id", `tab-${tab}`);
    button.setAttribute("aria-controls", `panel-${tab}`);
    button.setAttribute("aria-selected", state.activeTab === tab ? "true" : "false");
    bar.append(button);
  }
  return bar;
}

export function selectDraft(state, draft) {
  return {
    ...state,
    selectedDraftId: draft && typeof draft.id === "string" ? draft.id : null,
    editorContent: draft && typeof draft.markdown === "string" ? draft.markdown : "",
    editorTitle: draft && typeof draft.title === "string" ? draft.title : "",
    editorDirty: false,
  };
}

export function setEditorContent(state, content, title) {
  return {
    ...state,
    editorContent: typeof content === "string" ? content : "",
    editorTitle: typeof title === "string" ? title : state.editorTitle,
    editorDirty: true,
  };
}

export function markEditorSaved(state, result) {
  return {
    ...state,
    editorContent: result && typeof result.content === "string" ? result.content : state.editorContent,
    editorTitle: result && typeof result.title === "string" ? result.title : state.editorTitle,
    editorDirty: false,
  };
}

export function applyStudioEditResult(state, result) {
  return markEditorSaved(state, result);
}

export function clearDraftSelection(state) {
  return {
    ...state,
    selectedDraftId: null,
    editorContent: "",
    editorTitle: "",
    editorDirty: false,
  };
}

export function guardrailTone(finding) {
  return finding && finding.severity === "block" ? "block" : "warn";
}

export function renderDraftList(document, drafts, selectedId) {
  const list = document.createElement("ul");
  list.className = "draft-list";
  if (!Array.isArray(drafts) || drafts.length === 0) {
    const empty = document.createElement("li");
    empty.className = "draft-empty";
    empty.textContent = "暂无导入草稿。";
    list.append(empty);
    return list;
  }
  for (const draft of drafts) {
    const item = document.createElement("li");
    item.className = draft.id === selectedId ? "draft-item selected" : "draft-item";
    const select = document.createElement("button");
    select.type = "button";
    select.className = "draft-select";
    select.dataset.draftId = draft.id;
    select.textContent = draft.title || "未命名";
    const meta = document.createElement("span");
    meta.className = "draft-meta";
    meta.textContent = `${draft.source || "外部"} · ${draft.status || "draft"}`;
    item.append(select, meta);
    list.append(item);
  }
  return list;
}

export function renderCardPages(document, pages) {
  const container = document.createElement("div");
  container.className = "card-pages";
  for (const page of Array.isArray(pages) ? pages : []) {
    if (typeof page.pngDataUrl === "string" && page.pngDataUrl.length > 0) {
      const figure = document.createElement("figure");
      figure.className = "card-page-figure";
      const image = document.createElement("img");
      image.className = "card-page";
      image.src = page.pngDataUrl;
      image.alt = `卡片第 ${page.index + 1} 页`;
      figure.append(image);
      container.append(figure);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "card-page-placeholder";
      placeholder.textContent = `第 ${page.index + 1} 页（PNG 需桌面运行）`;
      container.append(placeholder);
    }
  }
  return container;
}

export function renderGuardrailReport(document, report) {
  const list = document.createElement("ul");
  list.className = "guardrail-report";
  const findings = report && Array.isArray(report.findings) ? report.findings : [];
  if (findings.length === 0) {
    const ok = document.createElement("li");
    ok.className = "guardrail-ok";
    ok.textContent = "未发现合规问题。";
    list.append(ok);
    return list;
  }
  for (const finding of findings) {
    const item = document.createElement("li");
    item.className = `guardrail-finding ${guardrailTone(finding)}`;
    item.textContent = finding.message || finding.code || "合规提示";
    list.append(item);
  }
  return list;
}

export function renderSubagentList(document, records) {
  const list = document.createElement("ul");
  list.className = "subagent-list";
  for (const record of records) {
    const label = subagentLabel(record);
    const item = document.createElement("li");
    item.className = `subagent-item state-${record.state}`;

    const type = document.createElement("span");
    type.className = "subagent-type";
    type.textContent = label.typeText;

    const status = document.createElement("span");
    status.className = `subagent-state ${label.tone}`;
    status.textContent = label.stateText;

    item.append(type, status);

    const progress = Array.isArray(record.progress) ? record.progress : [];
    if (progress.length > 0) {
      const line = document.createElement("p");
      line.className = "subagent-progress";
      line.textContent = progress[progress.length - 1];
      item.append(line);
    }

    if (record.state === "queued" || record.state === "running") {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn small";
      cancel.textContent = "取消";
      cancel.dataset.subagentId = record.id;
      item.append(cancel);
    }

    list.append(item);
  }
  return list;
}

export const SESSION_STATE_TEXT = {
  idle: "未登录",
  opening: "打开中",
  awaiting_user: "等待扫码",
  human_action_required: "需要人工验证",
  authenticated: "已登录",
  expired: "已过期",
  closed: "已关闭",
  error: "出错",
};

export function sessionStateText(view) {
  const state = view && typeof view.state === "string" ? view.state : "idle";
  return SESSION_STATE_TEXT[state] ?? "未知";
}

export function sessionNeedsHuman(view) {
  return Boolean(view && view.state === "human_action_required");
}

export function renderSessionGrid(document, views, onStart) {
  const grid = document.createElement("div");
  grid.className = "session-grid";
  for (const view of Array.isArray(views) ? views : []) {
    const card = document.createElement("article");
    card.className = `session-card state-${view.state}`;

    const name = document.createElement("span");
    name.className = "session-name";
    name.textContent = view.displayName || view.platform;

    const state = document.createElement("span");
    state.className = "session-state";
    state.textContent = sessionStateText(view);

    const start = document.createElement("button");
    start.type = "button";
    start.className = "btn small session-start";
    start.textContent = view.state === "authenticated" ? "重新登录" : "打开登录";
    start.dataset.platform = view.platform;
    if (typeof onStart === "function") {
      start.addEventListener("click", () => onStart(view.platform));
    }

    card.append(name, state, start);
    grid.append(card);
  }
  return grid;
}
