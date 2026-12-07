import { usePwaStore } from "../store.ts";

function formatTime(value: string | undefined): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TodayPane() {
  const briefing = usePwaStore((state) => state.briefing);
  const session = usePwaStore((state) => state.session);
  const settings = usePwaStore((state) => state.settings);
  const notificationStatus = usePwaStore((state) => state.notificationStatus);
  const statusLine = usePwaStore((state) => state.statusLine);
  const refresh = usePwaStore((state) => state.refresh);
  const updateSettings = usePwaStore((state) => state.updateSettings);
  const signOut = usePwaStore((state) => state.signOut);

  return (
    <div id="pwa-today-pane" className="pwa-pane-stack">
      <section className="pwa-section">
        <div className="pwa-section-head pwa-section-head-row">
          <div>
            <h2>今日简报</h2>
            <p>{statusLine || "来自桌面端的每日创作简报"}</p>
          </div>
          <button
            id="pwa-refresh"
            type="button"
            className="pwa-btn pwa-btn-ghost"
            onClick={() => void refresh()}
          >
            刷新
          </button>
        </div>
        <article className="pwa-briefing">
          <p id="pwa-briefing-summary" className="pwa-briefing-summary">
            {briefing ? briefing.summary : "暂无今日简报，可在桌面端生成后下拉刷新。"}
          </p>
          <div id="pwa-briefing-meta" className="pwa-meta">
            <span id="pwa-briefing-time">{briefing ? formatTime(briefing.generatedAt) : ""}</span>
            <span>{briefing ? `${briefing.model} · ${briefing.sourceCount} 个来源` : ""}</span>
          </div>
        </article>
      </section>

      <section className="pwa-section">
        <div className="pwa-section-head">
          <h2>通知与免打扰</h2>
          <p>免打扰时段内只静默提醒，不打扰你的专注。</p>
        </div>
        <label className="pwa-toggle">
          <input
            id="pwa-dnd-toggle"
            type="checkbox"
            checked={settings.enabled}
            onChange={(event) => void updateSettings({ enabled: event.target.checked })}
          />
          <span>启用今日简报通知</span>
        </label>
        <div className="pwa-clock-row">
          <label className="pwa-field pwa-field-inline">
            <span>免打扰开始</span>
            <input
              id="pwa-dnd-start"
              type="time"
              value={settings.quietStart}
              onChange={(event) => void updateSettings({ quietStart: event.target.value })}
            />
          </label>
          <label className="pwa-field pwa-field-inline">
            <span>免打扰结束</span>
            <input
              id="pwa-dnd-end"
              type="time"
              value={settings.quietEnd}
              onChange={(event) => void updateSettings({ quietEnd: event.target.value })}
            />
          </label>
        </div>
        <p id="pwa-notify-status" className="pwa-hint">
          {notificationStatus || "免打扰时段内系统通知会被静默。"}
        </p>
      </section>

      <section className="pwa-section">
        <div className="pwa-section-head">
          <h2>已配对设备</h2>
          <p id="pwa-session-name">{session ? session.deviceName : ""}</p>
        </div>
        <p className="pwa-meta">
          <span>{session ? session.baseUrl : ""}</span>
          <span>{session ? `有效至 ${formatTime(session.expiresAt)}` : ""}</span>
        </p>
        <button
          id="pwa-sign-out"
          type="button"
          className="pwa-btn pwa-btn-ghost"
          onClick={() => void signOut()}
        >
          解除本机配对
        </button>
      </section>
    </div>
  );
}
