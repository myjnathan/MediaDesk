import { useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { useLlmProvidersStore } from "../../stores/llm-providers-store.ts";

export function FetchedModelPickerPanel() {
  const open = useLlmProvidersStore((state) => state.modelPickerOpen);
  const fetchedModels = useLlmProvidersStore((state) => state.fetchedModels);
  const configuredModels = useLlmProvidersStore((state) => state.draft.models);
  const activeModel = useLlmProvidersStore((state) => state.draft.model);
  const setModelPickerOpen = useLlmProvidersStore((state) => state.setModelPickerOpen);
  const applyFetchedModels = useLlmProvidersStore((state) => state.applyFetchedModels);

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>(() =>
    configuredModels.length > 0 ? [...configuredModels] : activeModel ? [activeModel] : [],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return fetchedModels.slice(0, 80);
    return fetchedModels
      .filter(
        (item) =>
          item.id.toLowerCase().includes(needle) ||
          (item.ownedBy ?? "").toLowerCase().includes(needle),
      )
      .slice(0, 80);
  }, [fetchedModels, query]);

  if (!open) return null;

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  return (
    <div id="llm-model-picker" className="llm-model-picker">
      <div className="llm-model-picker-head">
        <label className="llm-preset-search">
          <Search aria-hidden="true" size={13} strokeWidth={1.8} />
          <input
            id="llm-model-picker-search"
            className="llm-preset-search-input"
            type="text"
            placeholder={`筛选 ${fetchedModels.length} 个上游模型…`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="button-row">
          <button
            id="btn-llm-model-picker-apply"
            type="button"
            className="btn small primary"
            onClick={() => applyFetchedModels(selected, selected[0] ?? activeModel)}
          >
            <Check aria-hidden="true" size={12} strokeWidth={2} />
            {`应用已选 (${selected.length})`}
          </button>
          <button
            type="button"
            className="btn small ghost"
            aria-label="关闭模型选择器"
            onClick={() => setModelPickerOpen(false)}
          >
            <X aria-hidden="true" size={13} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="empty-line">没有匹配的模型 ID。</p>
      ) : (
        <ul id="llm-fetched-model-list" className="llm-fetched-model-list">
          {visible.map((model) => {
            const checked = selected.includes(model.id);
            return (
              <li key={model.id} className="llm-fetched-model-row" data-model-id={model.id}>
                <label className="llm-fetched-model-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(model.id)}
                  />
                  <span className="llm-fetched-model-id">{model.id}</span>
                  {model.ownedBy ? <span className="llm-meta-chip">{model.ownedBy}</span> : null}
                </label>
                <button
                  type="button"
                  className="btn small ghost"
                  data-use-model={model.id}
                  onClick={() =>
                    applyFetchedModels(
                      checked ? selected : [model.id, ...selected],
                      model.id,
                    )
                  }
                >
                  设为默认
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
