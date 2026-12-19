// Original, deterministic editorial SVG scenes for the first card page.
// Every colour comes from the active Studio theme via CSS classes; nothing
// here references remote assets, stock photos, scripts or external URLs.

import type { CardIllustrationKind } from "./card-illustration.ts";

const svg = (body: string): string =>
  `<svg viewBox="0 0 960 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;

const rain = (count: number): string =>
  Array.from({ length: count }, (_, index) => {
    const x = 34 + ((index * 131) % 900);
    const y = 28 + ((index * 67) % 330);
    const len = 26 + ((index * 13) % 34);
    return `<line x1="${x}" y1="${y}" x2="${x - 12}" y2="${y + len}" class="ci-s-bg" stroke-width="4" stroke-opacity=".62"/>`;
  }).join("");

const tree = (x: number, y: number, scale: number, tone: string): string =>
  `<g transform="translate(${x} ${y}) scale(${scale})"><rect x="-5" y="0" width="10" height="92" rx="5" class="ci-fg" fill-opacity=".42"/><circle cx="0" cy="-34" r="42" class="${tone}" fill-opacity=".46"/><circle cx="-31" cy="-8" r="29" class="${tone}" fill-opacity=".34"/><circle cx="30" cy="-10" r="32" class="${tone}" fill-opacity=".4"/><circle cx="12" cy="-62" r="25" class="${tone}" fill-opacity=".28"/></g>`;

const cloud = (x: number, y: number, scale: number, tone: string, opacity: number): string =>
  `<g transform="translate(${x} ${y}) scale(${scale})" class="${tone}" fill-opacity="${opacity}"><ellipse cx="0" cy="0" rx="74" ry="30"/><ellipse cx="58" cy="-10" rx="58" ry="36"/><ellipse cx="-58" cy="6" rx="44" ry="24"/><rect x="-78" y="4" width="200" height="28" rx="14"/></g>`;

const sparkle = (x: number, y: number, size: number, tone: string, opacity: number): string =>
  `<path class="${tone}" fill-opacity="${opacity}" d="M${x} ${y - size} Q${x + size * 0.2} ${y - size * 0.2} ${x + size} ${y} Q${x + size * 0.2} ${y + size * 0.2} ${x} ${y + size} Q${x - size * 0.2} ${y + size * 0.2} ${x - size} ${y} Q${x - size * 0.2} ${y - size * 0.2} ${x} ${y - size}Z"/>`;

const parkWalking = (): string => {
  const leaves = [
    [120, 210, 16], [196, 292, 12], [858, 246, 14], [760, 330, 11],
    [96, 360, 13], [842, 420, 15], [300, 180, 10], [714, 190, 9],
  ].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r! * 0.5}" transform="rotate(-28 ${x} ${y})" class="ci-accent" fill-opacity=".45"/>`).join("");
  const birds = [
    "M128 112 q16 -15 32 0 q16 -15 32 0", "M242 74 q12 -11 24 0 q12 -11 24 0",
    "M668 92 q10 -9 20 0 q10 -9 20 0",
  ].map((d) => `<path d="${d}" fill="none" class="ci-s-fg" stroke-width="4" stroke-opacity=".5"/>`).join("");
  return [
    '<rect width="960" height="560" class="ci-quote"/>',
    '<circle cx="786" cy="126" r="128" class="ci-accent" fill-opacity=".12"/>',
    '<circle cx="786" cy="126" r="82" class="ci-accent" fill-opacity=".88"/>',
    '<circle cx="786" cy="126" r="108" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".32" stroke-dasharray="4 16"/>',
    birds,
    '<path d="M0 322 C170 246 322 292 478 262 C638 232 792 276 960 246 L960 560 L0 560Z" class="ci-muted" fill-opacity=".13"/>',
    '<path d="M0 382 C196 326 358 360 540 332 C704 306 842 342 960 322 L960 560 L0 560Z" class="ci-muted" fill-opacity=".2"/>',
    '<path d="M0 470 C230 430 470 444 720 414 C820 402 900 404 960 398 L960 560 L0 560Z" class="ci-accent" fill-opacity=".14"/>',
    tree(122, 420, 1.24, "ci-muted"), tree(236, 368, 0.78, "ci-accent"), tree(864, 398, 1.12, "ci-muted"), tree(726, 356, 0.68, "ci-accent"),
    '<path d="M330 560 C364 464 430 414 492 360 C526 330 556 310 570 298 L606 302 C586 322 556 348 524 384 C462 450 422 500 408 560Z" class="ci-bg"/>',
    '<path d="M330 560 C364 464 430 414 492 360" fill="none" class="ci-s-rule" stroke-width="4" stroke-dasharray="2 20"/>',
    '<path d="M408 560 C422 500 462 450 524 384" fill="none" class="ci-s-rule" stroke-width="4" stroke-dasharray="2 20"/>',
    '<ellipse cx="510" cy="452" rx="82" ry="12" class="ci-fg" fill-opacity=".1"/>',
    // walking figure
    '<circle cx="516" cy="330" r="17" class="ci-accent"/>',
    '<path d="M512 350 C500 380 496 406 502 436" fill="none" class="ci-s-fg" stroke-width="18"/>',
    '<path d="M512 354 L552 384" fill="none" class="ci-s-accent" stroke-width="11"/>',
    '<path d="M536 350 C552 352 558 366 546 376 L522 386 L508 372Z" class="ci-accent"/>',
    '<path d="M502 436 L470 482 M504 438 L546 478" fill="none" class="ci-s-fg" stroke-width="12"/>',
    '<path d="M466 486 l-16 5 M544 482 l18 6" fill="none" class="ci-s-fg" stroke-width="9"/>',
    '<path d="M492 356 C476 374 472 396 476 416" fill="none" class="ci-s-fg" stroke-width="9"/>',
    // foreground bench + lamp + tufts
    '<g transform="translate(744 430)"><rect x="0" y="0" width="132" height="16" rx="8" class="ci-fg" fill-opacity=".7"/><rect x="8" y="20" width="116" height="12" rx="6" class="ci-fg" fill-opacity=".45"/><rect x="16" y="36" width="10" height="46" rx="5" class="ci-fg" fill-opacity=".5"/><rect x="106" y="36" width="10" height="46" rx="5" class="ci-fg" fill-opacity=".5"/></g>',
    '<g transform="translate(82 286)"><rect x="-4" y="0" width="8" height="204" rx="4" class="ci-fg" fill-opacity=".5"/><circle cx="0" cy="-4" r="20" class="ci-accent" fill-opacity=".85"/><circle cx="0" cy="-4" r="34" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".28"/></g>',
    '<path d="M20 546 q18 -26 36 0 M46 546 q14 -20 28 0 M840 548 q16 -24 32 0 M876 548 q12 -18 24 0" fill="none" class="ci-s-muted" stroke-width="5" stroke-opacity=".45"/>',
    leaves,
    '<path d="M618 170 q18 10 36 0 M654 154 q14 9 28 0" fill="none" class="ci-s-fg" stroke-width="4" stroke-opacity=".4"/>',
  ].join("");
};

