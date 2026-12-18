import { useState } from "react";
import { Search } from "lucide-react";
import {
  LLM_PROVIDER_CATEGORIES,
  LLM_PROVIDER_PRESETS,
  matchProviderPreset,
} from "../../../../../../packages/core/src/llm/index.ts";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";

const FEATURED_PRESET_IDS = ["deepseek", "anthropic", "openai", "google", "kimi", "qwen", "ollama", "custom"] as const;

export function ProviderPresetPicker() {
  const activePresetId = useLlmProvidersStore((state) => state.draft.presetId);
  const presetQuery = useLlmProvidersStore((state) => state.presetQuery);
  const presetCategory = useLlmProvidersStore((state) => state.presetCategory);
  const setPresetQuery = useLlmProvidersStore((state) => state.setPresetQuery);
  const setPresetCategory = useLlmProvidersStore((state) => state.setPresetCategory);
  const applyPreset = useLlmProvidersStore((state) => state.applyPreset);
  const [showAllPresets, setShowAllPresets] = useState(false);

  const browsingAll = presetCategory === "all" && presetQuery.trim().length === 0;
  const visible = LLM_PROVIDER_PRESETS.filter((preset) => {
    const matchesCategory = presetCategory === "all" || preset.category === presetCategory;
    const matchesQuery = matchProviderPreset(preset, presetQuery);
    if (!matchesCategory || !matchesQuery) return false;
    if (browsingAll && !showAllPresets) {
      return (FEATURED_PRESET_IDS as readonly string[]).includes(preset.id) || preset.id === activePresetId;
    }
    return true;
  });

  return (
    <div className="llm-preset-picker">
      <div className="llm-preset-toolbar">
        <div className="llm-preset-cats" role="tablist" aria-label="供应商分类">
          {LLM_PROVIDER_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              className={`llm-cat-pill${presetCategory === category.id ? " is-active" : ""}`}
              aria-selected={presetCategory === category.id}
              onClick={() => setPresetCategory(category.id)}
            >
              {category.label}
            </button>
          ))}
        </div>

        <label className="llm-preset-search">
          <Search aria-hidden="true" size={13} strokeWidth={1.8} />
          <input
            id="llm-preset-search"
            className="llm-preset-search-input"
            type="text"
            placeholder="搜索预设（DeepSeek、Claude、OpenRouter、硅基…）"
            value={presetQuery}
            onChange={(event) => setPresetQuery(event.target.value)}
          />
        </label>
      </div>

      <div className="llm-preset-grid" role="group" aria-label="供应商预设库">
        {visible.length === 0 ? (
          <p className="empty-line">没有匹配的供应商预设，可选择「自定义供应商」自由配置。</p>
        ) : (
          visible.map((preset) => {
            const selected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                id={`llm-preset-${preset.id}`}
                type="button"
                className={`llm-preset-tile${selected ? " is-selected" : ""}`}
                aria-pressed={selected}
                title={preset.description}
                onClick={() => applyPreset(preset.id)}
              >
                <span className="llm-preset-tile-name">{preset.name}</span>
                <span className="llm-preset-tile-sub">{preset.defaultModel || "自定义模型"}</span>
              </button>
            );
          })
        )}
      </div>

      {browsingAll ? (
        <button
          id="btn-llm-presets-expand"
          type="button"
          className="btn small ghost llm-presets-toggle"
          onClick={() => setShowAllPresets((prev) => !prev)}
        >
          {showAllPresets ? "收起更多预设" : `展开全部 ${LLM_PROVIDER_PRESETS.length} 个预设`}
        </button>
      ) : null}
    </div>
  );
}
