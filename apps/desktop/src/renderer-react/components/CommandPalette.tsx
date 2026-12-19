import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  CalendarDays,
  FileDown,
  FilePlus2,
  Home,
  Maximize2,
  Minimize2,
  Monitor,
  PenLine,
  PictureInPicture2,
  Search,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import {
  formatCliExecOutput,
  type CliExecRequest,
  type CliExecResponse,
} from "../../shared/ipc-cli-types.ts";
import { call, errorText } from "../ipc.ts";
import { useShellStore } from "../app-state.ts";
import { useLayoutStore } from "../stores/layout-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useIdeasStore } from "../stores/ideas-store.ts";
import { useGoalsStore } from "../stores/goals-store.ts";
import { useScheduleStore } from "../stores/schedule-store.ts";
import { useLlmProvidersStore } from "../stores/llm-providers-store.ts";
import { useCommandPaletteStore } from "../stores/command-palette-store.ts";
import { draftTitle, draftsOf } from "../domain/snapshot.ts";

type PaletteKind = "nav" | "action" | "draft" | "cli";

interface PaletteItem {
  id: string;
  kind: PaletteKind;
  label: string;
  hint: string;
  icon: ReactNode;
  command?: string;
  run?: () => void;
}

const CLI_DOMAINS = new Set([
  "mediadesk", "status", "draft", "drafts", "idea", "ideas", "style", "schedule",
  "goals", "goal", "llm", "mcp", "remote", "help", "profile", "doctor", "media",
]);

const CLI_PRESETS: ReadonlyArray<{ command: string; label: string }> = [
  { command: "status", label: "工作台总览" },
  { command: "draft list", label: "草稿列表" },
  { command: "idea add --title \"测试\"", label: "记录一条灵感" },
  { command: "goals set-target --words 1500", label: "设置每日字数目标" },
  { command: "goals summary", label: "今日写作进度" },
  { command: "mediadesk help", label: "查看 CLI 帮助" },
  { command: "doctor", label: "一键环境诊断" },
  { command: "profile get", label: "查看创作者档案" },
  { command: "media stats", label: "查看临时预览缓存" },
];

async function refreshAfterMutation(): Promise<void> {
  await Promise.allSettled([
    useWorkspaceStore.getState().refreshSnapshot(),
    useIdeasStore.getState().load(),
    useGoalsStore.getState().loadSummary(),
    useScheduleStore.getState().loadSchedule(),
    useLlmProvidersStore.getState().loadProviders(),
  ]);
}

function matchesQuery(query: string, ...texts: string[]): boolean {
  if (query.length === 0) return true;
  return texts.some((text) => text.toLowerCase().includes(query));
}