const rainyCycling = (): string => {
  const puddles = [
    '<ellipse cx="198" cy="492" rx="88" ry="16" class="ci-accent" fill-opacity=".24"/><ellipse cx="198" cy="492" rx="54" ry="8" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".4"/>',
    '<ellipse cx="804" cy="456" rx="72" ry="13" class="ci-accent" fill-opacity=".2"/><ellipse cx="804" cy="456" rx="40" ry="6" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".36"/>',
    '<ellipse cx="330" cy="540" rx="104" ry="12" class="ci-accent" fill-opacity=".18"/>',
  ].join("");
  return [
    '<rect width="960" height="560" class="ci-quote"/>',
    '<circle cx="156" cy="128" r="150" class="ci-accent" fill-opacity=".1"/>',
    '<circle cx="156" cy="128" r="74" class="ci-accent" fill-opacity=".16"/>',
    cloud(742, 112, 1.12, "ci-bg", 0.88), cloud(560, 84, 0.72, "ci-muted", 0.16), cloud(206, 126, 0.86, "ci-muted", 0.2),
    rain(30),
    '<path d="M0 420 C220 388 420 404 640 386 C780 374 880 380 960 370 L960 560 L0 560Z" class="ci-fg" fill-opacity=".1"/>',
    '<path d="M0 468 C220 440 460 452 700 430 C820 420 900 422 960 416 L960 560 L0 560Z" class="ci-bg" fill-opacity=".7"/>',
    '<path d="M50 520 C260 492 520 502 900 464" fill="none" class="ci-s-rule" stroke-width="5" stroke-dasharray="34 28"/>',
    '<g transform="translate(66 342)"><rect x="-4" y="0" width="8" height="150" rx="4" class="ci-fg" fill-opacity=".45"/><circle cx="0" cy="-4" r="18" class="ci-accent" fill-opacity=".9"/><circle cx="0" cy="-4" r="46" class="ci-accent" fill-opacity=".12"/></g>',
    tree(884, 360, 0.82, "ci-muted"), tree(822, 392, 0.56, "ci-muted"),
    puddles,
    // bicycle: wheels + frame
    '<circle cx="420" cy="420" r="78" fill="none" class="ci-s-fg" stroke-width="14"/>',
    '<circle cx="674" cy="420" r="78" fill="none" class="ci-s-fg" stroke-width="14"/>',
    '<circle cx="420" cy="420" r="54" fill="none" class="ci-s-accent" stroke-width="5" stroke-opacity=".55"/>',
    '<circle cx="674" cy="420" r="54" fill="none" class="ci-s-accent" stroke-width="5" stroke-opacity=".55"/>',
    '<g fill="none" class="ci-s-muted" stroke-width="4" stroke-opacity=".55"><path d="M420 420 L420 350 M420 420 L480 420 M420 420 L392 472"/><path d="M674 420 L674 350 M674 420 L614 420 M674 420 L702 472"/></g>',
    '<path d="M420 420 L512 336 L604 420 Z M512 336 L644 342 L604 420 M644 342 L600 292 L668 288" fill="none" class="ci-s-accent" stroke-width="11"/>',
    '<path d="M512 336 L500 318 L546 310" fill="none" class="ci-s-fg" stroke-width="10"/>',
    '<circle cx="512" cy="420" r="24" fill="none" class="ci-s-fg" stroke-width="8"/><path d="M512 420 L542 438" fill="none" class="ci-s-fg" stroke-width="9"/>',
    // rider leaning into the rain
    '<path d="M494 322 C512 280 548 254 588 242 L612 268 C576 286 548 314 532 350 Z" class="ci-fg"/>',
    '<path d="M520 316 C558 280 606 252 648 250 C622 288 588 316 544 342 Z" class="ci-accent" fill-opacity=".82"/>',
    '<circle cx="620" cy="232" r="29" class="ci-fg"/><path d="M590 226 C594 200 634 194 652 216 C634 212 612 214 590 226Z" class="ci-accent"/>',
    '<path d="M646 238 C662 248 664 264 652 274 L632 262Z" class="ci-bg" fill-opacity=".88"/>',
    '<path d="M596 262 L660 300" fill="none" class="ci-s-fg" stroke-width="12"/>',
    '<path d="M508 338 L536 398 L512 430" fill="none" class="ci-s-fg" stroke-width="13"/>',
    '<path d="M548 320 L580 392 L604 420" fill="none" class="ci-s-fg" stroke-width="13"/>',
    '<path d="M538 404 l-32 8 M604 424 l30 3" fill="none" class="ci-s-fg" stroke-width="10"/>',
    '<path d="M470 372 C454 380 450 396 458 410 C472 400 476 386 470 372Z" class="ci-accent" fill-opacity=".7"/>',
    // splash + rain accents
    '<path d="M340 462 q20 -20 40 0 q18 -18 36 0 M724 470 q18 -18 36 0 q16 -16 32 0" fill="none" class="ci-s-accent" stroke-width="5" stroke-opacity=".7"/>',
    '<path d="M332 426 q-16 -10 -24 -26 M760 420 q16 -10 24 -24" fill="none" class="ci-s-accent" stroke-width="4" stroke-opacity=".55"/>',
    '<path d="M852 470 q0 -28 22 -44 M876 474 q10 -22 28 -30" fill="none" class="ci-s-accent" stroke-width="4" stroke-opacity=".45"/>',
  ].join("");
};

