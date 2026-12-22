import { useEffect, useMemo, useState } from "react";
import { call, errorText } from "../../ipc.ts";
import type { Drawer, LegacyWork } from "../../state/app-store.ts";
import { useAppStore } from "../../state/app-store.ts";
import { formatPlanTime, type DelegateRow, type ScheduleRow } from "../../domain/tasks.ts";
import type { LibraryHit, WikiTopic } from "../sources/library-api.ts";
import { usableCount } from "../sources/library-count.ts";
import { requestSourceFocus } from "../source-focus.ts";
import { Dialog } from "../Dialog.tsx";

interface FinderEntry {
  id: string;
  title: string;
  detail: string;
  onSelect: () => void;
}

interface FinderGroup {
  name: string;
  entries: FinderEntry[];
}

const SETTINGS: Array<{ id: string; label: string; detail: string; keywords: string; drawer: Drawer }> = [
  { id: "ai", label: "模型 API 接入", detail: "供应商、密钥脱敏与连接测试", keywords: "api key 模型 密钥 llm", drawer: "api" },
  { id: "accounts", label: "平台账号与登录", detail: "平台会话、登录窗口与刷新", keywords: "账号 登录 会话 小红书 x", drawer: "accounts" },
  { id: "tools", label: "工具中心（Skills / MCP）", detail: "技能开关、MCP 服务器、Computer Use", keywords: "skills mcp 工具 技能 扩展", drawer: "tools" },
  { id: "background", label: "后台运行与主动性", detail: "关窗继续后台 vs 完全退出", keywords: "后台 委托 排期 窗口 运行", drawer: "background" },
  { id: "appearance", label: "外观", detail: "伙伴名称、形象与头像大小", keywords: "伙伴 皮肤 头像 大小 外观", drawer: "appearance" },
  { id: "migration", label: "资料迁移", detail: "从旧库只读复制并生成报告", keywords: "迁移 旧库 数据", drawer: "migration" },
  { id: "avatar", label: "个人信息与它了解的我", detail: "身份切换、记忆与待我处理", keywords: "身份 记忆 个人信息 待我处理", drawer: "avatar" },
];

