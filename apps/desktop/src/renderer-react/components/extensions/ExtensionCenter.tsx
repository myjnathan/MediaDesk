import { Connections } from "./Connections.tsx";
// DeepSeek-style minimalist Extension Center modal: manages Skills, reuses the
// existing MCP drawer, configures Web Search (wiki/deepseek/brave + independent
// keys), and manages Creator Memory via `creator:tools`.

import { useCallback, useEffect, useState } from "react";
import { Brain, Globe, Plug, RefreshCw, Sparkles, X } from "lucide-react";
import type { CreatorState } from "../../../shared/creator-tools.ts";
import { useMcpStore } from "../../stores/mcp-store.ts";
import { useCreatorAccountStore } from "../../stores/creator-account-store.ts";
import { McpDrawer } from "../workshop/McpDrawer.tsx";
import { invokeCreatorTools, type CreatorToolsOp } from "./creator-tools-api.ts";
import { ExtensionSkillsTab } from "./ExtensionSkillsTab.tsx";
import { ExtensionSearchTab } from "./ExtensionSearchTab.tsx";
import { ExtensionMemoryTab } from "./ExtensionMemoryTab.tsx";
import "../../styles/extension-center.css";

type ExtensionTabId = "apps" | "skills" | "mcp" | "search" | "memory";

interface ExtensionCenterProps {
  open: boolean;
  onClose(): void;
}

const DEFAULT_STATE: CreatorState = {
  skills: [],
  memoryEnabled: true,
  memories: [],
  searchMode: "auto",
  searchProvider: "wiki",
  hasKey: false,
};

const TABS: ReadonlyArray<{ id: ExtensionTabId; label: string; icon: typeof Sparkles }> = [
  { id: "apps", label: "连接应用", icon: Plug },
  { id: "skills", label: "技能", icon: Sparkles },
  { id: "mcp", label: "MCP", icon: Plug },
  { id: "search", label: "联网搜索", icon: Globe },
  { id: "memory", label: "记忆", icon: Brain },
];

export function ExtensionCenter({ open, onClose }: ExtensionCenterProps) {
  const [activeTab, setActiveTab] = useState<ExtensionTabId>("apps");
  const [state, setState] = useState<CreatorState>(DEFAULT_STATE);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const accountId = useCreatorAccountStore((state) => state.account?.currentId ?? null);
  const accountName = useCreatorAccountStore((state) => state.account?.currentName ?? "默认账号");

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await invokeCreatorTools({ op: "read" });
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载扩展设置失败。");
    } finally {
      setLoading(false);
    }
  }, []);

  const runOp = useCallback(async (payload: CreatorToolsOp, okText?: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await invokeCreatorTools(payload);
      setState(next);
      if (okText) setNotice(okText);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请稍后重试。");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setActiveTab("apps");
    void useCreatorAccountStore.getState().load();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void loadState();
  }, [open, accountId, loadState]);

  useEffect(() => {
    if (!open || activeTab !== "mcp") return;
    void useMcpStore.getState().openDrawer();
  }, [open, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ext-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        id="extension-center"
        className="ext-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="扩展中心"
      >
        <header className="ext-header">
          <div className="ext-header-title">
            <h2>扩展中心</h2>
            <div id="extension-tabs" className="segmented-control" role="tablist" aria-label="扩展分类">
              {TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    id={`btn-ext-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`segmented-item ext-tab-btn${active ? " is-active" : ""}`}
                    onClick={() => {
                      setActiveTab(id);
                      setNotice(null);
                    }}
                  >
                    <Icon aria-hidden="true" size={13} strokeWidth={1.85} />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            id="btn-extension-close"
            type="button"
            className="shell-icon-button"
            aria-label="关闭扩展中心"
            title="关闭 (Esc)"
            onClick={onClose}
          >
            <X aria-hidden="true" size={16} strokeWidth={1.8} />
          </button>
        </header>

        {error ? (
          <div id="ext-error-banner" className="ext-banner ext-banner--error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn small ghost" onClick={() => void loadState()}>
              <RefreshCw aria-hidden="true" size={12} strokeWidth={1.8} />
              重试
            </button>
          </div>
        ) : notice ? (
          <div id="ext-notice-banner" className="ext-banner ext-banner--ok" role="status">
            {notice}
          </div>
        ) : null}

        <div className="ext-content">
          {loading && activeTab !== "mcp" ? (
            <p className="ext-empty" role="status">
              正在读取扩展配置…
            </p>
          ) : activeTab === "apps" ? (
            <Connections state={state} go={setActiveTab} close={onClose}/>
          ) : activeTab === "skills" ? (
            <ExtensionSkillsTab
              skills={state.skills}
              busy={busy}
              onToggle={async (id, enabled) => {
                await runOp({ op: "toggle", id, enabled });
              }}
              onImport={(markdown) => runOp({ op: "import", markdown }, "已导入自定义技能。")}
              onRemove={async (id) => {
                await runOp({ op: "remove", id }, "已移除技能。");
              }}
            />
          ) : activeTab === "mcp" ? (
            <div id="ext-panel-mcp" className="ext-mcp-wrap">
              <McpDrawer />
            </div>
          ) : activeTab === "search" ? (
            <ExtensionSearchTab
              searchMode={state.searchMode}
              searchProvider={state.searchProvider}
              hasKey={state.hasKey}
              busy={busy}
              onUpdateSettings={(patch) =>
                runOp(
                  { op: "settings", ...patch },
                  patch.key !== undefined ? (patch.key ? "搜索密钥已保存。" : "搜索密钥已清除。") : undefined,
                )
              }
            />
          ) : (
            <ExtensionMemoryTab
              accountName={accountName}
              memoryEnabled={state.memoryEnabled}
              memories={state.memories}
              busy={busy}
              onToggleMemory={async (memoryEnabled) => {
                await runOp({ op: "settings", memoryEnabled });
              }}
              onRemember={(text, kind, id) =>
                runOp({ op: "remember", text, kind, ...(id ? { id } : {}) }, id ? "已更新记忆。" : "已添加记忆。")
              }
              onForget={async (id) => {
                await runOp({ op: "forget", id }, "已删除记忆。");
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