const skydiving = (): string => {
  const panels = [
    'M286 178 C292 106 332 62 396 42 L420 96 C374 110 340 140 330 182 Z',
    'M330 182 C340 140 374 110 420 96 L444 46 C400 50 356 66 324 96 Z',
    'M444 46 C474 40 512 40 542 46 L540 104 C516 96 490 94 464 98 Z',
    'M542 46 C604 58 650 98 672 178 L626 182 C618 138 586 106 540 104 Z',
    'M420 96 L444 46 L464 98 C450 96 434 96 420 96Z',
    'M540 104 L542 46 C568 52 590 64 610 82 L626 182 C618 138 586 106 540 104Z',
  ];
  const canopy = panels.map((d, i) => `<path d="${d}" class="${["ci-accent", "ci-fg", "ci-bg", "ci-accent", "ci-fg", "ci-muted"][i]}" fill-opacity="${[0.92, 0.86, 0.92, 0.9, 0.8, 0.38][i]}"/>`).join("");
  const lines = ["M286 178 L462 300", "M330 182 L468 306", "M420 184 L476 310", "M672 178 L506 300", "M626 182 L500 304", "M540 184 L492 310"]
    .map((d) => `<path d="${d}" fill="none" class="ci-s-muted" stroke-width="3" stroke-opacity=".72"/>`).join("");
  const clouds = [
    cloud(168, 470, 1.2, "ci-bg", 0.95), cloud(806, 430, 1.02, "ci-bg", 0.9),
    cloud(456, 520, 1.28, "ci-bg", 0.88), cloud(322, 236, 0.66, "ci-muted", 0.18),
    cloud(728, 236, 0.54, "ci-muted", 0.16),
  ].join("");
  const wind = [
    "M60 126 C140 106 216 112 286 92", "M74 166 C142 148 190 150 240 136",
    "M692 76 C756 62 824 70 902 56", "M728 112 C780 102 842 106 884 96",
  ].map((d) => `<path d="${d}" fill="none" class="ci-s-fg" stroke-width="4" stroke-opacity=".35"/>`).join("");
  return [
    '<rect width="960" height="560" class="ci-quote"/>',
    '<circle cx="126" cy="112" r="136" class="ci-accent" fill-opacity=".11"/>',
    '<circle cx="126" cy="112" r="70" class="ci-accent" fill-opacity=".82"/>',
    '<circle cx="126" cy="112" r="98" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".35" stroke-dasharray="3 15"/>',
    '<path d="M0 512 C230 474 440 492 660 468 C790 454 882 458 960 448 L960 560 L0 560Z" class="ci-muted" fill-opacity=".18"/>',
    canopy, lines,
    // main skydiver, rising diagonal
    '<g transform="translate(482 342) rotate(16)">',
    '<path d="M-24 -18 C-10 -38 28 -36 40 -12 L58 56 C62 76 54 90 38 96 L-12 102 C-28 104 -40 88 -38 68 Z" class="ci-fg"/>',
    '<path d="M-18 2 C2 -8 24 -2 34 14 L44 56 C28 58 10 54 -2 44Z" class="ci-accent" fill-opacity=".85"/>',
    '<circle cx="-8" cy="-64" r="27" class="ci-fg"/>',
    '<path d="M-34 -72 C-26 -100 14 -104 34 -78 C14 -84 -10 -82 -34 -72Z" class="ci-accent"/>',
    '<path d="M-30 -64 L16 -58" fill="none" class="ci-s-bg" stroke-width="8" stroke-opacity=".85"/>',
    '<path d="M10 -28 C38 -44 74 -40 98 -20 L92 -4 C66 -20 38 -20 16 -6Z" class="ci-fg"/>',
    '<path d="M-22 -22 C-52 -18 -82 0 -104 24 L-90 36 C-68 12 -42 -2 -16 -4Z" class="ci-fg"/>',
    '<path d="M-22 82 L-40 132 L-20 140 L8 96Z" class="ci-fg"/>',
    '<path d="M32 96 L60 142 L78 132 L52 86Z" class="ci-fg"/>',
    '<path d="M-46 138 l-22 8 M76 140 l22 8" fill="none" class="ci-s-accent" stroke-width="10"/>',
    '<rect x="-46" y="-18" width="34" height="54" rx="12" class="ci-bg" fill-opacity=".9"/>',
    '<path d="M-36 26 L-22 26" fill="none" class="ci-s-accent" stroke-width="5"/>',
    '</g>',
    // distant freefaller
    '<g transform="translate(806 192) rotate(-18)"><path d="M-18 0 C-10 -16 12 -18 22 -4 L28 44 C28 56 18 62 6 62 L-10 60 C-20 58 -24 48 -22 40Z" class="ci-muted" fill-opacity=".55"/><circle cx="-2" cy="-26" r="15" class="ci-accent" fill-opacity=".8"/><path d="M18 2 C40 -4 54 6 66 20 M-18 4 C-38 2 -54 10 -68 22 M-10 54 L-22 84 M14 56 L28 84" fill="none" class="ci-s-muted" stroke-width="6" stroke-opacity=".6"/></g>',
    wind,
    clouds,
    sparkle(700, 300, 12, "ci-accent", 0.5), sparkle(238, 332, 9, "ci-accent", 0.45), sparkle(832, 96, 8, "ci-bg", 0.8),
    '<path d="M166 318 q16 -14 32 0 q16 -14 32 0 M792 176 q12 -10 24 0 q12 -10 24 0" fill="none" class="ci-s-fg" stroke-width="4" stroke-opacity=".4"/>',
  ].join("");
};

