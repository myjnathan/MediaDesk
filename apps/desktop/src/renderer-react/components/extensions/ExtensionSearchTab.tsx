// Web search settings tab inside Extension Center: mode (auto / on / off),
// provider (wiki default keyless / deepseek / brave), independent per-provider
// API keys with form reset on provider switch and clear billing notice.

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import type { CreatorState } from "../../../shared/creator-tools.ts";

interface ExtensionSearchTabProps {
  searchMode: CreatorState["searchMode"];
  searchProvider: CreatorState["searchProvider"];
  hasKey: boolean;
  busy: boolean;
  onUpdateSettings(patch: {
    searchMode?: CreatorState["searchMode"];
    searchProvider?: CreatorState["searchProvider"];
    key?: string;
  }): Promise<boolean>;
}

const MODE_OPTIONS: ReadonlyArray<{
  id: CreatorState["searchMode"];
  label: string;
  hint: string;
}> = [
  { id: "auto", label: "自动（默认）", hint: "仅在明确提出联网指令时触发，其余不发送请求" },
  { id: "on", label: "始终开启", hint: "每轮发送本次输入中提取的关键词，敏感信息请勿输入" },
  { id: "off", label: "关闭", hint: "完全不发起联网搜索" },
];

const PROVIDER_OPTIONS: ReadonlyArray<{
  id: CreatorState["searchProvider"];
  label: string;
  badge: string;
  desc: string;
}> = [
  { id: "wiki", label: "维基百科", badge: "默认 · 免密钥", desc: "免配置密钥，适合事实与背景百科查询" },
  { id: "deepseek", label: "DeepSeek 联网", badge: "需独立密钥 · 可能计费", desc: "使用独立 DeepSeek 密钥进行实时检索" },
  { id: "brave", label: "Brave Search", badge: "需独立密钥 · 可能计费", desc: "使用独立 Brave Search 密钥检索网页" },
];

export function ExtensionSearchTab({
  searchMode,
  searchProvider,
  hasKey,
  busy,
  onUpdateSettings,
}: ExtensionSearchTabProps) {
  const [keyInput, setKeyInput] = useState("");

  // Switching providers always clears any unsaved key draft from the form.
  useEffect(() => {
    setKeyInput("");
  }, [searchProvider]);

  const needsKey = searchProvider === "deepseek" || searchProvider === "brave";
  const providerLabel = searchProvider === "deepseek" ? "DeepSeek" : "Brave Search";
  const currentMode = MODE_OPTIONS.find((item) => item.id === searchMode) ?? MODE_OPTIONS[0]!;

  const selectProvider = (provider: CreatorState["searchProvider"]) => {
    setKeyInput("");
    if (provider === searchProvider) return;
    void onUpdateSettings({ searchProvider: provider });
  };

  const saveKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    const ok = await onUpdateSettings({ key: trimmed });
    if (ok) setKeyInput("");
  };

  const clearKey = async () => {
    setKeyInput("");
    await onUpdateSettings({ key: "" });
  };

  return (
    <div id="ext-panel-search" className="ext-tab-body">
      <div className="ext-group">
        <div className="ext-section-head">
          <div>
            <h3 className="ext-section-title">联网搜索策略</h3>
            <p className="ext-section-desc">{currentMode.hint}</p>
          </div>
        </div>
        <div id="ext-search-mode" className="segmented-control" role="radiogroup" aria-label="联网搜索开关">
          {MODE_OPTIONS.map((option) => {
            const active = searchMode === option.id;
            return (
              <button
                key={option.id}
                id={`btn-ext-search-mode-${option.id}`}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                className={`segmented-item${active ? " is-active" : ""}`}
                onClick={() => void onUpdateSettings({ searchMode: option.id })}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ext-group">
        <div className="ext-section-head">
          <div>
            <h3 className="ext-section-title">搜索服务</h3>
            <p className="ext-section-desc">
              维基百科为默认免密钥百科；DeepSeek 与 Brave 各自独立保存密钥，使用可能产生计费。
            </p>
          </div>
        </div>

        <div id="ext-search-providers" className="ext-provider-grid" role="radiogroup" aria-label="搜索服务选择">
          {PROVIDER_OPTIONS.map((option) => {
            const active = searchProvider === option.id;
            return (
              <button
                key={option.id}
                id={`btn-ext-provider-${option.id}`}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                className={`ext-provider-card${active ? " is-selected" : ""}`}
                onClick={() => selectProvider(option.id)}
              >
                <div className="ext-provider-head">
                  <span className="ext-item-name">{option.label}</span>
                  <span className="ext-tag">{option.badge}</span>
                </div>
                <span className="ext-item-desc">{option.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      {needsKey ? (
        <div id="ext-search-key-section" className="ext-key-box">
          <div className="ext-section-head">
            <div className="ext-key-title">
              <KeyRound aria-hidden="true" size={14} strokeWidth={1.8} />
              <span>{`${providerLabel} 独立密钥`}</span>
            </div>
            <span id="ext-search-key-status" className="ext-tag" data-has-key={hasKey ? "true" : "false"}>
              {hasKey ? "已保存密钥" : "未配置"}
            </span>
          </div>
          <p className="ext-section-desc">
            注意：启用 {providerLabel} 联网搜索可能产生第三方服务计费。密钥仅加密存于本机，与模型密钥及另一搜索服务彼此独立。
          </p>
          <div className="ext-key-row">
            <input
              id="ext-search-key"
              type="password"
              autoComplete="off"
              className="text-input"
              placeholder={hasKey ? `已配置 ${providerLabel} 密钥，输入新值可覆盖…` : `输入 ${providerLabel} API 密钥…`}
              value={keyInput}
              disabled={busy}
              onChange={(event) => setKeyInput(event.target.value)}
            />
            <button
              id="btn-ext-search-key-save"
              type="button"
              className="btn small primary"
              disabled={busy || keyInput.trim().length === 0}
              onClick={() => void saveKey()}
            >
              保存密钥
            </button>
            {hasKey ? (
              <button
                id="btn-ext-search-key-clear"
                type="button"
                className="btn small ghost"
                disabled={busy}
                onClick={() => void clearKey()}
              >
                清除
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <p id="ext-search-keyless-note" className="ext-keyless-note">
          输入 /search 故宫 可直接查百科。搜索网页请选 DeepSeek 或 Brave。
        </p>
      )}
    </div>
  );
}
