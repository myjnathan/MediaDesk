import { useStudioStore, type StudioTheme } from "./studio-store.ts";

const THEMES: ReadonlyArray<{ id: StudioTheme; label: string }> = [
  { id: "apple", label: "Apple" },
  { id: "paper", label: "Paper" },
  { id: "ink", label: "Ink" },
];

export function StudioAppearancePanel() {
  const theme = useStudioStore((state) => state.theme);
  const setTheme = useStudioStore((state) => state.setTheme);
  const partnerName = useStudioStore((state) => state.partnerName);
  const setPartnerName = useStudioStore((state) => state.setPartnerName);
  const partnerSize = useStudioStore((state) => state.partnerSize);
  const setPartnerSize = useStudioStore((state) => state.setPartnerSize);

  return (
    <section className="md-appearance" id="studio-appearance-panel">
      <h2>外观</h2>
      <p>调整 Studio 主题与伙伴形象。更换外观不会改变当前身份、作品或许可。</p>
      <div className="md-appearance-row">
        <strong>Studio 主题</strong>
        <div className="md-appearance-themes" role="group" aria-label="Studio 主题">
          {THEMES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={theme === option.id}
              onClick={() => setTheme(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <label className="md-appearance-row">
        <strong>伙伴名称</strong>
        <input
          aria-label="伙伴名称"
          maxLength={24}
          value={partnerName}
          onChange={(event) => setPartnerName(event.target.value)}
        />
      </label>
      <label className="md-appearance-row">
        <strong>形象大小</strong>
        <input
          aria-label="伙伴形象大小"
          type="range"
          min={0.7}
          max={1.25}
          step={0.05}
          value={partnerSize}
          onChange={(event) => setPartnerSize(Number(event.target.value))}
        />
      </label>
      <p className={"md-appearance-sample studio-theme-" + theme}>
        当前预览：{partnerName} · 大小 {Math.round(partnerSize * 100)}%
      </p>
    </section>
  );
}
