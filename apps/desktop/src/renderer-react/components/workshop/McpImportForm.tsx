import { useEffect, useState } from "react";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useMcpStore } from "../../stores/mcp-store.ts";
import { StatusLine } from "../StatusLine.tsx";
import type { McpServerSummary } from "../../../shared/ipc-contract.ts";

const EMPTY_SERVERS: McpServerSummary[] = [];

export function McpImportForm() {
  const servers = useWorkspaceStore((state) => state.snapshot?.mcpServers) ?? EMPTY_SERVERS;
  const importDraft = useMcpStore((state) => state.importDraft);
  const [serverId, setServerId] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (servers.length === 0) {
      if (serverId !== "") setServerId("");
      return;
    }
    if (!servers.some((server) => server.id === serverId)) {
      setServerId(servers[0]!.id);
    }
  }, [servers, serverId]);

  return (
    <>
      <form
        id="mcp-import-form"
        className="mcp-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          void importDraft(serverId, documentId, title).then((imported) => {
            if (imported) {
              setDocumentId("");
              setTitle("");
            }
          });
        }}
      >
        <div className="mcp-field">
          <label htmlFor="mcp-server-select">MCP 服务器</label>
          <select
            id="mcp-server-select"
            className="select"
            value={serverId}
            onChange={(event) => setServerId(event.target.value)}
          >
            {servers.length === 0 ? <option value="">暂无服务器</option> : null}
            {servers.map((server) => (
              <option key={server.id} value={server.id}>
                {server.name}
              </option>
            ))}
          </select>
        </div>
        <div className="mcp-field">
          <label htmlFor="mcp-document-id">文档 ID</label>
          <input
            id="mcp-document-id"
            className="text-input"
            type="text"
            autoComplete="off"
            placeholder="例如 Notion page id"
            value={documentId}
            onChange={(event) => setDocumentId(event.target.value)}
          />
        </div>
        <div className="mcp-field">
          <label htmlFor="mcp-title">标题（可选）</label>
          <input
            id="mcp-title"
            className="text-input"
            type="text"
            autoComplete="off"
            placeholder="草稿标题"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <button id="btn-mcp-import" type="submit" className="btn primary">
          导入为草稿
        </button>
      </form>
      <StatusLine id="mcp-status" />
    </>
  );
}
