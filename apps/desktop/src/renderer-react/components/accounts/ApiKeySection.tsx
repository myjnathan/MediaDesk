import { useAccountsStore } from "../../stores/accounts-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function ApiKeySection() {
  const apiKeys = useAccountsStore((state) => state.apiKeys);
  const createApiKey = useAccountsStore((state) => state.createApiKey);
  const revokeApiKey = useAccountsStore((state) => state.revokeApiKey);

  return (
    <details className="settings-disclosure">
      <summary>本地 Open API Key</summary>
      <div className="section-head">
        <button id="api-key-create" type="button" className="btn primary" onClick={() => void createApiKey()}>
          创建 Key
        </button>
      </div>
      <StatusLine id="api-key-once" className="one-time" />
      <ul id="api-key-list" className="key-list">
        {apiKeys.length === 0 ? (
          <li className="key-empty">暂无本地 Key。</li>
        ) : (
          apiKeys.map((key) => (
            <li key={key.id} className="key-item">
              <span className="key-masked">{key.masked}</span>
              <span className={`key-state ${key.revoked ? "revoked" : "active"}`}>
                {key.revoked ? "已撤销" : "有效"}
              </span>
              <button
                type="button"
                className="btn small"
                disabled={key.revoked}
                onClick={() => void revokeApiKey(key.id)}
              >
                撤销
              </button>
            </li>
          ))
        )}
      </ul>
    </details>
  );
}
