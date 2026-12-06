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

const LLM_PRESETS = {
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  ollama: { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5", apiKey: "ollama" },
};

export function llmPreset(name) {
  const preset = LLM_PRESETS[name];
  return preset ? { ...preset } : null;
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

// --- Slice 7: schedule and batch push rendering ------------------------------

export const PLATFORM_LABELS = {
  "wechat-mp": "公众号",
  xiaohongshu: "小红书",
  douyin: "抖音",
  x: "X",
};

const SCHEDULE_STATUS_TEXT = {
  draft: "草稿",
  scheduled: "已排期",
  ready_in_draftbox: "已入草稿箱",
  completed: "已完成",
  attention_needed: "需处理",
};

const SCHEDULE_STATUS_TONE = {
  draft: "muted",
  scheduled: "brand",
  ready_in_draftbox: "ok",
  completed: "muted",
  attention_needed: "error",
};

const DRAFT_BATCH_TEXT = {
  pushed: "已入草稿箱",
  copy_required: "需复制到 X",
  guardrail_blocked: "合规阻断",
  session_expired: "会话过期",
  human_action_required: "需人工验证",
  session_not_ready: "会话未就绪",
  push_not_configured: "未配置草稿箱",
  draft_unsupported: "平台不支持",
  failed: "失败",
};

const DRAFT_BATCH_TONE = {
  pushed: "ok",
  copy_required: "muted",
  guardrail_blocked: "error",
  session_expired: "error",
  human_action_required: "error",
  session_not_ready: "error",
  push_not_configured: "error",
  draft_unsupported: "error",
  failed: "error",
};

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function platformLabel(platform) {
  return PLATFORM_LABELS[platform] ?? "未知平台";
}

export function scheduleStatusLabel(status) {
  return SCHEDULE_STATUS_TEXT[status] ?? "未知状态";
}

export function scheduleStatusTone(status) {
  return SCHEDULE_STATUS_TONE[status] ?? "muted";
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfLocalDay(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function parseTime(value) {
  if (typeof value !== "string" || value.length === 0) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

function compareScheduleItems(a, b) {
  const left = parseTime(a && a.plannedAt);
  const right = parseTime(b && b.plannedAt);
  if (left !== right) return left < right ? -1 : 1;
  const leftCreated = typeof (a && a.createdAt) === "string" ? a.createdAt : "";
  const rightCreated = typeof (b && b.createdAt) === "string" ? b.createdAt : "";
  return leftCreated.localeCompare(rightCreated);
}

export function formatScheduleTime(value) {
  if (typeof value !== "string" || value.length === 0) return "未设时间";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未设时间";
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function toDateTimeLocal(value) {
  if (typeof value !== "string" || value.length === 0) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function groupScheduleItems(items) {
  const list = Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
  const planned = [];
  const unscheduled = [];
  for (const item of list) {
    if (typeof item.plannedAt === "string" && Number.isFinite(Date.parse(item.plannedAt))) {
      planned.push(item);
    } else {
      unscheduled.push(item);
    }
  }
  planned.sort(compareScheduleItems);
  unscheduled.sort(compareScheduleItems);
  const days = [];
  const byKey = new Map();
  for (const item of planned) {
    const dateKey = localDateKey(item.plannedAt);
    let group = byKey.get(dateKey);
    if (!group) {
      group = { dateKey, items: [] };
      byKey.set(dateKey, group);
      days.push(group);
    }
    group.items.push(item);
  }
  days.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return { days, unscheduled };
}

export function buildScheduleWeek(anchorIso, items) {
  const anchor = startOfLocalDay(anchorIso);
  const offset = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - offset);
  const grouped = groupScheduleItems(items);
  const byKey = new Map(grouped.days.map((group) => [group.dateKey, group.items]));
  const days = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index);
    const dateKey = localDateKey(date);
    days.push({
      dateKey,
      weekday: WEEKDAYS[index],
      dateLabel: `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`,
      items: byKey.get(dateKey) ?? [],
    });
  }
  const end = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const label =
    monday.getMonth() === end.getMonth()
      ? `${monday.getFullYear()}年${monday.getMonth() + 1}月${monday.getDate()}日 – ${end.getDate()}日`
      : `${monday.getFullYear()}年${monday.getMonth() + 1}月${monday.getDate()}日 – ${end.getMonth() + 1}月${end.getDate()}日`;
  return { weekStart: localDateKey(monday), label, days };
}

function scheduleTitle(item) {
  if (item && typeof item.title === "string" && item.title.length > 0) return item.title;
  if (item && typeof item.draftId === "string" && item.draftId.length > 0) return item.draftId;
  return "未命名草稿";
}

function scheduleStatusBadge(document, status) {
  const badge = document.createElement("span");
  badge.className = `schedule-status ${scheduleStatusTone(status)}`;
  badge.textContent = scheduleStatusLabel(status);
  return badge;
}

function scheduleItemNode(document, item, compact) {
  const row = document.createElement("li");
  row.className = "schedule-item";
  row.dataset.scheduleId = typeof item.id === "string" ? item.id : "";

  const platform = document.createElement("span");
  platform.className = `schedule-platform platform-${item.platform}`;
  platform.textContent = platformLabel(item.platform);

  const body = document.createElement("div");
  body.className = "schedule-item-body";
  const title = document.createElement("span");
  title.className = "schedule-title";
  title.textContent = scheduleTitle(item);
  const time = document.createElement("span");
  time.className = "schedule-time";
  time.textContent = formatScheduleTime(item.plannedAt);
  body.append(title, time);

  row.append(platform, body, scheduleStatusBadge(document, item.status));
  if (compact) return row;

  const actions = document.createElement("div");
  actions.className = "schedule-actions";
  const input = document.createElement("input");
  input.type = "datetime-local";
  input.className = "schedule-reschedule-input";
  input.dataset.scheduleId = row.dataset.scheduleId;
  input.value = toDateTimeLocal(item.plannedAt);

  const save = document.createElement("button");
  save.type = "button";
  save.className = "btn small";
  save.dataset.action = "reschedule";
  save.dataset.scheduleId = row.dataset.scheduleId;
  save.textContent = "保存改期";

  const complete = document.createElement("button");
  complete.type = "button";
  complete.className = "btn small";
  complete.dataset.action = "complete";
  complete.dataset.scheduleId = row.dataset.scheduleId;
  complete.textContent = "完成";

  actions.append(input, save, complete);
  row.append(actions);
  return row;
}

export function renderScheduleWeek(document, container, view) {
  const days = view && Array.isArray(view.days) ? view.days : [];
  const nodes = [];
  for (const day of days) {
    const cell = document.createElement("section");
    cell.className = "schedule-day";
    cell.dataset.date = day.dateKey;

    const head = document.createElement("div");
    head.className = "schedule-day-head";
    const weekday = document.createElement("span");
    weekday.className = "schedule-weekday";
    weekday.textContent = day.weekday;
    const date = document.createElement("span");
    date.className = "schedule-day-date";
    date.textContent = day.dateLabel;
    head.append(weekday, date);
    cell.append(head);

    if (!Array.isArray(day.items) || day.items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "schedule-day-empty";
      empty.textContent = "无排期";
      cell.append(empty);
    } else {
      const list = document.createElement("ul");
      list.className = "schedule-day-items";
      for (const item of day.items) list.append(scheduleItemNode(document, item, true));
      cell.append(list);
    }
    nodes.push(cell);
  }
  if (nodes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "schedule-week-empty";
    empty.textContent = "暂无排期。";
    nodes.push(empty);
  }
  container.replaceChildren(...nodes);
  return container;
}

export function renderScheduleList(document, container, items) {
  const grouped = groupScheduleItems(items);
  const ordered = [...grouped.days.flatMap((day) => day.items), ...grouped.unscheduled];
  const nodes = ordered.map((item) => scheduleItemNode(document, item, false));
  if (nodes.length === 0) {
    const empty = document.createElement("li");
    empty.className = "schedule-list-empty";
    empty.textContent = "暂无排期。";
    nodes.push(empty);
  }
  container.replaceChildren(...nodes);
  return container;
}

export function renderDraftBatchResults(document, container, results) {
  const list = Array.isArray(results) ? results : [];
  const nodes = [];
  const pushed = list.filter((result) => result && result.status === "pushed").length;
  const summary = document.createElement("p");
  summary.className = "batch-summary";
  summary.textContent = list.length === 0 ? "尚未批量推送。" : `批量结果：成功 ${pushed} / 共 ${list.length}`;
  nodes.push(summary);

  for (const result of list) {
    if (!result || typeof result !== "object") continue;
    const row = document.createElement("div");
    row.className = "batch-result";
    row.dataset.status = typeof result.status === "string" ? result.status : "failed";

    const platform = document.createElement("span");
    platform.className = "batch-platform";
    platform.textContent = platformLabel(result.platform);

    const status = document.createElement("span");
    const tone = DRAFT_BATCH_TONE[result.status] ?? "muted";
    status.className = `batch-status ${tone}`;
    status.textContent = DRAFT_BATCH_TEXT[result.status] ?? "未知结果";

    row.append(platform, status);
    if (typeof result.errorCode === "string" && result.errorCode.length > 0) {
      const code = document.createElement("span");
      code.className = "batch-code";
      code.textContent = result.errorCode;
      row.append(code);
    }
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    if (warnings.length > 0) {
      const warn = document.createElement("span");
      warn.className = "batch-warning";
      warn.textContent = `提醒 ${warnings.length} 项`;
      row.append(warn);
    }
    nodes.push(row);
  }
  container.replaceChildren(...nodes);
  return container;
}

export function scheduleCatchUpSummary(items, nowIso, windowMs = 24 * 60 * 60 * 1000) {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return { count: 0, message: null };
  let count = 0;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.status !== "scheduled") continue;
    const planned = parseTime(item.plannedAt);
    if (!Number.isFinite(planned)) continue;
    const overdueMs = now - planned;
    if (overdueMs >= 0 && overdueMs <= windowMs) count += 1;
  }
  return {
    count,
    message: count > 0 ? `您有 ${count} 条定时创作计划已到时间` : null,
  };
}

export function syncScheduleEmptyState(empty, items) {
  if (!empty) return null;
  empty.hidden = Array.isArray(items) && items.length > 0;
  return empty;
}