export function CommandPalette() {
  const open = useCommandPaletteStore((state) => state.open);
  const close = useCommandPaletteStore((state) => state.setOpen);
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      useCommandPaletteStore.getState().toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    setOutput("");
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  const items = useMemo<PaletteItem[]>(() => {
    const nav: PaletteItem[] = [
      {
        id: "nav-today",
        kind: "nav",
        label: "今日",
        hint: "回到今日工作台",
        icon: <Home size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().setActiveTab("today"),
      },
      {
        id: "nav-workshop",
        kind: "nav",
        label: "创作工坊",
        hint: "打开草稿编辑器与 AI 改稿",
        icon: <PenLine size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().setActiveTab("workshop"),
      },
      {
        id: "nav-schedule",
        kind: "nav",
        label: "内容排期",
        hint: "查看排期日历与发布队列",
        icon: <CalendarDays size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().setActiveTab("schedule"),
      },
      {
        id: "nav-ai",
        kind: "nav",
        label: "AI 模型配置",
        hint: "管理多模型供应商与密钥",
        icon: <Zap size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().openAccountsSection("ai"),
      },
      {
        id: "nav-style",
        kind: "nav",
        label: "写作风格",
        hint: "编辑 STYLE.md 注入助手上下文",
        icon: <Sparkles size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().openAccountsSection("style"),
      },
      {
        id: "nav-remote",
        kind: "nav",
        label: "远程桌面",
        hint: "配置 TailRemote 远程创作",
        icon: <Monitor size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useShellStore.getState().openAccountsSection("remote"),
      },
    ];

    const actions: PaletteItem[] = [
      {
        id: "action-new-draft",
        kind: "action",
        label: "新建草稿",
        hint: "创建空白本地草稿",
        icon: <FilePlus2 size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => {
          useShellStore.getState().setActiveTab("workshop");
          void useWorkshopStore.getState().createDraft();
        },
      },
      {
        id: "action-wide-chat",
        kind: "action",
        label: "展开或收起宽对话区",
        hint: "切换左侧对话栏的宽窄",
        icon: <Maximize2 size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useLayoutStore.getState().toggleSidebarWide(),
      },
      {
        id: "action-toggle-pet",
        kind: "action",
        label: "折叠或展开宠物",
        hint: "将宠物区收为 36px 状态条",
        icon: <Minimize2 size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useLayoutStore.getState().togglePetCollapsed(),
      },
      {
        id: "action-float",
        kind: "action",
        label: "切换浮窗模式",
        hint: "在停靠与 macOS 浮窗间切换",
        icon: <PictureInPicture2 size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => useLayoutStore.getState().toggleSidebarFloat(),
      },
    ];

    const drafts: PaletteItem[] = draftsOf(snapshot)
      .slice(0, 6)
      .map((draft) => ({
        id: `draft-${draft.id}`,
        kind: "draft" as const,
        label: draftTitle(draft),
        hint: "在工坊中打开这篇草稿",
        icon: <FileDown size={15} strokeWidth={1.8} aria-hidden="true" />,
        run: () => {
          useShellStore.getState().setActiveTab("workshop");
          useWorkshopStore.getState().chooseDraft(draft);
        },
      }));

    const presets: PaletteItem[] = CLI_PRESETS.map((preset) => ({
      id: `cli-${preset.command}`,
      kind: "cli",
      label: preset.label,
      hint: `mediadesk ${preset.command}`,
      icon: <Terminal size={15} strokeWidth={1.8} aria-hidden="true" />,
      command: preset.command,
    }));

    const filteredDrafts = drafts.filter((item) => matchesQuery(normalizedQuery, item.label));
    const directCli =
      trimmedQuery.length > 0 && CLI_DOMAINS.has((trimmedQuery.split(/\s+/)[0] ?? "").toLowerCase());

    const direct: PaletteItem[] = directCli
      ? [
          {
            id: "cli-direct",
            kind: "cli",
            label: `运行 CLI：${trimmedQuery}`,
            hint: "在本机执行，严格遵守 Draft-First",
            icon: <Terminal size={15} strokeWidth={1.8} aria-hidden="true" />,
            command: trimmedQuery,
          },
        ]
      : [];

    return [
      ...direct,
      ...nav.filter((item) => matchesQuery(normalizedQuery, item.label, item.hint)),
      ...actions.filter((item) => matchesQuery(normalizedQuery, item.label, item.hint)),
      ...filteredDrafts,
      ...presets.filter((item) => matchesQuery(normalizedQuery, item.label, item.hint)),
    ];
  }, [snapshot, normalizedQuery, trimmedQuery]);

  const runCli = async (command: string): Promise<void> => {
    setBusy(true);
    setOutput("执行中…");
    try {
      const payload: CliExecRequest = { command };
      const result = await call<CliExecResponse>("cli:exec", payload);
      setOutput(formatCliExecOutput(result));
      if (result.mutated) await refreshAfterMutation();
    } catch (error) {
      setOutput(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const execute = async (item: PaletteItem | undefined): Promise<void> => {
    if (!item || busy) return;
    if (item.kind === "cli" && item.command) {
      await runCli(item.command);
      return;
    }
    item.run?.();
    close(false);
  };

  if (!open) return null;

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (items.length === 0 ? 0 : (index + 1) % items.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (items.length === 0 ? 0 : (index - 1 + items.length) % items.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      void execute(items[active]);
    }
  };

  return (
    <div
      className="command-palette-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close(false);
      }}
    >
      <div
        id="command-palette"
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
      >
        <div className="command-palette-search">
          <Search size={16} strokeWidth={1.8} aria-hidden="true" />
          <input
            id="command-palette-input"
            ref={inputRef}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="搜索页面、草稿，或直接输入 mediadesk 命令…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKeyDown}
          />
          <kbd className="command-palette-kbd">esc</kbd>
        </div>

        {output.length > 0 ? (
          <pre id="command-palette-output" aria-live="polite">
            {output}
          </pre>
        ) : null}

        {items.length === 0 ? (
          <p className="command-palette-empty">没有匹配项，试试 status 或「新建草稿」。</p>
        ) : (
          <ul className="command-palette-list" role="listbox" aria-label="命令与跳转">
            {items.map((item, index) => (
              <li key={item.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  className={`command-palette-item${index === active ? " is-active" : ""}`}
                  tabIndex={-1}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => void execute(item)}
                >
                  <span className="command-palette-item-icon">{item.icon}</span>
                  <span className="command-palette-item-text">
                    <span className="command-palette-item-label">{item.label}</span>
                    <span className="command-palette-item-hint">{item.hint}</span>
                  </span>
                  {item.kind === "cli" ? (
                    <span className="command-palette-item-tag">CLI</span>
                  ) : (
                    <ArrowRight
                      className="command-palette-item-arrow"
                      size={13}
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="command-palette-foot">
          {busy ? "正在执行命令…" : "↑↓ 选择 · ↵ 执行 · esc 关闭"}
        </p>
      </div>
    </div>
  );
}
