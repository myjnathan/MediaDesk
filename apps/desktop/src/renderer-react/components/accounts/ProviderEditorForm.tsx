import { useState } from "react";
import { Download, Eye, EyeOff, Plus, Trash2, Zap } from "lucide-react";
import { findProviderPreset, type PiApiFormat } from "../../../../../../packages/core/src/llm/index.ts";
import { API_FORMAT_OPTIONS } from "../../domain/llm-provider-draft.ts";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";
import { StatusLine } from "../StatusLine.tsx";
import { EndpointSpeedTestPanel } from "./EndpointSpeedTestPanel.tsx";
import { FetchedModelPickerPanel } from "./FetchedModelPickerPanel.tsx";
import { ProviderPresetPicker } from "./ProviderPresetPicker.tsx";

export function ProviderEditorForm() {
  const editingId = useLlmProvidersStore((state) => state.editingId);
  const providers = useLlmProvidersStore((state) => state.providers);
  const draft = useLlmProvidersStore((state) => state.draft);
  const fetchingModels = useLlmProvidersStore((state) => state.fetchingModels);
  const setDraftField = useLlmProvidersStore((state) => state.setDraftField);
  const addHeaderRow = useLlmProvidersStore((state) => state.addHeaderRow);
  const updateHeaderRow = useLlmProvidersStore((state) => state.updateHeaderRow);
  const removeHeaderRow = useLlmProvidersStore((state) => state.removeHeaderRow);
  const saveDraft = useLlmProvidersStore((state) => state.saveDraft);
  const testDraftConnection = useLlmProvidersStore((state) => state.testDraftConnection);
  const fetchModels = useLlmProvidersStore((state) => state.fetchModels);
  const [showKey, setShowKey] = useState(false);

  const editingProvider = editingId ? providers.find((item) => item.id === editingId) : null;
  const preset = findProviderPreset(draft.presetId);
  const quickModels = Array.from(
    new Set([
      ...(preset?.models.map((item) => item.id) ?? []),
      ...draft.models,
    ].filter((id) => id.trim().length > 0)),
  );

  return (
    <div className="llm-editor-shell">
      <div className="llm-editor-head">
        <h4>{editingProvider ? `编辑供应商：${editingProvider.name}` : "配置新供应商"}</h4>
        {editingProvider?.apiKeyPreview ? (
          <span className="llm-meta-chip">
            {`已存密钥 ${editingProvider.apiKeyPreview}（留空保持不变）`}
          </span>
        ) : null}
      </div>

      <ProviderPresetPicker />

      <form
        id="llm-form"
        className="llm-editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          void saveDraft();
        }}
      >
        <div className="llm-form-grid">
          <div className="llm-field">
            <label htmlFor="llm-provider-name">供应商名称</label>
            <input
              id="llm-provider-name"
              className="text-input"
              type="text"
              placeholder="例如 主力 DeepSeek / 公司 NewAPI"
              value={draft.name}
              onChange={(event) => setDraftField("name", event.target.value)}
            />
          </div>

          <div className="llm-field">
            <label htmlFor="llm-api-format">API 协议格式</label>
            <select
              id="llm-api-format"
              className="select"
              value={draft.apiFormat}
              onChange={(event) => setDraftField("apiFormat", event.target.value as PiApiFormat)}
            >
              {API_FORMAT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="llm-form-grid">
          <div className="llm-field">
            <label htmlFor="llm-api-key">API Key</label>
            <div className="llm-input-with-action">
              <input
                id="llm-api-key"
                className="text-input"
                type={showKey ? "text" : "password"}
                autoComplete="off"
                placeholder={
                  editingProvider?.hasApiKey
                    ? "留空保留现有加密密钥，或输入新 Key 替换"
                    : "只写入本机加密保险库"
                }
                value={draft.apiKey}
                onChange={(event) => setDraftField("apiKey", event.target.value)}
              />
              <button
                type="button"
                className="btn small ghost"
                aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                onClick={() => setShowKey((prev) => !prev)}
              >
                {showKey ? (
                  <EyeOff aria-hidden="true" size={14} strokeWidth={1.8} />
                ) : (
                  <Eye aria-hidden="true" size={14} strokeWidth={1.8} />
                )}
              </button>
            </div>
          </div>

          <div className="llm-field">
            <label htmlFor="llm-base-url">Base URL（主端点）</label>
            <input
              id="llm-base-url"
              className="text-input"
              type="text"
              placeholder="例如 https://api.deepseek.com 或中转站地址"
              value={draft.baseUrl}
              onChange={(event) => setDraftField("baseUrl", event.target.value)}
            />
          </div>
        </div>

        <EndpointSpeedTestPanel />

        <div className="llm-field">
          <div className="llm-label-row">
            <label htmlFor="llm-model">默认模型</label>
            <button
              id="btn-llm-fetch-models"
              type="button"
              className="btn small"
              disabled={fetchingModels}
              onClick={() => void fetchModels()}
            >
              <Download aria-hidden="true" size={12} strokeWidth={2} />
              {fetchingModels ? "拉取中…" : "拉取上游模型"}
            </button>
          </div>
          <input
            id="llm-model"
            className="text-input"
            type="text"
            placeholder="例如 deepseek-chat / claude-sonnet-4-5 / gpt-4o-mini"
            value={draft.model}
            onChange={(event) => setDraftField("model", event.target.value)}
          />
          {quickModels.length > 0 ? (
            <div className="llm-model-chips" role="group" aria-label="快捷模型">
              {quickModels.slice(0, 8).map((modelId) => (
                <button
                  key={modelId}
                  type="button"
                  className={`llm-model-chip${draft.model === modelId ? " is-selected" : ""}`}
                  onClick={() => setDraftField("model", modelId)}
                >
                  {modelId}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <FetchedModelPickerPanel />

        <details className="llm-sub-disclosure">
          <summary>高级选项（Temperature、自定义请求头、备注）</summary>
          <div className="llm-advanced-body">
            <div className="llm-form-grid">
              <div className="llm-field">
                <label htmlFor="llm-temperature">Temperature</label>
                <input
                  id="llm-temperature"
                  className="text-input"
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  value={draft.temperature}
                  onChange={(event) => setDraftField("temperature", event.target.value)}
                />
              </div>
              <div className="llm-field">
                <label htmlFor="llm-notes">备注（可选）</label>
                <input
                  id="llm-notes"
                  className="text-input"
                  type="text"
                  placeholder="例如：按量付费 / 月包额度"
                  value={draft.notes}
                  onChange={(event) => setDraftField("notes", event.target.value)}
                />
              </div>
            </div>

            <div className="llm-headers-block">
              <div className="llm-label-row">
                <span className="llm-sub-label">自定义请求头（Custom Headers）</span>
                <button
                  id="btn-llm-add-header"
                  type="button"
                  className="btn small ghost"
                  onClick={addHeaderRow}
                >
                  <Plus aria-hidden="true" size={12} strokeWidth={2} />
                  添加请求头
                </button>
              </div>
              {draft.customHeaders.map((row, index) => (
                <div key={index} className="llm-header-row">
                  <input
                    className="text-input"
                    type="text"
                    placeholder="Header 名称，如 HTTP-Referer"
                    value={row.key}
                    onChange={(event) => updateHeaderRow(index, "key", event.target.value)}
                  />
                  <input
                    className="text-input"
                    type="text"
                    placeholder="Header 值"
                    value={row.value}
                    onChange={(event) => updateHeaderRow(index, "value", event.target.value)}
                  />
                  <button
                    type="button"
                    className="btn small ghost"
                    aria-label="删除请求头"
                    onClick={() => removeHeaderRow(index)}
                  >
                    <Trash2 aria-hidden="true" size={12} strokeWidth={1.8} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </details>

        <div className="button-row">
          <button type="submit" className="btn primary">
            {editingProvider ? "保存并应用" : "保存并启用"}
          </button>
          <button
            id="btn-llm-test"
            type="button"
            className="btn"
            onClick={() => void testDraftConnection()}
          >
            <Zap aria-hidden="true" size={13} strokeWidth={1.8} />
            测试连接
          </button>
        </div>
      </form>

      <StatusLine id="llm-status" />
      <StatusLine id="llm-test-status" />
    </div>
  );
}
