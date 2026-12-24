export interface CoverPresetInput {
  readonly title: string;
  readonly subtitle?: string;
  readonly badge?: string;
  readonly theme?: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

/** Local, deterministic cover artwork. Text is escaped; no external asset or network is used. */
export function coverPresetDocument(input: CoverPresetInput): string {
  const title = escapeHtml(input.title);
  const subtitle = escapeHtml(input.subtitle?.trim() || "从工业时代出发，走向人机共生的新故事");
  const badge = escapeHtml(input.badge?.trim() || "MEDIADESK · VISUAL STORY");
  const light = input.theme === "light-editorial";
  const c = light
    ? { bg0: "#f7f1e6", bg1: "#e3edf5", ink: "#17324d", sub: "#315b78", accent: "#096bcf", warm: "#e98435", grid: "#17324d", arm: "#17324d", arm2: "#0a87c9", panel: "#ffffff" }
    : { bg0: "#070d1d", bg1: "#102d4d", ink: "#f4f8ff", sub: "#a9d9f5", accent: "#37d7ff", warm: "#ffb454", grid: "#58c9ef", arm: "#dbe9f5", arm2: "#ffb454", panel: "#0d1a2d" };
  const size = Array.from(input.title).length > 15 ? 74 : 96;
  return `<style>
    html,body{margin:0;width:100%;height:100%;overflow:hidden;background:${c.bg0}}
    svg{display:block;width:100%;height:100%;font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
  </style>
  <svg viewBox="0 0 1200 720" role="img" aria-label="${title}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c.bg0}"/><stop offset=".62" stop-color="${c.bg1}"/><stop offset="1" stop-color="${c.bg0}"/></linearGradient>
      <linearGradient id="title" x1="0" y1="0" x2="1" y2="0"><stop stop-color="${c.ink}"/><stop offset="1" stop-color="${light ? c.accent : "#8be6ff"}"/></linearGradient>
      <linearGradient id="arm" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c.arm}"/><stop offset="1" stop-color="${c.arm2}"/></linearGradient>
      <radialGradient id="halo"><stop stop-color="${c.accent}" stop-opacity=".32"/><stop offset="1" stop-color="${c.accent}" stop-opacity="0"/></radialGradient>
      <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="${c.grid}" stroke-opacity=".13" stroke-width="1"/></pattern>
      <filter id="glow"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <rect width="1200" height="720" fill="url(#bg)"/><rect width="1200" height="720" fill="url(#grid)"/>
    <circle cx="1020" cy="330" r="360" fill="url(#halo)"/><circle cx="84" cy="640" r="300" fill="url(#halo)" opacity=".55"/>
    <g opacity=".5" fill="none" stroke="${c.grid}" stroke-width="1.5">
      <path d="M0 602H1200M0 638H1200M0 682H1200"/><path d="M720 720L840 602H1200M840 720L925 602H1200"/>
    </g>
    <rect x="82" y="74" width="${Math.max(220, Array.from(badge).length * 14 + 54)}" height="48" rx="24" fill="${c.accent}" fill-opacity=".13" stroke="${c.accent}" stroke-opacity=".55"/>
    <circle cx="108" cy="98" r="6" fill="${c.accent}"/><text x="125" y="105" font-size="21" font-weight="600" letter-spacing="2" fill="${c.accent}">${badge}</text>
    <text x="82" y="${size > 80 ? 248 : 238}" font-size="${size}" font-weight="800" letter-spacing="-2" fill="url(#title)">${title}</text>
    <text x="86" y="320" font-size="31" font-weight="500" fill="${c.sub}">${subtitle}</text>
    <rect x="86" y="361" width="66" height="5" rx="2.5" fill="${c.warm}"/>
    <text x="86" y="405" font-size="18" font-weight="600" letter-spacing="4.5" fill="${c.sub}" opacity=".8">IDEA → STORY → VISUAL</text>
    <g transform="translate(0 4)">
      <ellipse cx="912" cy="628" rx="175" ry="28" fill="${c.bg0}" opacity=".72"/>
      <path d="M810 610 L920 438 L1032 492 L1108 248" fill="none" stroke="url(#arm)" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M920 438 L1032 492 L1108 248" fill="none" stroke="${c.accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity=".65" transform="translate(-12 -13)"/>
      <path d="M1100 250 L1132 184 M1100 250 L1150 222" fill="none" stroke="${c.warm}" stroke-width="15" stroke-linecap="round"/>
      <circle cx="1108" cy="248" r="30" fill="${c.panel}" stroke="${c.warm}" stroke-width="12" filter="url(#glow)"/>
      <circle cx="1032" cy="492" r="36" fill="${c.panel}" stroke="${c.accent}" stroke-width="13"/>
      <circle cx="920" cy="438" r="40" fill="${c.panel}" stroke="${c.arm}" stroke-width="15"/><circle cx="920" cy="438" r="11" fill="${c.warm}"/>
      <rect x="760" y="589" width="210" height="45" rx="20" fill="${c.panel}" stroke="${c.accent}" stroke-opacity=".6" stroke-width="3"/>
      <circle cx="800" cy="612" r="8" fill="${c.warm}"/><circle cx="830" cy="612" r="8" fill="${c.accent}"/><text x="855" y="620" font-size="20" font-weight="600" fill="${c.ink}">CREATOR TOOL</text>
    </g>
    <g fill="${c.accent}"><circle cx="86" cy="671" r="5"/><circle cx="1080" cy="671" r="5"/></g>
    <text x="1118" y="679" text-anchor="end" font-size="19" letter-spacing="3" fill="${c.sub}" opacity=".8">MEDIADESK / STORY LAB</text>
  </svg>`;
}