export function FinderModal() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const setArea = useAppStore((state) => state.setArea);
  const setActiveWorkId = useAppStore((state) => state.setActiveWorkId);
  const account = useAppStore((state) => state.account);
  const bilingualList = useAppStore((state) => state.bilingualList);
  const accountKey = account?.currentId ?? "default";

  const [query, setQuery] = useState("");
  const [legacy, setLegacy] = useState<LegacyWork[]>([]);
  const [topics, setTopics] = useState<WikiTopic[]>([]);
  const [schedule, setSchedule] = useState<ScheduleRow[]>([]);
  const [delegates, setDelegates] = useState<DelegateRow[]>([]);
  const [hits, setHits] = useState<LibraryHit[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [works, wiki, reminders, background] = await Promise.all([
          call<LegacyWork[]>("studio:works", { op: "list" }),
          call<{ topics: WikiTopic[] }>("creator:library", { op: "wiki-list" }),
          call<ScheduleRow[]>("schedule:local", { op: "list" }),
          call<DelegateRow[]>("schedule:local", { op: "delegate-list" }),
        ]);
        if (!live) return;
        setLegacy(Array.isArray(works) ? works : []);
        setTopics(Array.isArray(wiki.topics) ? wiki.topics : []);
        setSchedule(Array.isArray(reminders) ? reminders : []);
        setDelegates(Array.isArray(background) ? background : []);
      } catch (err) {
        if (live) setError(errorText(err));
      }
    })();
    return () => {
      live = false;
    };
  }, [accountKey]);

  const needle = query.trim();
  useEffect(() => {
    let live = true;
    if (!needle) {
      setHits([]);
      return () => {
        live = false;
      };
    }
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await call<{ query: string; hits: LibraryHit[] }>("creator:library", {
            op: "search",
            query: needle,
          });
          if (!live) return;
          setHits(Array.isArray(result.hits) ? result.hits : []);
          setError("");
        } catch (err) {
          if (live) setError(errorText(err));
        }
      })();
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [needle, accountKey]);

  const groups = useMemo<FinderGroup[]>(() => {
    const text = needle.toLowerCase();
    if (!text) return [];
    const matches = (value: string) => value.toLowerCase().includes(text);
    const result: FinderGroup[] = [];

    const works: FinderEntry[] = [];
    for (const item of bilingualList) {
      const haystack = `${item.xhs.title} ${item.goal} ${item.x.text}`;
      if (!matches(haystack)) continue;
      works.push({
        id: `bilingual:${item.id}`,
        title: item.xhs.title || item.goal || "双语作品",
        detail: `双语作品 · 小红书 v${item.xhs.revision} · X v${item.x.revision}`,
        onSelect: () => {
          setActiveWorkId(`bilingual:${item.id}`);
          setDrawer("workDetail");
        },
      });
    }
    for (const item of legacy) {
      if (!matches(item.title)) continue;
      works.push({
        id: `legacy:${item.id}`,
        title: item.title || "本机作品",
        detail: `历史单语作品 · ${item.count} 个文件`,
        onSelect: () => {
          setActiveWorkId(`legacy:${item.id}`);
          setDrawer("workDetail");
        },
      });
    }
    if (works.length > 0) result.push({ name: "作品", entries: works });

    const docs: FinderEntry[] = [];
    for (const hit of hits) {
      docs.push({
        id: `file:${hit.folderId}/${hit.relPath}`,
        title: hit.name,
        detail: `${hit.folderName} · ${hit.relPath}`,
        onSelect: () => {
          requestSourceFocus({ kind: "file", folderId: hit.folderId, relPath: hit.relPath });
          setDrawer(null);
          setArea("sources");
        },
      });
    }
    for (const topic of topics) {
      const haystack = `${topic.title} ${topic.overview} ${topic.manualOpinion} ${topic.points.join(" ")}`;
      if (!matches(haystack)) continue;
      docs.push({
        id: `wiki:${topic.id}`,
        title: topic.title,
        detail: `专题 Wiki · ${usableCount(topic)} 份依据`,
        onSelect: () => {
          requestSourceFocus({ kind: "wiki", topicId: topic.id });
          setDrawer(null);
          setArea("sources");
        },
      });
    }
    if (docs.length > 0) result.push({ name: "资料与 Wiki", entries: docs });

    const tasks: FinderEntry[] = [];
    for (const row of schedule) {
      if (!matches(`${row.draftId} ${row.platform}`)) continue;
      tasks.push({
        id: `schedule:${row.id}`,
        title: row.draftId,
        detail: `本地提醒 · ${formatPlanTime(row.plannedAt)}`,
        onSelect: () => {
          setDrawer(null);
          setArea("tasks");
        },
      });
    }
    for (const row of delegates) {
      if (!matches(`${row.draftId} ${row.platform} ${row.candidateTitle ?? ""}`)) continue;
      tasks.push({
        id: `delegate:${row.id}`,
        title: row.draftId,
        detail: `后台委托 · ${row.platform}`,
        onSelect: () => {
          setDrawer(null);
          setArea("tasks");
        },
      });
    }
    if (tasks.length > 0) result.push({ name: "任务与排期", entries: tasks });

    const settings: FinderEntry[] = SETTINGS.filter((item) =>
      matches(`${item.label} ${item.detail} ${item.keywords}`),
    ).map((item) => ({
      id: `setting:${item.id}`,
      title: item.label,
      detail: item.detail,
      onSelect: () => setDrawer(item.drawer),
    }));
    if (settings.length > 0) result.push({ name: "设置", entries: settings });

    return result;
  }, [needle, bilingualList, legacy, hits, topics, schedule, delegates, setActiveWorkId, setDrawer, setArea]);

  const firstEntry = groups[0]?.entries[0];

  return (
    <Dialog title="全局搜索" wide onClose={() => setDrawer(null)}>
      <input
        autoFocus
        type="search"
        className="finder-input"
        value={query}
        placeholder="查找作品、资料、Wiki、任务或设置"
        aria-label="全局关键词"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && firstEntry) {
            event.preventDefault();
            firstEntry.onSelect();
          }
        }}
      />
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {!needle ? (
        <p className="muted-note">输入关键词搜索当前创作身份下的作品、资料与 Wiki、任务以及设置入口。</p>
      ) : null}
      {needle && groups.length === 0 ? <p className="muted-note">当前身份下无匹配结果。</p> : null}
      {groups.map((group) => (
        <div className="finder-group" key={group.name}>
          <h3>{group.name}</h3>
          {group.entries.slice(0, 12).map((entry) => (
            <button type="button" key={entry.id} className="finder-item" onClick={entry.onSelect}>
              <span>
                {entry.title}
                <small>{entry.detail}</small>
              </span>
            </button>
          ))}
        </div>
      ))}
      <div className="finder-foot">仅搜索当前创作身份 · 本机结果 · 设置入口仅跳转</div>
    </Dialog>
  );
}
