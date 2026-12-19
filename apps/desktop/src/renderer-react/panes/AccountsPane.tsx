import { useEffect } from "react";
import { useShellStore, type AccountsSection } from "../app-state.ts";
import { useAccountsStore } from "../stores/accounts-store.ts";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useViralTopicsStore } from "../stores/viral-topics-store.ts";
import { useMcpStore } from "../stores/mcp-store.ts";
import { styleOf } from "../domain/snapshot.ts";
import { CreatorProfileCard } from "../components/accounts/CreatorProfileCard.tsx";
import { DoctorHealthCard } from "../components/accounts/DoctorHealthCard.tsx";
import { PlatformGrid, SessionGrid } from "../components/accounts/PlatformGrid.tsx";
import { LlmSection } from "../components/accounts/LlmSection.tsx";
import { TailRemoteSection } from "../components/accounts/TailRemoteSection.tsx";
import { McpDrawer } from "../components/workshop/McpDrawer.tsx";
import { McpImportForm } from "../components/workshop/McpImportForm.tsx";
import { StatusLine } from "../components/StatusLine.tsx";

const MAX_STYLE_LENGTH = 20000;

const SECTIONS: readonly [AccountsSection, string][] = [
  ["platforms", "平台账号"],
  ["ai", "AI 与密钥"],
  ["style", "写作风格"],
  ["mcp", "MCP 数据源"],
  ["remote", "远程桌面"],
];

function MonidKeySection() {
  const state = useViralTopicsStore((store) => store.state);
  const busy = useViralTopicsStore((store) => store.busy);
  const keyInput = useViralTopicsStore((store) => store.keyInput);
  const load = useViralTopicsStore((store) => store.load);
  const setKeyInput = useViralTopicsStore((store) => store.setKeyInput);
  const saveKey = useViralTopicsStore((store) => store.saveKey);
  const checkBalance = useViralTopicsStore((store) => store.checkBalance);

  useEffect(() => {
    void load();
  }, [load]);

  const busyNow = busy !== null;
  const keyConfigured = state?.keyConfigured ?? false;

  return (
    <section className="pane-section bento-card accounts-config-card">
      <div className="section-head">
        <div>
          <h3>Monid 爆款采集密钥</h3>
          <p className="section-hint">用于「今日 → 爆款选题工作台」跨平台采集公开热点数据。</p>
        </div>
        <span id="viral-key-state" className="badge" data-configured={keyConfigured}>
          {keyConfigured ? `已配置 ${state?.keyPreview ?? ""}` : "未配置"}
        </span>
      </div>
      <div className="viral-key-row">
        <input
          id="viral-key"
          className="text-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="输入 Monid API Key（加密存储，不落明文）"
          value={keyInput}
          onChange={(event) => setKeyInput(event.target.value)}
        />
        <button
          id="btn-viral-save-key"
          type="button"
          className="btn primary"
          disabled={busyNow || keyInput.trim().length === 0}
          onClick={() => void saveKey()}
        >
          保存 Key
        </button>
        <button
          id="btn-viral-check-balance"
          type="button"
          className="btn"
          disabled={busyNow || (!keyConfigured && keyInput.trim().length === 0)}
          onClick={() => void checkBalance()}
        >
          查余额
        </button>
        <span id="viral-balance" className="viral-balance">
          {state?.balanceUsd !== null && state?.balanceUsd !== undefined
            ? `余额 $${state.balanceUsd.toFixed(2)}`
            : "余额未知"}
        </span>
      </div>
      <StatusLine id="viral-status" />
    </section>
  );
}

export function AccountsPane({ hideMcp = false }: { hideMcp?: boolean }) {
  const section = useShellStore((state) => state.accountsSection);
  const setSection = useShellStore((state) => state.setAccountsSection);
  const syncAll = useAccountsStore((state) => state.syncAll);
  const loadAll = useAccountsStore((state) => state.loadAll);
  const refreshServers = useMcpStore((state) => state.refreshServers);
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const style = styleOf(snapshot);
  const styleDraft = useWorkshopStore((state) => state.styleDraft);
  const setStyleDraft = useWorkshopStore((state) => state.setStyleDraft);
  const saveStyle = useWorkshopStore((state) => state.saveStyle);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (section === "mcp") void refreshServers();
  }, [section, refreshServers]);

  const styleContent = styleDraft ?? style.content;

  return (
    <div className="pane-stack accounts-pane">
      <div className="accounts-top-bar">
        <div className="segmented-control" role="tablist" aria-label="账号与设置分组">
          {SECTIONS.map(([id, label]) => (
            <button
              key={id}
              id={`btn-accounts-tab-${id}`}
              type="button"
              role="tab"
              className={`segmented-item${section === id ? " is-active" : ""}`}
              aria-selected={section === id}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {section === "platforms" ? (
          <button id="btn-sync-all" type="button" className="btn small primary" onClick={() => void syncAll()}>
            同步全部
          </button>
        ) : null}
      </div>

      {section === "platforms" ? (
        <>
          <StatusLine id="status-line" />
          <DoctorHealthCard />
          <PlatformGrid />
          <SessionGrid />
        </>
      ) : null}

      {section === "ai" ? (
        <div className="accounts-ai-grid">
          <LlmSection />
          <MonidKeySection />
        </div>
      ) : null}

      {section === "style" ? (
        <div className="accounts-style-stack">
          <CreatorProfileCard />
          <section className="pane-section bento-card accounts-config-card" id="style-editor">
          <div className="section-head">
            <div>
              <h3>个人写作风格</h3>
              <p className="section-hint">描述你的语气、结构偏好与禁忌词，Pi 助手改稿时会自动遵循。</p>
            </div>
            <span id="style-count" className="count">
              {`${styleContent.length} / ${MAX_STYLE_LENGTH}`}
            </span>
          </div>
          <textarea
            id="style-input"
            className="text-area style-full-textarea"
            rows={12}
            maxLength={MAX_STYLE_LENGTH}
            value={styleContent}
            onChange={(event) => setStyleDraft(event.target.value)}
            placeholder="例如：语气真诚克制，少用感叹号；短段落为主，先给结论再举真实案例…"
          />
          <div className="button-row">
            <button id="btn-style-save" type="button" className="btn primary" onClick={() => void saveStyle()}>
              保存写作风格
            </button>
          </div>
          <StatusLine id="style-status" />
          </section>
        </div>
      ) : null}

      {section === "mcp" ? (
        <div className="accounts-mcp-stack">
          <section className="pane-section bento-card accounts-config-card">
            <div className="section-head">
              <div>
                <h3>从外部文档导入草稿</h3>
                <p className="section-hint">连接 Notion / Google Docs MCP 后，可直接拉取文档到工坊。</p>
              </div>
            </div>
            <McpImportForm />
          </section>
          {!hideMcp && <McpDrawer />}
        </div>
      ) : null}

      {section === "remote" ? <TailRemoteSection /> : null}
    </div>
  );
}
