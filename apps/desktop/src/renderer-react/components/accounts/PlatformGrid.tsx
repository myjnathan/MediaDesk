import { useAccountsStore } from "../../stores/accounts-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { sessionNeedsHuman, sessionStateText } from "../../domain/labels.ts";

export function PlatformGrid() {
  const platforms = useAccountsStore((state) => state.platforms);
  const startSession = useAccountsStore((state) => state.startSession);
  const openXComposer = useAccountsStore((state) => state.openXComposer);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);

  return (
    <div id="platform-grid" className="platform-grid">
      {platforms.map((platform) => (
        <article key={platform.id} className="platform-card">
          <div className="platform-card-head">
            <h3 className="platform-name">{platform.displayName}</h3>
            <span className="platform-id">{platform.id}</span>
          </div>
          <p className="platform-meta">{platform.loginMode === "browser-qr" ? "扫码登录" : "Cookie 登录"}</p>
          <div className="platform-actions">
            <button
              type="button"
              className="btn btn-qr"
              data-platform={platform.id}
              onClick={() => void startSession(platform.id)}
            >
              打开登录
            </button>
            {platform.id === "x" ? (
              <button
                type="button"
                className="btn"
                onClick={() => void openXComposer(selectedDraftId ? editorContent || editorTitle : "")}
              >
                打开 X 发帖页
              </button>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

export function SessionGrid() {
  const sessions = useAccountsStore((state) => state.sessions);
  const startSession = useAccountsStore((state) => state.startSession);
  const needsHuman = sessions.some((view) => sessionNeedsHuman(view));

  return (
    <>
      <div id="session-alert" className="session-alert" role="alert" hidden={!needsHuman}>
        检测到人工验证，请在登录窗口完成验证后再继续。
      </div>
      <details className="session-disclosure">
        <summary>会话状态</summary>
        <div id="session-grid" className="session-grid">
          {sessions.map((view) => (
            <article key={view.platform} className={`session-card state-${view.state}`}>
              <span className="session-name">{view.displayName}</span>
              <span className="session-state">{sessionStateText(view)}</span>
              <button
                type="button"
                className="btn small session-start"
                data-platform={view.platform}
                onClick={() => void startSession(view.platform)}
              >
                {view.state === "authenticated" ? "重新登录" : "打开登录"}
              </button>
            </article>
          ))}
        </div>
      </details>
    </>
  );
}
