import { useEffect, useState } from "react";
import { Plug, RefreshCw, ShieldCheck } from "lucide-react";
import type { CreatorState } from "../../shared/creator-tools.ts";
import { invokeCreatorTools } from "../components/extensions/creator-tools-api.ts";
import { call, errorText } from "../ipc.ts";
import { useMcpStore } from "../stores/mcp-store.ts";
import { useStudioStore } from "./studio-store.ts";

interface ConnectionResult {
  status: string;
  toolCount: number;
}

export function StudioToolsPanel({ onOpenExtensions }: { onOpenExtensions?: () => void }) {
  const [state, setState] = useState<CreatorState | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mcpStatus, setMcpStatus] = useState("");
  const computerUse = useStudioStore((store) => store.computerUseEnabled);
  const setComputerUse = useStudioStore((store) => store.setComputerUseEnabled);
  const servers = useMcpStore((store) => store.servers);
  const refreshServers = useMcpStore((store) => store.refreshServers);

  async function load() {
    try {
      setState(await invokeCreatorTools({ op: "read" }));
      setError("");
    } catch (err) {
      setError(errorText(err));
    }
  }

  useEffect(() => {
    void load();
    void refreshServers();
  }, [refreshServers]);

  async function toggleSkill(id: string, enabled: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setState(await invokeCreatorTools({ op: "toggle", id, enabled }));
      setNotice(enabled ? "已启用该技能，后续任务生效。" : "已停用该技能，后续调用立即停止。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function trialMcp(id: string) {
    setMcpStatus("正在试调 MCP 连接…");
    try {
      const result = await call<ConnectionResult>("mcp:test-connection", { id });
      setMcpStatus(result.status === "connected" ? `试调成功 · ${result.toolCount} 个工具` : "试调未通过，请检查配置与凭据。");
    } catch (err) {
      setMcpStatus(errorText(err));
    }
  }

  async function trialComputerUse() {
    if (!computerUse) {
      setMcpStatus("Computer Use 已停用。");
      return;
    }
    try {
      const token = await call<number | null>("studio:works", { op: "focus-token" });
      setMcpStatus(token === null ? "当前窗口失焦或不可用，受控操作已暂停。" : "受控操作就绪：窗口聚焦中，失焦会立即停止。");
    } catch (err) {
      setMcpStatus(errorText(err));
    }
  }

  return (
    <section className="md-tools-panel" id="studio-tools-panel">
      <div className="md-tools-head">
        <div>
          <h2>工具与扩展</h2>
          <p>权限按当前身份隔离；停用后立即停止后续调用，不影响已保存作品。配置失败会回滚到原状态。</p>
        </div>
        {onOpenExtensions && (
          <button type="button" onClick={onOpenExtensions}>
            <Plug aria-hidden="true" size={14} strokeWidth={1.8} />
            打开扩展中心
          </button>
        )}
      </div>
      {error && <p className="md-tools-error" role="alert">{error}</p>}
      {notice && <p className="md-tools-notice" role="status">{notice}</p>}

      <div className="md-tools-group">
        <h3>Skills</h3>
        {state ? (
          <ul className="md-tools-list">
            {state.skills.map((skill) => (
              <li key={skill.id}>
                <div>
                  <strong>{skill.name}</strong>
                  <small>{skill.description}</small>
                </div>
                <label className="md-tools-toggle">
                  <input
                    type="checkbox"
                    checked={skill.enabled}
                    disabled={busy}
                    aria-label={"启用技能 " + skill.name}
                    onChange={(event) => void toggleSkill(skill.id, event.target.checked)}
                  />
                  <span>{skill.enabled ? "已启用" : "已停用"}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="md-tools-muted">正在读取技能…</p>
        )}
      </div>

      <div className="md-tools-group">
        <h3>MCP</h3>
        <div className="md-tools-actions">
          <button type="button" onClick={() => void refreshServers()}>
            <RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />
            刷新服务
          </button>
        </div>
        {servers.length === 0 ? (
          <p className="md-tools-muted">暂未配置 MCP 服务。可在扩展中心添加并管理凭据。</p>
        ) : (
          <ul className="md-tools-list">
            {servers.map((server) => (
              <li key={server.id}>
                <div>
                  <strong>{server.name}</strong>
                  <small>{server.configured ? "配置已保存" : "缺少配置"}</small>
                </div>
                <button type="button" onClick={() => void trialMcp(server.id)}>试调</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="md-tools-group">
        <h3>Computer Use 受控操作</h3>
        <label className="md-tools-toggle">
          <input
            type="checkbox"
            checked={computerUse}
            aria-label="启用 Computer Use 受控操作"
            onChange={(event) => setComputerUse(event.target.checked)}
          />
          <span>{computerUse ? "已启用" : "已停用"}</span>
        </label>
        <p className="md-tools-muted">失焦、隐藏或最小化会立即停止并交还控制；验证码交回本人。</p>
        <div className="md-tools-actions">
          <button type="button" disabled={!computerUse} onClick={() => void trialComputerUse()}>
            <ShieldCheck aria-hidden="true" size={13} strokeWidth={1.8} />
            试调受控操作
          </button>
        </div>
      </div>
      {mcpStatus && <p className="md-tools-status" role="status">{mcpStatus}</p>}
    </section>
  );
}
