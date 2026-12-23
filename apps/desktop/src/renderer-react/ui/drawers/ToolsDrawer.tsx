import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronUp, Plus, RefreshCw } from "lucide-react";
import type {
  McpConnectionTestResult,
  McpServerConfig,
  McpServerSummary,
} from "../../../shared/ipc-contract.ts";
import type { CreatorState } from "../../../shared/creator-tools.ts";
import { call, errorText } from "../../ipc.ts";
import { CONNECTION_STATUS_TEXT } from "../../domain/labels.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";
import { SearchSettingsSection } from "./SearchSettingsSection.tsx";

type Transport = McpServerConfig["transport"];

const TRANSPORTS: Array<{ id: Transport; label: string }> = [
  { id: "stdio", label: "stdio（本地命令）" },
  { id: "streamableHttp", label: "Streamable HTTP" },
  { id: "http", label: "HTTP" },
];

export function ToolsDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const drawerStack = useAppStore((state) => state.drawerStack);
  const showToast = useAppStore((state) => state.showToast);
  const [skills, setSkills] = useState<CreatorState["skills"]>([]);
  const [searchState, setSearchState] = useState<Pick<CreatorState, "searchMode" | "searchProvider" | "hasKey"> | null>(null);
  const [servers, setServers] = useState<McpServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tests, setTests] = useState<Record<string, McpConnectionTestResult>>({});
  const [focus, setFocus] = useState<{ checked: boolean; token: number | null }>({
    checked: false,
    token: null,
  });
  const [formOpen, setFormOpen] = useState(false);
  const formRef = useRef<HTMLDivElement | null>(null);
  const [serverId, setServerId] = useState("");
  const [serverName, setServerName] = useState("");
  const [transport, setTransport] = useState<Transport>("stdio");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [tokenEnv, setTokenEnv] = useState("");

  useEffect(() => {
    if (formOpen) formRef.current?.scrollIntoView({ block: "start" });
  }, [formOpen]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void (async () => {
      try {
        const [toolsResult, mcpResult] = await Promise.allSettled([
          call<CreatorState>("creator:tools", { op: "read" }),
          call<{ servers: McpServerSummary[] }>("mcp:list-servers"),
        ]);
        if (!live) return;
        if (toolsResult.status === "fulfilled") {
          setSkills(toolsResult.value.skills);
          setSearchState({
            searchMode: toolsResult.value.searchMode,
            searchProvider: toolsResult.value.searchProvider,
            hasKey: toolsResult.value.hasKey,
          });
        } else setError(errorText(toolsResult.reason));
        if (mcpResult.status === "fulfilled") {
          setServers(Array.isArray(mcpResult.value.servers) ? mcpResult.value.servers : []);
        } else if (toolsResult.status === "fulfilled") {
          setError(errorText(mcpResult.reason));
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  async function refreshServers() {
    const result = await call<{ servers: McpServerSummary[] }>("mcp:list-servers");
    setServers(Array.isArray(result.servers) ? result.servers : []);
  }

  async function toggleSkill(skill: CreatorState["skills"][number]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await call<CreatorState>("creator:tools", {
        op: "toggle",
        id: skill.id,
        enabled: !skill.enabled,
      });
      setSkills(next.skills);
      showToast(next.skills.find((item) => item.id === skill.id)?.enabled ? `已启用 ${skill.name}` : `已停用 ${skill.name}`);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function testServer(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await call<McpConnectionTestResult>("mcp:test-connection", { id });
      setTests((previous) => ({ ...previous, [id]: result }));
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function removeServer(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await call<{ id: string; removed: boolean }>("mcp:remove-server", { id });
      setServers((previous) => previous.filter((item) => item.id !== id));
      showToast("已移除 MCP 服务器。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function saveServer() {
    if (busy) return;
    const id = serverId.trim();
    if (!id) {
      setError("请填写服务器标识。");
      return;
    }
    setBusy(true);
    setError("");
    const args = argsText.trim() ? argsText.trim().split(/\s+/) : [];
    const server: McpServerConfig = {
      id,
      name: serverName.trim() || id,
      transport,
      ...(transport === "stdio"
        ? { command: command.trim(), ...(args.length ? { args } : {}) }
        : { url: url.trim() }),
      ...(tokenEnv.trim() ? { tokenEnv: tokenEnv.trim() } : {}),
    };
    try {
      await call<{ server: McpServerSummary }>("mcp:save-server", { server });
      await refreshServers();
      setFormOpen(false);
      setServerId("");
      setServerName("");
      setCommand("");
      setArgsText("");
      setUrl("");
      setTokenEnv("");
      showToast("已保存 MCP 服务器配置。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function checkFocus() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const token = await call<number | null>("studio:works", { op: "focus-token" });
      setFocus({ checked: true, token });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="工具中心（Skills / MCP）" side onClose={() => setDrawer(null)} onEscape={popDrawer}>
      <button type="button" className="soft drawer-back" onClick={popDrawer}>
        <ArrowLeft size={14} aria-hidden="true" />
        {drawerStack[drawerStack.length - 2] === "settings" ? "返回设置" : "返回工作台"}
      </button>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {loading ? <p className="muted-note">正在读取技能与 MCP 配置…</p> : null}

      {searchState ? (
        <SearchSettingsSection
          state={searchState}
          busy={busy}
          onBusyChange={setBusy}
          onUpdated={(next) => {
            setSkills(next.skills);
            setSearchState({
              searchMode: next.searchMode,
              searchProvider: next.searchProvider,
              hasKey: next.hasKey,
            });
          }}
          onError={setError}
        />
      ) : null}

      <h3>Skills 技能</h3>
      <p className="muted-note small">启用项按任务匹配注入写作指导，不执行导入脚本，也不授予发布权。</p>
      {skills.map((skill) => (
        <div className="list-row" key={skill.id}>
          <span className="grow">
            <b>{skill.name}</b>
            {!skill.builtin ? <span className="badge" style={{ marginLeft: 6 }}>本地导入</span> : null}
            <small>{skill.description}</small>
          </span>
          <label className="task-check">
            <input
              type="checkbox"
              checked={skill.enabled}
              disabled={busy}
              onChange={() => void toggleSkill(skill)}
            />
            启用
          </label>
        </div>
      ))}

      <h3>MCP 服务器</h3>
      <p className="muted-note small">内容源保持只读；添加服务器不等于授权任意工具调用。</p>
      <div ref={formRef}>
      <div className="inline-form">
        <button
          type="button"
          className="soft"
          aria-label={formOpen ? "收起 MCP 配置" : "添加 MCP"}
          disabled={busy}
          onClick={() => setFormOpen((open) => !open)}
        >
          {formOpen ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <Plus size={14} aria-hidden="true" />
          )}
          {formOpen ? "收起 MCP 配置" : "添加 MCP"}
        </button>
        <button type="button" className="soft" disabled={busy} onClick={() => void refreshServers()}>
          <RefreshCw size={13} aria-hidden="true" />
          刷新列表
        </button>
      </div>
      {servers.length === 0 ? (
        <p className="muted-note">尚未配置外部 MCP 服务器。</p>
      ) : (
        servers.map((server) => {
          const test = tests[server.id];
          return (
            <div className="detail-block" key={server.id}>
              <div className="detail-block-head">
                <strong>{server.name}</strong>
                <span className="badge">{server.transport}</span>
                <span className={server.configured ? "badge ok" : "badge"}>
                  {server.configured ? "已配置" : "待配置凭据"}
                </span>
              </div>
              <small>
                标识：{server.id}
                {server.credentialPreview ? ` · 凭据 ${server.credentialPreview}` : ""}
                {test
                  ? ` · 测试：${CONNECTION_STATUS_TEXT[test.status] ?? test.status} · ${test.toolCount} 个工具 · ${test.elapsedMs}ms`
                  : ""}
              </small>
              <div className="detail-block-actions">
                <button type="button" className="soft" disabled={busy} onClick={() => void testServer(server.id)}>
                  测试连接
                </button>
                <button type="button" className="soft" disabled={busy} onClick={() => void removeServer(server.id)}>
                  移除
                </button>
              </div>
            </div>
          );
        })
      )}
      {formOpen ? (
        <div>
          <label className="field">
            服务器标识
            <input value={serverId} maxLength={64} placeholder="例如 filesystem" onChange={(event) => setServerId(event.target.value)} />
          </label>
          <label className="field">
            显示名称
            <input value={serverName} maxLength={80} placeholder="例如 本机资料" onChange={(event) => setServerName(event.target.value)} />
          </label>
          <label className="field">
            传输方式
            <select value={transport} onChange={(event) => setTransport(event.target.value as Transport)}>
              {TRANSPORTS.map((item) => (
                <option value={item.id} key={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          {transport === "stdio" ? (
            <>
              <label className="field">
                启动命令
                <input value={command} maxLength={300} placeholder="例如 npx" onChange={(event) => setCommand(event.target.value)} />
              </label>
              <label className="field">
                命令参数（空格分隔）
                <input value={argsText} maxLength={500} placeholder="-y @modelcontextprotocol/server-filesystem" onChange={(event) => setArgsText(event.target.value)} />
              </label>
            </>
          ) : (
            <label className="field">
              服务器地址
              <input value={url} maxLength={500} placeholder="https://example.com/mcp" onChange={(event) => setUrl(event.target.value)} />
            </label>
          )}
          <label className="field">
            凭据环境变量（可选）
            <input value={tokenEnv} maxLength={80} placeholder="例如 GITHUB_TOKEN" onChange={(event) => setTokenEnv(event.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className="soft" disabled={busy} onClick={() => setFormOpen(false)}>
              取消
            </button>
            <span className="fill" />
            <button type="button" className="primary" disabled={busy || !serverId.trim()} onClick={() => void saveServer()}>
              保存 MCP 配置
            </button>
          </div>
        </div>
      ) : null}
      </div>

      <h3>Computer Use 焦点检查</h3>
      <p className="muted-note small">
        受控操作要求目标窗口可见、聚焦且未最小化；失焦、人工介入或撤权时立即停止并交还控制。
      </p>
      <div className="inline-form">
        <button type="button" className="soft" disabled={busy} onClick={() => void checkFocus()}>
          检查当前焦点
        </button>
        {focus.checked ? (
          <span role="status" className={focus.token === null ? "md-error" : "muted-note small"}>
            {focus.token === null
              ? "当前窗口未满足受控操作前提（需可见、聚焦且未最小化）。"
              : `焦点检查通过 · 当前焦点编号 ${focus.token}`}
          </span>
        ) : null}
      </div>
    </Dialog>
  );
}
