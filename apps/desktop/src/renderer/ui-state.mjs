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
