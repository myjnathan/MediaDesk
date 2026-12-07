import { useEffect } from "react";
import { usePwaStore } from "./store.ts";
import { PairPane } from "./panes/pair-pane.tsx";
import { TodayPane } from "./panes/today-pane.tsx";
import { StudioPane } from "./panes/studio-pane.tsx";

function TodayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StudioIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 20h4.5L20 8.5 15.5 4 4 15.5V20Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m13.5 6 4.5 4.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function App() {
  const phase = usePwaStore((state) => state.phase);
  const pane = usePwaStore((state) => state.pane);
  const online = usePwaStore((state) => state.online);
  const bootstrap = usePwaStore((state) => state.bootstrap);
  const setOnline = usePwaStore((state) => state.setOnline);
  const setPane = usePwaStore((state) => state.setPane);

  useEffect(() => {
    void bootstrap();
    if (!navigator.onLine) setOnline(false);
    const handleOffline = (): void => setOnline(false);
    const handleOnline = (): void => setOnline(true);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [bootstrap, setOnline]);

  return (
    <div className="pwa-shell">
      <header className="pwa-topbar">
        <div className="pwa-brand">
          <span className="pwa-logo" aria-hidden="true">
            M
          </span>
          <div>
            <p className="pwa-title">MediaDesk</p>
            <p className="pwa-subtitle">iPhone 伴侣</p>
          </div>
        </div>
        <span
          id="pwa-connection"
          className={`pwa-conn ${online ? "is-online" : "is-offline"}`}
          data-online={online}
        >
          {online ? "已连接" : "离线"}
        </span>
      </header>

      <div
        id="pwa-offline-banner"
        className="pwa-offline"
        role="status"
        aria-live="polite"
        hidden={online}
      >
        已离线，正在显示最近缓存的简报与草稿。
      </div>

      <main className="pwa-main">
        {phase === "booting" ? <p className="pwa-hint pwa-booting">正在加载…</p> : null}
        {phase === "pairing" ? <PairPane /> : null}
        {phase === "ready" && pane === "today" ? <TodayPane /> : null}
        {phase === "ready" && pane === "studio" ? <StudioPane /> : null}
      </main>

      {phase === "ready" ? (
        <nav className="pwa-tabbar" role="tablist" aria-label="伴侣导航">
          <button
            id="pwa-tab-today"
            type="button"
            role="tab"
            className="pwa-tab"
            aria-selected={pane === "today"}
            onClick={() => setPane("today")}
          >
            <TodayIcon />
            <span>今日</span>
          </button>
          <button
            id="pwa-tab-studio"
            type="button"
            role="tab"
            className="pwa-tab"
            aria-selected={pane === "studio"}
            onClick={() => setPane("studio")}
          >
            <StudioIcon />
            <span>工坊</span>
          </button>
        </nav>
      ) : null}
    </div>
  );
}
