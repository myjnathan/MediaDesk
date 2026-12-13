import { useState } from "react";
import { Check, Plus, Trash2, Zap } from "lucide-react";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";

export function EndpointSpeedTestPanel() {
  const baseUrl = useLlmProvidersStore((state) => state.draft.baseUrl);
  const endpoints = useLlmProvidersStore((state) => state.draft.endpoints);
  const speedtestByUrl = useLlmProvidersStore((state) => state.speedtestByUrl);
  const fastestUrl = useLlmProvidersStore((state) => state.fastestUrl);
  const speedtesting = useLlmProvidersStore((state) => state.speedtesting);
  const addEndpoint = useLlmProvidersStore((state) => state.addEndpoint);
  const removeEndpoint = useLlmProvidersStore((state) => state.removeEndpoint);
  const selectEndpoint = useLlmProvidersStore((state) => state.selectEndpoint);
  const runEndpointSpeedtest = useLlmProvidersStore((state) => state.runEndpointSpeedtest);
  const [newUrl, setNewUrl] = useState("");

  const allUrls = Array.from(new Set([baseUrl.trim(), ...endpoints].filter(Boolean)));

  const handleAdd = () => {
    if (!newUrl.trim()) return;
    addEndpoint(newUrl);
    setNewUrl("");
  };

  return (
    <details id="llm-speedtest-panel" className="llm-sub-disclosure">
      <summary>
        <span>{`多端点管理与并发测速（${allUrls.length} 个节点）`}</span>
      </summary>

      <div className="llm-speedtest-body">
        <div className="llm-speedtest-bar">
          <input
            id="llm-endpoint-add-input"
            className="text-input"
            type="text"
            placeholder="添加备用中转或镜像节点 URL，例如 https://api.example.com/v1"
            value={newUrl}
            onChange={(event) => setNewUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                handleAdd();
              }
            }}
          />
          <button
            id="btn-llm-endpoint-add"
            type="button"
            className="btn small"
            onClick={handleAdd}
          >
            <Plus aria-hidden="true" size={12} strokeWidth={2} />
            添加节点
          </button>
          <button
            id="btn-llm-speedtest-run"
            type="button"
            className="btn small primary"
            disabled={speedtesting || allUrls.length === 0}
            onClick={() => void runEndpointSpeedtest()}
          >
            <Zap aria-hidden="true" size={12} strokeWidth={2} />
            {speedtesting ? "测速中…" : "全部测速"}
          </button>
          {fastestUrl && fastestUrl !== baseUrl.trim() ? (
            <button
              id="btn-llm-pick-fastest"
              type="button"
              className="btn small"
              onClick={() => selectEndpoint(fastestUrl)}
            >
              选用最快节点
            </button>
          ) : null}
        </div>

        {allUrls.length > 0 ? (
          <ul id="llm-endpoint-list" className="llm-endpoint-list">
            {allUrls.map((url) => {
              const active = url === baseUrl.trim();
              const result = speedtestByUrl[url];
              const tone =
                !result
                  ? ""
                  : result.tier === "fast"
                    ? "ok"
                    : result.tier === "medium"
                      ? "warn"
                      : "error";
              return (
                <li
                  key={url}
                  className={`llm-endpoint-row${active ? " is-selected" : ""}`}
                  data-endpoint-url={url}
                >
                  <button
                    type="button"
                    className="llm-endpoint-pick"
                    onClick={() => selectEndpoint(url)}
                  >
                    <span className="llm-endpoint-check">
                      {active ? <Check aria-hidden="true" size={12} strokeWidth={2.2} /> : null}
                    </span>
                    <span className="llm-endpoint-url">{url}</span>
                  </button>
                  <div className="llm-endpoint-meta">
                    {result ? (
                      <span className="llm-latency-chip" data-tone={tone}>
                        {result.latencyMs !== null ? `${result.latencyMs}ms` : (result.error ?? "失败")}
                      </span>
                    ) : null}
                    {allUrls.length > 1 ? (
                      <button
                        type="button"
                        className="btn small ghost"
                        aria-label={`移除节点 ${url}`}
                        onClick={() => removeEndpoint(url)}
                      >
                        <Trash2 aria-hidden="true" size={12} strokeWidth={1.8} />
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </details>
  );
}
