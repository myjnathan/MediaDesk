export type FinderKind = "work" | "bilingual" | "file" | "wiki" | "task" | "setting";
export type FinderTab = "workshop" | "sources" | "today" | "schedule";
export type FinderSection = "ai" | "platforms" | "tools" | "appearance";

export type FinderTarget =
  | { kind: "work"; id: string }
  | { kind: "bilingual"; id: string }
  | { kind: "source"; folderId: string; relPath: string }
  | { kind: "wiki"; topicId: string }
  | { kind: "tab"; tab: FinderTab }
  | { kind: "settings"; section: FinderSection };

export type FinderEntry = {
  id: string;
  kind: FinderKind;
  group: string;
  title: string;
  detail: string;
  haystack: string;
  target: FinderTarget;
};

export type FinderGroup = { name: string; items: FinderEntry[] };

export type FinderWorkRow = { id: string; title: string; article?: boolean; video?: boolean; count?: number };
export type FinderBilingualRow = {
  id: string;
  goal?: string;
  xhsTitle?: string;
  xhsRevision?: number;
  xText?: string;
  xRevision?: number;
};
export type FinderFileRow = {
  folderId: string;
  folderName?: string;
  relPath: string;
  name: string;
  excerpt?: string;
  note?: string;
  matched?: boolean;
};
export type FinderWikiRow = { id: string; title: string; overview?: string; manualOpinion?: string };
export type FinderTaskRow = { id: string; title: string; detail: string; keywords?: string };

export type FinderIndex = {
  works: FinderWorkRow[];
  bilingual: FinderBilingualRow[];
  files: FinderFileRow[];
  wikis: FinderWikiRow[];
  tasks: FinderTaskRow[];
};

export const FINDER_SETTINGS: ReadonlyArray<{
  id: string;
  title: string;
  detail: string;
  section: FinderSection;
  keywords: string;
}> = [
  { id: "setting:ai", title: "API 与密钥", detail: "模型、供应商与本机密钥", section: "ai", keywords: "api key 密钥 模型 供应商 配置" },
  { id: "setting:platforms", title: "平台账号", detail: "小红书与 X 登录状态", section: "platforms", keywords: "平台 账号 小红书 x 登录 发布" },
  { id: "setting:tools", title: "工具与扩展", detail: "技能、搜索、记忆与连接器", section: "tools", keywords: "工具 扩展 技能 skill 搜索 记忆 mcp 连接器" },
  { id: "setting:appearance", title: "外观", detail: "主题、版面与显示", section: "appearance", keywords: "外观 主题 字体 样式 显示 界面" },
];

const GROUP_WORKS = "作品";
const GROUP_SOURCES = "资料与 Wiki";
const GROUP_TASKS = "任务与排期";
const GROUP_SETTINGS = "设置";
const EMPTY_LIMIT = 4;

function entry(
  id: string,
  kind: FinderKind,
  group: string,
  title: string,
  detail: string,
  keywords: string,
  target: FinderTarget,
): FinderEntry {
  return {
    id,
    kind,
    group,
    title,
    detail,
    haystack: [group, title, detail, keywords].join(" ").toLowerCase(),
    target,
  };
}

function workDetail(work: FinderWorkRow): string {
  if (work.video) return work.count && work.count > 1 ? "作品 · 图文与短片" : "作品 · 短片";
  if (work.article) return "作品 · 文章";
  return `作品 · ${work.count ?? 0} 张图片`;
}

function taskRows(rows: FinderTaskRow[]): FinderEntry[] {
  return rows.map((row) => entry(
    row.id,
    "task",
    GROUP_TASKS,
    row.title,
    row.detail,
    row.keywords ?? "",
    { kind: "tab", tab: "schedule" },
  ));
}

