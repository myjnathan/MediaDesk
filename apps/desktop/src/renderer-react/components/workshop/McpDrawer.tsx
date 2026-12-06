import { useMcpStore } from "../../stores/mcp-store.ts";
import { mcpServerSummaryLabel } from "../../domain/mcp.ts";
import { mcpToolLabel } from "../../domain/studio.ts";
import { StatusLine } from "../StatusLine.tsx";

export function McpDrawer() {
  const drawerOpen = useMcpStore((state) => state.drawerOpen);
  const servers = useMcpStore((state) => state.servers);
  const presets = useMcpStore((state) => state.presets);
  const selectedPresetId = useMcpStore((state) => state.selectedPresetId);
  const presetValues = useMcpStore((state) => state.presetValues);
  const jsonInput = useMcpStore((state) => state.jsonInput);
  const tools = useMcpStore((state) => state.tools);
  const setDrawerOpen = useMcpStore((state) => state.setDrawerOpen);
  const openDrawer = useMcpStore((state) => state.openDrawer);
  const selectPreset = useMcpStore((state) => state.selectPreset);
  const setPresetValue = useMcpStore((state) => state.setPresetValue);
  const setJsonInput = useMcpStore((state) => state.setJsonInput);
  const savePreset = useMcpStore((state) => state.savePreset);
  const importJson = useMcpStore((state) => state.importJson);
  const removeServer = useMcpStore((state) => state.removeServer);
  const listTools = useMcpStore((state) => state.listTools);
  const testConnection = useMcpStore((state) => state.testConnection);

  const selectedPreset = presets.find((preset) => preset.id === selectedPresetId) ?? null;

  return (
    <details
      id="mcp-drawer"
      className="studio-section mcp-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="MCP 配置中心"
      open={drawerOpen}
      onToggle={(event) => setDrawerOpen(event.currentTarget.open)}
    >
      <summary>MCP 配置中心</summary>
      <div className="button-row">
        <button
          id="btn-open-mcp-workshop"
          type="button"
          className="btn"
          onClick={() => void openDrawer()}
        >
          工坊 MCP
        </button>
      </div>
      <label htmlFor="mcp-json-input">MCP 配置（URL / 命令 / JSONC / claude mcp add）</label>
      <textarea
        id="mcp-json-input"
        className="text-area code-area"
        maxLength={20000}
        placeholder='{ "mcpServers": { } }'
        value={jsonInput}
        onChange={(event) => setJsonInput(event.target.value)}
      />
      <div className="button-row">
        <button
          id="btn-mcp-import-json"
          type="button"
          className="btn primary"
          onClick={() => void importJson()}
        >
          导入配置
        </button>
        <StatusLine id="mcp-drawer-status" />
      </div>

      <ul id="mcp-preset-list" className="draft-list">
        {presets.map((preset) => (
          <li key={preset.id} className={preset.id === selectedPresetId ? "draft-item selected" : "draft-item"}>
            <button type="button" className="draft-select" onClick={() => selectPreset(preset.id)}>
              {preset.label || preset.id}
            </button>
          </li>
        ))}
      </ul>

      <form
        id="mcp-preset-form"
        className="stack-form"
        data-preset-id={selectedPreset?.id ?? ""}
        onSubmit={(event) => {
          event.preventDefault();
          void savePreset();
        }}
      >
        {selectedPreset === null ? null : (
          <>
            {selectedPreset.fields.map((field) => (
              <div key={field.key} className="stack-field">
                <label htmlFor={`mcp-preset-field-${field.key}`}>{field.label || field.key}</label>
                <input
                  id={`mcp-preset-field-${field.key}`}
                  className="text-input"
                  type={field.kind === "secret" ? "password" : "text"}
                  autoComplete="off"
                  data-preset-field={field.key}
                  placeholder={field.placeholder}
                  required={field.required}
                  value={presetValues[field.key] ?? ""}
                  onChange={(event) => setPresetValue(field.key, event.target.value)}
                />
              </div>
            ))}
            <button type="submit" className="btn primary">
              {`保存 ${selectedPreset.label || selectedPreset.id}`}
            </button>
          </>
        )}
      </form>

      <ul id="mcp-server-list" className="draft-list">
        {servers.map((server) => (
          <li key={server.id} className="draft-row" data-server-id={server.id}>
            <span className="draft-title">{mcpServerSummaryLabel(server)}</span>
            <button type="button" className="btn small" onClick={() => void listTools(server.id)}>
              工具
            </button>
            <button type="button" className="btn small" onClick={() => void testConnection(server.id)}>
              测试连接
            </button>
            <button type="button" className="btn small" onClick={() => void removeServer(server.id)}>
              移除
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">本应用遵循 Pull-Only 原则，已禁用外部写入能力</p>
      <ul id="mcp-tool-list" className="guardrail-report">
        {tools.map((tool) => (
          <li
            key={tool.name}
            className="guardrail-row"
            data-tool-name={tool.name}
            data-tool-enabled={tool.enabled === false ? "false" : "true"}
          >
            <span className={tool.enabled === false ? "draft-title muted" : "draft-title"}>
              {mcpToolLabel(tool)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