const tech = (): string => {
  const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${80 + i * 100} 0 V560 M0 ${70 + i * 56} H960" fill="none" class="ci-s-rule" stroke-width="2" stroke-opacity=".5"/>`).join("");
  const codeLines = [
    [0, 0, 186, 14, "ci-accent", 0.85], [0, 34, 118, 12, "ci-muted", 0.55], [30, 64, 162, 12, "ci-fg", 0.45],
    [30, 94, 96, 12, "ci-muted", 0.5], [0, 126, 204, 12, "ci-fg", 0.35], [30, 156, 144, 12, "ci-accent", 0.55],
    [0, 188, 112, 12, "ci-muted", 0.45],
  ].map(([x, y, w, h, tone, op]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Number(h) / 2}" class="${tone}" fill-opacity="${op}"/>`).join("");
  const bars = [62, 98, 78, 126, 108, 148].map((h, i) => `<rect x="${i * 34}" y="${174 - h}" width="20" height="${h}" rx="8" class="${i === 4 ? "ci-accent" : "ci-muted"}" fill-opacity="${i === 4 ? 0.9 : 0.42}"/>`).join("");
  const nodes = [[720, 110], [818, 154], [872, 264], [744, 322], [650, 276]];
  const wires = nodes.slice(1).map(([x, y]) => `<path d="M720 110 L${x} ${y}" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".45"/>`).join("");
  const dots = nodes.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i === 0 ? 15 : 10}" class="${i % 2 === 0 ? "ci-accent" : "ci-fg"}" fill-opacity="${i === 0 ? 0.95 : 0.6}"/>`).join("");
  return [
    '<rect width="960" height="560" class="ci-quote"/>',
    grid,
    '<circle cx="146" cy="104" r="126" class="ci-accent" fill-opacity=".1"/>',
    '<circle cx="146" cy="104" r="88" fill="none" class="ci-s-accent" stroke-width="4" stroke-opacity=".35" stroke-dasharray="5 15"/>',
    '<circle cx="146" cy="104" r="54" class="ci-accent" fill-opacity=".24"/>',
    // main editor window
    '<g transform="translate(112 104)"><rect x="0" y="0" width="486" height="326" rx="30" class="ci-bg"/><rect x="0" y="0" width="486" height="326" rx="30" fill="none" class="ci-s-rule" stroke-width="3"/>',
    '<rect x="0" y="0" width="486" height="58" rx="30" class="ci-code"/><circle cx="32" cy="30" r="7" class="ci-accent"/><circle cx="56" cy="30" r="7" class="ci-muted" fill-opacity=".5"/><circle cx="80" cy="30" r="7" class="ci-rule"/>',
    `<g transform="translate(36 88)">${codeLines}</g>`,
    `<g transform="translate(322 106)">${bars}</g>`,
    '<rect x="36" y="272" width="190" height="16" rx="8" class="ci-rule" fill-opacity=".7"/><rect x="246" y="272" width="94" height="16" rx="8" class="ci-accent" fill-opacity=".75"/>',
    '</g>',
    // floating terminal / panel
    '<g transform="translate(438 260) rotate(-4)"><rect x="0" y="0" width="336" height="214" rx="26" class="ci-bg"/><rect x="0" y="0" width="336" height="214" rx="26" fill="none" class="ci-s-rule" stroke-width="3"/>',
    '<rect x="24" y="26" width="152" height="14" rx="7" class="ci-muted" fill-opacity=".55"/><rect x="24" y="58" width="228" height="12" rx="6" class="ci-fg" fill-opacity=".35"/><rect x="24" y="88" width="188" height="12" rx="6" class="ci-fg" fill-opacity=".28"/>',
    '<rect x="24" y="118" width="256" height="12" rx="6" class="ci-accent" fill-opacity=".7"/><rect x="24" y="148" width="142" height="12" rx="6" class="ci-muted" fill-opacity=".4"/>',
    '<rect x="24" y="176" width="62" height="14" rx="7" class="ci-accent" fill-opacity=".9"/><circle cx="292" cy="184" r="12" class="ci-accent" fill-opacity=".35"/></g>',
    // chip and network
    '<g transform="translate(742 86) rotate(8)"><rect x="0" y="0" width="96" height="96" rx="20" class="ci-fg" fill-opacity=".88"/><rect x="20" y="20" width="56" height="56" rx="10" fill="none" class="ci-s-bg" stroke-width="4" stroke-opacity=".85"/><circle cx="48" cy="48" r="9" class="ci-accent"/>',
    '<g fill="none" class="ci-s-fg" stroke-width="5" stroke-opacity=".8"><path d="M22 -12 V0 M48 -12 V0 M74 -12 V0 M22 96 V108 M48 96 V108 M74 96 V108 M-12 24 H0 M-12 48 H0 M-12 72 H0 M96 24 H108 M96 48 H108 M96 72 H108"/></g></g>',
    wires, dots, `<circle cx="720" cy="110" r="30" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".4"/>`,
    sparkle(654, 92, 11, "ci-accent", 0.6), sparkle(880, 394, 14, "ci-accent", 0.4), sparkle(92, 436, 12, "ci-muted", 0.4),
    '<path d="M92 472 h108 M92 492 h68" fill="none" class="ci-s-rule" stroke-width="6"/>',
  ].join("");
};