export function normalizeFinderQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function buildFinderGroups(rawIndex: FinderIndex, rawQuery: string, limit = 20): FinderGroup[] {
  const index = rawIndex ?? { works: [], bilingual: [], files: [], wikis: [], tasks: [] };
  const query = normalizeFinderQuery(rawQuery);
  const cap = query ? limit : EMPTY_LIMIT;
  const buckets = new Map<string, FinderEntry[]>();
  const add = (item: FinderEntry, alreadyMatched = false) => {
    if (query && !alreadyMatched && !item.haystack.includes(query)) return;
    const bucket = buckets.get(item.group) ?? [];
    if (bucket.length >= cap) return;
    bucket.push(item);
    buckets.set(item.group, bucket);
  };

  for (const work of index.works) {
    add(entry("work:" + work.id, "work", GROUP_WORKS, work.title, workDetail(work), "", { kind: "work", id: work.id }));
  }
  for (const doc of index.bilingual) {
    const title = doc.xhsTitle?.trim() || doc.goal?.trim() || "双语作品";
    const detail = `双语 · 小红书 v${doc.xhsRevision ?? 1} · X v${doc.xRevision ?? 1}`;
    add(entry("bilingual:" + doc.id, "bilingual", GROUP_WORKS, title, detail, `${doc.goal ?? ""} ${doc.xText ?? ""}`, { kind: "bilingual", id: doc.id }));
  }
  for (const file of index.files) {
    const where = file.folderName ? `${file.folderName} · ${file.relPath}` : file.relPath;
    const snippet = (file.excerpt || file.note || "").replace(/\s+/g, " ").trim().slice(0, 90);
    add(entry(
      `file:${file.folderId}/${file.relPath}`,
      "file",
      GROUP_SOURCES,
      file.name,
      snippet ? `${where} — ${snippet}` : where,
      `${file.excerpt ?? ""} ${file.note ?? ""}`,
      { kind: "source", folderId: file.folderId, relPath: file.relPath },
    ), Boolean(file.matched));
  }
  for (const topic of index.wikis) {
    const detail = topic.overview?.trim() ? `专题 Wiki · ${topic.overview.trim().slice(0, 90)}` : "专题 Wiki";
    add(entry("wiki:" + topic.id, "wiki", GROUP_SOURCES, topic.title, detail, topic.manualOpinion ?? "", { kind: "wiki", topicId: topic.id }));
  }
  for (const task of taskRows(index.tasks)) add(task);
  for (const setting of FINDER_SETTINGS) {
    add(entry(setting.id, "setting", GROUP_SETTINGS, setting.title, setting.detail, setting.keywords, { kind: "settings", section: setting.section }));
  }

  return [GROUP_WORKS, GROUP_SOURCES, GROUP_TASKS, GROUP_SETTINGS]
    .map((name) => ({ name, items: buckets.get(name) ?? [] }))
    .filter((group) => group.items.length > 0);
}

export function firstFinderEntry(groups: FinderGroup[]): FinderEntry | null {
  for (const group of groups) {
    if (group.items.length > 0) return group.items[0]!;
  }
  return null;
}

export interface FinderState {
  open: boolean;
  query: string;
  accountKey: string;
}

export type FinderAction =
  | { type: "open"; accountKey: string }
  | { type: "close" }
  | { type: "query"; value: string }
  | { type: "account"; accountKey: string };

export function initialFinderState(accountKey = "default"): FinderState {
  return { open: false, query: "", accountKey };
}

export function finderReducer(state: FinderState, action: FinderAction): FinderState {
  if (action.type === "open") {
    if (!state.open || action.accountKey !== state.accountKey) {
      return { open: true, query: "", accountKey: action.accountKey };
    }
    return { ...state, open: true };
  }
  if (action.type === "close") {
    return state.open || state.query
      ? { open: false, query: "", accountKey: state.accountKey }
      : state;
  }
  if (action.type === "query") return { ...state, query: action.value };
  return { open: false, query: "", accountKey: action.accountKey };
}

export function accountKeyOf(id: string | null | undefined): string {
  return id ?? "default";
}

export function isStaleResult(ownerKey: string, currentKey: string): boolean {
  return ownerKey !== currentKey;
}
