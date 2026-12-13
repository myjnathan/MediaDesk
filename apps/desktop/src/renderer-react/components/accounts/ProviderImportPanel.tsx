import { Download, X } from "lucide-react";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";

export function ProviderImportPanel() {
  const open = useLlmProvidersStore((state) => state.importOpen);
  const text = useLlmProvidersStore((state) => state.importText);
  const setImportOpen = useLlmProvidersStore((state) => state.setImportOpen);
  const setImportText = useLlmProvidersStore((state) => state.setImportText);
  const importCcSwitchText = useLlmProvidersStore((state) => state.importCcSwitchText);

  if (!open) return null;

  return (
    <div id="llm-import-panel" className="llm-import-panel">
      <div className="llm-import-head">
        <div>
          <strong>从 CC Switch / NewAPI 一键导入</strong>
          <p className="section-hint">
            支持粘贴 `ccswitch://v1/import?...` 深度链接，或任意 CC Switch / JSON 供应商配置。
          </p>
        </div>
        <button
          type="button"
          className="btn small ghost"
          aria-label="关闭导入面板"
          onClick={() => setImportOpen(false)}
        >
          <X aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
      </div>
      <textarea
        id="llm-import-input"
        className="text-area"
        rows={3}
        placeholder='ccswitch://v1/import?resource=provider&app=claude&name=MyRelay&endpoint=https://...&apiKey=sk-...  或  {"name":"OpenRouter","baseUrl":"https://openrouter.ai/api/v1","apiKey":"sk-...","model":"anthropic/claude-sonnet-4"}'
        value={text}
        onChange={(event) => setImportText(event.target.value)}
      />
      <div className="button-row">
        <button
          id="btn-llm-import-parse"
          type="button"
          className="btn small primary"
          onClick={() => void importCcSwitchText()}
        >
          <Download aria-hidden="true" size={12} strokeWidth={2} />
          解析并填入表单
        </button>
        <button
          type="button"
          className="btn small ghost"
          onClick={() => setImportOpen(false)}
        >
          取消
        </button>
      </div>
    </div>
  );
}
