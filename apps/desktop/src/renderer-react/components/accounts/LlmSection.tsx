import { useEffect } from "react";
import { Download, Plus } from "lucide-react";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";
import { ProviderCardList } from "./ProviderCardList.tsx";
import { ProviderEditorForm } from "./ProviderEditorForm.tsx";
import { ProviderImportPanel } from "./ProviderImportPanel.tsx";

export function LlmSection() {
  const providers = useLlmProvidersStore((state) => state.providers);
  const activeId = useLlmProvidersStore((state) => state.activeId);
  const importOpen = useLlmProvidersStore((state) => state.importOpen);
  const loadProviders = useLlmProvidersStore((state) => state.loadProviders);
  const startNewProvider = useLlmProvidersStore((state) => state.startNewProvider);
  const setImportOpen = useLlmProvidersStore((state) => state.setImportOpen);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const active = providers.find((item) => item.id === activeId) ?? null;

  return (
    <section id="llm-switcher-hub" className="pane-section bento-card accounts-config-card llm-switcher-hub">
      <div className="section-head">
        <div>
          <h3>AI 供应商切换中心</h3>
          <p className="section-hint">
            多供应商管理、一键切换、多端点并发测速、自动拉取上游模型与 CC Switch 链接导入，密钥仅加密存于本机保险库。
          </p>
        </div>
        <div className="button-row">
          {active ? (
            <span id="llm-active-badge" className="llm-active-pill">
              {`当前：${active.name} · ${active.model}`}
            </span>
          ) : null}
          <button
            id="btn-llm-open-import"
            type="button"
            className="btn small"
            aria-expanded={importOpen}
            onClick={() => setImportOpen(!importOpen)}
          >
            <Download aria-hidden="true" size={12} strokeWidth={2} />
            导入配置
          </button>
          <button
            id="btn-llm-new-provider"
            type="button"
            className="btn small primary"
            onClick={startNewProvider}
          >
            <Plus aria-hidden="true" size={13} strokeWidth={2} />
            新增供应商
          </button>
        </div>
      </div>

      <ProviderImportPanel />
      <ProviderCardList />
      <ProviderEditorForm />
    </section>
  );
}