const generic = (): string => {
  const dots = Array.from({ length: 12 }, (_, i) => `<circle cx="${92 + (i % 4) * 26}" cy="${420 + Math.floor(i / 4) * 26}" r="5" class="ci-muted" fill-opacity=".35"/>`).join("");
  return [
    '<rect width="960" height="560" class="ci-quote"/>',
    '<path d="M84 520 V292 A206 206 0 0 1 496 292 V520Z" class="ci-muted" fill-opacity=".14"/>',
    '<path d="M146 520 V310 A144 144 0 0 1 434 310 V520Z" class="ci-accent" fill-opacity=".14"/>',
    '<circle cx="760" cy="146" r="116" class="ci-accent" fill-opacity=".13"/>',
    '<circle cx="760" cy="146" r="68" class="ci-accent" fill-opacity=".86"/>',
    '<circle cx="760" cy="146" r="92" fill="none" class="ci-s-accent" stroke-width="3" stroke-opacity=".34" stroke-dasharray="3 14"/>',
    // paper sheet still-life
    '<g transform="translate(360 170) rotate(-5)"><rect x="0" y="0" width="320" height="320" rx="20" class="ci-bg"/><rect x="0" y="0" width="320" height="320" rx="20" fill="none" class="ci-s-rule" stroke-width="3"/><rect x="38" y="44" width="168" height="18" rx="9" class="ci-fg" fill-opacity=".72"/><rect x="38" y="86" width="228" height="12" rx="6" class="ci-muted" fill-opacity=".44"/><rect x="38" y="116" width="196" height="12" rx="6" class="ci-muted" fill-opacity=".36"/><rect x="38" y="146" width="212" height="12" rx="6" class="ci-fg" fill-opacity=".26"/><rect x="38" y="196" width="92" height="14" rx="7" class="ci-accent" fill-opacity=".82"/><path d="M38 248 h182 M38 276 h132" fill="none" class="ci-s-rule" stroke-width="5"/></g>',
    // botanical sprig
    '<path d="M672 488 C702 380 736 300 806 232" fill="none" class="ci-s-fg" stroke-width="6" stroke-opacity=".55"/>',
    '<g class="ci-accent"><ellipse cx="704" cy="402" rx="42" ry="18" transform="rotate(-38 704 402)" fill-opacity=".7"/><ellipse cx="760" cy="332" rx="40" ry="17" transform="rotate(-52 760 332)" fill-opacity=".62"/><ellipse cx="792" cy="272" rx="34" ry="14" transform="rotate(-64 792 272)" fill-opacity=".78"/><ellipse cx="742" cy="428" rx="34" ry="14" transform="rotate(18 742 428)" fill-opacity=".44"/></g>',
    // flowing bands
    '<path d="M0 500 C170 460 318 516 492 488 C654 462 790 506 960 470 L960 560 L0 560Z" class="ci-accent" fill-opacity=".2"/>',
    '<path d="M0 530 C190 506 350 548 520 522 C690 496 820 536 960 512 L960 560 L0 560Z" class="ci-fg" fill-opacity=".12"/>',
    '<path d="M84 464 C152 446 220 456 286 438" fill="none" class="ci-s-accent" stroke-width="5" stroke-opacity=".5"/>',
    dots,
    sparkle(640, 108, 14, "ci-accent", 0.55), sparkle(858, 402, 11, "ci-fg", 0.35), sparkle(112, 176, 10, "ci-muted", 0.4),
    '<circle cx="864" cy="334" r="16" fill="none" class="ci-s-fg" stroke-width="4" stroke-opacity=".35"/>',
    '<circle cx="608" cy="64" r="8" class="ci-muted" fill-opacity=".4"/>',
  ].join("");
};

const CARD_ILLUSTRATION_ART: Record<CardIllustrationKind, string> = {
  "park-walking": parkWalking(),
  "rainy-cycling": rainyCycling(),
  skydiving: skydiving(),
  tech: tech(),
  generic: generic(),
};

export function renderCardIllustrationSvg(kind: CardIllustrationKind): string {
  return svg(CARD_ILLUSTRATION_ART[kind]);
}
