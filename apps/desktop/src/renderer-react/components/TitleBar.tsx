export function TitleBar() {
  return (
    <header className="shell-titlebar" data-liquid-glass="true">
      <div className="shell-brand">
        <span className="shell-brand-mark" aria-hidden="true" />
        <div>
          <h1>MediaDesk</h1>
          <p>本地优先的创作者工作台</p>
        </div>
      </div>
      <span className="shell-badge">桌面端</span>
    </header>
  );
}
