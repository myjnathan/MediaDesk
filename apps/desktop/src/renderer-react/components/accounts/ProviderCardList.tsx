import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Pencil,
  Play,
  Trash2,
  Zap,
} from "lucide-react";
import { CATEGORY_LABELS } from "../../domain/llm-provider-draft.ts";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";

function formatShortUrl(url: string): string {
  if (!url) return "默认官方端点";
  return url.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

export function ProviderCardList() {
  const providers = useLlmProvidersStore((state) => state.providers);
  const editingId = useLlmProvidersStore((state) => state.editingId);
  const cardProbeById = useLlmProvidersStore((state) => state.cardProbeById);
  const testingId = useLlmProvidersStore((state) => state.testingId);
  const activateProvider = useLlmProvidersStore((state) => state.activateProvider);
  const editProvider = useLlmProvidersStore((state) => state.editProvider);
  const duplicateProvider = useLlmProvidersStore((state) => state.duplicateProvider);
  const deleteProvider = useLlmProvidersStore((state) => state.deleteProvider);
  const moveProvider = useLlmProvidersStore((state) => state.moveProvider);
  const testProviderCard = useLlmProvidersStore((state) => state.testProviderCard);
  const quickSwitchModel = useLlmProvidersStore((state) => state.quickSwitchModel);

  if (providers.length === 0) {
    return (
      <div id="llm-provider-empty" className="llm-provider-empty">
        还没有保存的供应商卡片。在下方选择预设并填入 API Key 保存后，即可在此一键切换多套模型与中转站。
      </div>
    );
  }

  return (
    <ul id="llm-provider-list" className="llm-provider-list" aria-label="已保存的 AI 供应商">
      {providers.map((provider, index) => {
        const probe = cardProbeById[provider.id];
        const isEditing = editingId === provider.id;
        const modelChoices = provider.models.length > 0 ? provider.models : [provider.model];
        const latencyTone =
          !probe ? "" : !probe.ok ? "error" : probe.latencyMs < 500 ? "ok" : probe.latencyMs < 1000 ? "warn" : "error";

        return (
          <li
            key={provider.id}
            className={`llm-provider-card${provider.isActive ? " is-active" : ""}${isEditing ? " is-editing" : ""}`}
            data-provider-id={provider.id}
            data-active={provider.isActive ? "true" : "false"}
          >
            <div className="llm-provider-card-main">
              <div className="llm-provider-card-head">
                <strong className="llm-provider-name">{provider.name}</strong>
                <span className="llm-meta-chip">{CATEGORY_LABELS[provider.category]}</span>
                <span className="llm-meta-chip llm-format-chip">{provider.apiFormat}</span>
                {provider.apiKeyPreview ? (
                  <span className="llm-meta-chip llm-key-chip">{provider.apiKeyPreview}</span>
                ) : null}
                {probe ? (
                  <span className="llm-latency-chip" data-tone={latencyTone} title={probe.message ?? ""}>
                    {probe.ok ? `${probe.latencyMs}ms` : "连接失败"}
                  </span>
                ) : null}
              </div>

              <div className="llm-provider-card-sub">
                <span className="llm-endpoint-text" title={provider.baseUrl}>
                  {formatShortUrl(provider.baseUrl)}
                </span>
                {modelChoices.length > 1 ? (
                  <select
                    className="select llm-inline-model-select"
                    aria-label={`${provider.name} 快速切换模型`}
                    value={provider.model}
                    onChange={(event) => void quickSwitchModel(provider.id, event.target.value)}
                  >
                    {modelChoices.map((modelId) => (
                      <option key={modelId} value={modelId}>
                        {modelId}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="llm-model-pill">{provider.model}</span>
                )}
              </div>
            </div>

            <div className="llm-provider-card-actions">
              {provider.isActive ? (
                <span className="llm-active-pill" data-active-indicator="true">
                  <CheckCircle2 aria-hidden="true" size={13} strokeWidth={2} />
                  使用中
                </span>
              ) : (
                <button
                  type="button"
                  className="btn small primary"
                  data-provider-action="activate"
                  onClick={() => void activateProvider(provider.id)}
                >
                  <Play aria-hidden="true" size={12} strokeWidth={2} />
                  启用
                </button>
              )}

              <button
                type="button"
                className="btn small ghost"
                title="测速与连通检测"
                aria-label={`检测 ${provider.name} 连接`}
                disabled={testingId === provider.id}
                onClick={() => void testProviderCard(provider.id)}
              >
                <Zap aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="btn small ghost"
                title="编辑配置"
                aria-label={`编辑 ${provider.name}`}
                data-provider-action="edit"
                onClick={() => editProvider(provider.id)}
              >
                <Pencil aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="btn small ghost"
                title="复制配置"
                aria-label={`复制 ${provider.name}`}
                data-provider-action="duplicate"
                onClick={() => void duplicateProvider(provider.id)}
              >
                <Copy aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="btn small ghost"
                title="上移"
                aria-label={`上移 ${provider.name}`}
                disabled={index === 0}
                onClick={() => void moveProvider(provider.id, -1)}
              >
                <ArrowUp aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="btn small ghost"
                title="下移"
                aria-label={`下移 ${provider.name}`}
                disabled={index === providers.length - 1}
                onClick={() => void moveProvider(provider.id, 1)}
              >
                <ArrowDown aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="btn small ghost"
                title="删除供应商"
                aria-label={`删除 ${provider.name}`}
                data-provider-action="delete"
                onClick={() => void deleteProvider(provider.id)}
              >
                <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
