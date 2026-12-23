import { useEffect, useState } from "react";
import { ArrowLeft, Check, Plus, RefreshCw } from "lucide-react";
import type {
  FetchedModel, LlmFetchModelsResponse, LlmProbeResult, LlmProviderSaveInput,
  LlmProviderSaveResponse, LlmProvidersListResponse, LlmProviderView, PiApiFormat,
} from "../../../shared/ipc-contract.ts";
import { call, errorText } from "../../ipc.ts";
import { useAppStore } from "../../state/app-store.ts";
import { modelStatusText } from "../../domain/model-status.ts";
import { Dialog } from "../Dialog.tsx";
import { API_FORMATS, CATEGORIES, probeText, type Category } from "./api-config-options.ts";

export function ApiConfigDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const drawerStack = useAppStore((state) => state.drawerStack);
  const llmLabel = useAppStore((state) => state.llmLabel);
  const llmStatus = useAppStore((state) => state.llmStatus);
  const llmActiveId = useAppStore((state) => state.llmActiveId);
  const refreshLlmLabel = useAppStore((state) => state.refreshLlmLabel);
  const showToast = useAppStore((state) => state.showToast);
  const previousDrawer = drawerStack.length >= 2 ? drawerStack[drawerStack.length - 2] : null;
  const backLabel = previousDrawer === "settings" ? "返回设置" : "返回工作台";

  const [providers, setProviders] = useState<LlmProviderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [probe, setProbe] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiFormat, setApiFormat] = useState<PiApiFormat>("openai-completions");
  const [category, setCategory] = useState<Category>("");
  const [activate, setActivate] = useState(true);
  const [models, setModels] = useState<FetchedModel[]>([]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void (async () => {
      try {
        const state = await call<LlmProvidersListResponse>("llm:providers-list");
        if (!live) return;
        setProviders(state.providers);
        const synced = await refreshLlmLabel();
        if (live && !synced) setError(useAppStore.getState().error || "读取当前模型配置失败，请重试。");
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  function resetForm() {
    setEditingId(null);
    setName("");
    setBaseUrl("");
    setModel("");
    setApiKey("");
    setApiFormat("openai-completions");
    setCategory("");
    setActivate(true);
    setModels([]);
    setProbe(null);
  }

  function openNew() {
    resetForm();
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function startEdit(provider: LlmProviderView) {
    setEditingId(provider.id);
    setName(provider.name);
    setBaseUrl(provider.baseUrl);
    setModel(provider.model);
    setApiKey("");
    setApiFormat(provider.apiFormat);
    setCategory(provider.category);
    setActivate(provider.isActive);
    setModels([]);
    setProbe(null);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function applyState(state: LlmProvidersListResponse) {
    setProviders(state.providers);
  }

  async function saveProvider() {
    if (busy) return;
    if (!model.trim()) {
      setError("请填写模型名称。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const input: LlmProviderSaveInput = {
        ...(editingId ? { id: editingId } : {}),
        name: name.trim() || "自定义供应商",
        ...(category ? { category } : {}),
        apiFormat,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        activate,
      };
      const result = await call<LlmProviderSaveResponse>("llm:provider-save", input);
      applyState(result.state);
      setFormOpen(false);
      resetForm();
      if (!(await refreshLlmLabel())) {
        setError("已保存供应商配置，但同步当前模型失败，请重试。");
        return;
      }
      showToast("已保存 API 配置。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function activateProvider(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const state = await call<LlmProvidersListResponse>("llm:provider-activate", { id });
      applyState(state);
      if (!(await refreshLlmLabel())) {
        setError("已切换供应商，但同步当前模型失败，请重试。");
        return;
      }
      showToast("已切换当前模型供应商。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteProvider(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const state = await call<LlmProvidersListResponse>("llm:provider-delete", { id });
      applyState(state);
      setDeleteId(null);
      if (editingId === id) {
        setFormOpen(false);
        resetForm();
      }
      if (!(await refreshLlmLabel())) {
        setError("已删除供应商配置，但同步当前模型失败，请重试。");
        return;
      }
      showToast("已删除供应商配置。");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function fetchModels() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await call<LlmFetchModelsResponse>("llm:fetch-models", {
        ...(editingId ? { providerId: editingId } : {}),
        ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        apiFormat,
      });
      setModels(result.models);
      setNotice(`已读取 ${result.models.length} 个模型（${result.endpoint}）。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function testConnection(provider?: LlmProviderView) {
    if (busy) return;
    setBusy(true);
    setError("");
    setProbe(null);
    try {
      const result = await call<LlmProbeResult>("llm:test-connection", {
        ...(provider ? { providerId: provider.id } : {}),
        ...(!provider && editingId ? { providerId: editingId } : {}),
        ...(!provider && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        ...(!provider && model.trim() ? { model: model.trim() } : {}),
        ...(!provider && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(!provider ? { apiFormat } : {}),
      });
      setProbe({ ok: result.ok, text: probeText(result) });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="API 与密钥" side onClose={() => setDrawer(null)} onEscape={popDrawer}>
      <button type="button" className="soft drawer-back" onClick={popDrawer}>
        <ArrowLeft size={14} aria-hidden="true" />
        {backLabel}
      </button>
      <p className="muted-note">
        当前模型：{modelStatusText(llmStatus, llmLabel)}。API Key 仅保存到本机 Vault，界面只显示脱敏预览。
      </p>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {notice ? <p className="muted-note small">{notice}</p> : null}
      {probe ? (
        <p role="status" className={probe.ok ? "muted-note small" : "md-error"}>{probe.text}</p>
      ) : null}
      {loading ? <p className="muted-note">正在读取供应商配置…</p> : null}
      {!loading && providers.length === 0 ? (
        <p className="muted-note">尚未配置模型 API。默认使用演示模式，添加供应商后可接入真实模型。</p>
      ) : null}
      {providers.map((provider) => (
        <div className="detail-block" key={provider.id}>
          <div className="detail-block-head">
            <strong>{provider.name}</strong>
            {provider.id === llmActiveId ? <span className="badge ok">当前使用</span> : null}
            <span className="badge">{provider.apiFormat}</span>
          </div>
          <small>模型：{provider.model}</small>
          <small>地址：{provider.baseUrl || "默认地址"}</small>
          <small>
            密钥：{provider.hasApiKey ? `已保存 · ${provider.apiKeyPreview}` : "尚未保存密钥"}
          </small>
          <div className="detail-block-actions">
            {provider.id !== llmActiveId ? (
              <button
                type="button"
                className="soft"
                disabled={busy}
                onClick={() => void activateProvider(provider.id)}
              >
                设为当前
              </button>
            ) : null}
            <button type="button" className="soft" disabled={busy} onClick={() => startEdit(provider)}>
              编辑
            </button>
            <button type="button" className="soft" disabled={busy} onClick={() => void testConnection(provider)}>
              测试连接
            </button>
            {deleteId === provider.id ? (
              <>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void deleteProvider(provider.id)}
                >
                  确认删除
                </button>
                <button type="button" className="soft" onClick={() => setDeleteId(null)}>
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="soft"
                disabled={busy}
                onClick={() => setDeleteId(provider.id)}
              >
                删除
              </button>
            )}
          </div>
        </div>
      ))}
      {!formOpen ? (
        <div className="inline-form">
          <button type="button" className="soft" onClick={openNew}>
            <Plus size={14} aria-hidden="true" />
            新增供应商
          </button>
        </div>
      ) : (
        <>
          <h3>{editingId ? "编辑供应商" : "新增供应商"}</h3>
          <label className="field">
            名称
            <input value={name} maxLength={60} placeholder="例如：DeepSeek 生产" onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="field">
            模型 ID
            <input value={model} maxLength={120} placeholder="例如：deepseek-chat" onChange={(event) => setModel(event.target.value)} />
          </label>
          <label className="field">
            Base URL
            <input value={baseUrl} maxLength={400} placeholder="https://api.example.com/v1" onChange={(event) => setBaseUrl(event.target.value)} />
          </label>
          <label className="field">
            API Key{editingId ? "（留空保持现有密钥）" : ""}
            <input
              type="password"
              value={apiKey}
              maxLength={300}
              autoComplete="off"
              placeholder="不会回显，仅保存到本机 Vault"
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
          <label className="field">
            API 格式
            <select value={apiFormat} onChange={(event) => setApiFormat(event.target.value as PiApiFormat)}>
              {API_FORMATS.map((item) => (
                <option value={item.id} key={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            分类
            <select value={category} onChange={(event) => setCategory(event.target.value as Category)}>
              {CATEGORIES.map((item) => (
                <option value={item.id} key={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="task-check">
              <input type="checkbox" checked={activate} onChange={(event) => setActivate(event.target.checked)} />
              保存后设为当前模型
            </span>
          </label>
          {models.length > 0 ? (
            <div className="model-options">
              {models.slice(0, 12).map((item) => (
                <button type="button" className="soft" key={item.id} onClick={() => setModel(item.id)}>
                  {item.id}
                </button>
              ))}
            </div>
          ) : null}
          <div className="actions">
            <button type="button" className="soft" disabled={busy} onClick={() => void testConnection()}>
              <RefreshCw size={14} aria-hidden="true" />
              测试连接
            </button>
            <button type="button" className="soft" disabled={busy} onClick={() => void fetchModels()}>
              刷新模型
            </button>
            <span className="fill" />
            <button
              type="button"
              className="soft"
              disabled={busy}
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
            >
              取消
            </button>
            <button type="button" className="primary" disabled={busy || !model.trim()} onClick={() => void saveProvider()}>
              <Check size={14} aria-hidden="true" />
              保存配置
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
