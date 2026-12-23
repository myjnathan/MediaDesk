import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { CreatorState } from "../../../shared/creator-tools.ts";
import { call, errorText } from "../../ipc.ts";
import { useAppStore } from "../../state/app-store.ts";

type SearchSnapshot = Pick<CreatorState, "searchMode" | "searchProvider" | "hasKey">;

const MODE_LABELS: Record<CreatorState["searchMode"], string> = {
  auto: "自动按需",
  on: "始终开启",
  off: "已关闭",
};

export function SearchSettingsSection(props: {
  state: SearchSnapshot;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onUpdated: (next: CreatorState) => void;
  onError: (message: string) => void;
}) {
  const { state, busy, onBusyChange, onUpdated, onError } = props;
  const showToast = useAppStore((store) => store.showToast);
  const [mode, setMode] = useState<CreatorState["searchMode"]>(state.searchMode);
  const [provider, setProvider] = useState<CreatorState["searchProvider"]>(state.searchProvider);
  const [apiKey, setApiKey] = useState("");

  useEffect(() => {
    setMode(state.searchMode);
    setProvider(state.searchProvider);
  }, [state.searchMode, state.searchProvider]);

  const savedKeyForProvider = provider !== "wiki" && provider === state.searchProvider && state.hasKey;

  async function save() {
    if (busy) return;
    onBusyChange(true);
    onError("");
    try {
      const next = await call<CreatorState>("creator:tools", {
        op: "settings",
        searchMode: mode,
        searchProvider: provider,
        ...(provider !== "wiki" && apiKey.trim() ? { key: apiKey.trim() } : {}),
      });
      setApiKey("");
      onUpdated(next);
      showToast("已保存联网检索设置。");
    } catch (err) {
      const message = errorText(err);
      onError(message);
      showToast(message);
    } finally {
      onBusyChange(false);
    }
  }

  async function clearSavedKey() {
    if (busy) return;
    onBusyChange(true);
    onError("");
    try {
      const next = await call<CreatorState>("creator:tools", { op: "clear-search-key" });
      setApiKey("");
      onUpdated(next);
      showToast("已清除已保存的搜索 API Key。");
    } catch (err) {
      const message = errorText(err);
      onError(message);
      showToast(message);
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <>
      <h3>联网检索</h3>
      <div className="detail-block">
        <div className="detail-block-head">
          <strong>检索策略</strong>
          <span className={mode === "off" ? "badge" : "badge ok"}>{MODE_LABELS[mode]}</span>
          {savedKeyForProvider ? <span className="badge ok">已保存密钥</span> : null}
        </div>
        <p className="muted-note small">
          「自动」按需检索公开来源；「开启」每次创作均检索；「关闭」仅本机处理、零出网并暂停新创作。
        </p>
        <label className="field">
          检索模式
          <select
            aria-label="检索模式"
            value={mode}
            disabled={busy}
            onChange={(event) => setMode(event.target.value as CreatorState["searchMode"])}
          >
            <option value="auto">自动（按需联网检索，推荐）</option>
            <option value="on">开启（每次创作均检索）</option>
            <option value="off">关闭（仅本地处理，不联网）</option>
          </select>
        </label>
        <label className="field">
          检索来源
          <select
            aria-label="检索来源"
            value={provider}
            disabled={busy}
            onChange={(event) => {
              setProvider(event.target.value as CreatorState["searchProvider"]);
              setApiKey("");
            }}
          >
            <option value="wiki">维基百科（免密钥）</option>
            <option value="deepseek">DeepSeek 搜索</option>
            <option value="brave">Brave 搜索</option>
          </select>
        </label>
        {provider !== "wiki" ? (
          <label className="field">
            搜索 API Key{savedKeyForProvider ? "（已保存）" : ""}
            <input
              type="password"
              aria-label="搜索 API Key"
              value={apiKey}
              maxLength={1024}
              autoComplete="off"
              disabled={busy}
              placeholder={savedKeyForProvider ? "留空保持现有密钥" : "仅保存到本机 Vault"}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
        ) : null}
        <div className="detail-block-actions">
          {savedKeyForProvider ? (
            <button type="button" className="soft" disabled={busy} onClick={() => void clearSavedKey()}>
              清除已保存密钥
            </button>
          ) : null}
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            <Check size={14} aria-hidden="true" />
            保存检索设置
          </button>
        </div>
      </div>
    </>
  );
}
