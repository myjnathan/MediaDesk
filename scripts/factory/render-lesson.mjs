const HEX = /^#[0-9a-fA-F]{6}$/;
const CJK = /[\u3400-\u9fff]/;
const FONT = "'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC','Source Han Sans SC',sans-serif";

function fail(message) {
  throw new Error(message);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function checkCoord(value) {
  if (!isFiniteNumber(value) || value < 0 || value > 1000) {
    fail("coordinate must be a finite number between 0 and 1000");
  }
  return value;
}

function checkColor(value) {
  if (typeof value !== "string" || !HEX.test(value)) {
    fail("color must be a 6-digit hex value with #");
  }
  return value;
}

function requireText(value, min, max, label) {
  if (typeof value !== "string") fail(label + " must be a string");
  value = value.trim();
  if ([...value].some(c => c.codePointAt(0) < 32 || [127, 8232, 8233].includes(c.codePointAt(0)))) fail(label + " must be single line");
  if (!value.trim()) fail(label + " must not be blank");
  const length = Array.from(value).length;
  if (length < min || length > max) {
    fail(label + " length must be " + min + " to " + max);
  }
  if (!CJK.test(value)) fail(label + " must contain Chinese characters");
  return value;
}

function validateLayer(layer) {
  if (!Array.isArray(layer)) fail("layer must be an array");
  const tag = layer[0];

  if (tag === "r") {
    if (layer.length !== 6) fail("rectangle layer requires 6 items");
    checkColor(layer[1]);
    const x = checkCoord(layer[2]);
    const y = checkCoord(layer[3]);
    const w = checkCoord(layer[4]);
    const h = checkCoord(layer[5]);
    if (!(w > 0 && h > 0)) fail("rectangle width and height must be positive");
    if (x + w > 1000 || y + h > 1000) fail("rectangle exceeds canvas bounds");
    return layer;
  }

  if (tag === "c") {
    if (layer.length !== 5) fail("circle layer requires 5 items");
    checkColor(layer[1]);
    const cx = checkCoord(layer[2]);
    const cy = checkCoord(layer[3]);
    const r = checkCoord(layer[4]);
    if (!(r > 0)) fail("circle radius must be positive");
    if (cx - r < 0 || cx + r > 1000 || cy - r < 0 || cy + r > 1000) {
      fail("circle exceeds canvas bounds");
    }
    return layer;
  }

  if (tag === "p") {
    if (layer.length > 66 || layer.length < 8 || (layer.length - 2) % 2 !== 0) {
      fail("polygon layer requires at least 3 coordinate pairs");
    }
    checkColor(layer[1]);
    let area = 0;
    for (let i = 2; i < layer.length; i += 2) {
      const j = i + 2 === layer.length ? 2 : i + 2;
      area += checkCoord(layer[i]) * checkCoord(layer[j + 1]) - checkCoord(layer[i + 1]) * checkCoord(layer[j]);
    }
    if (!area) fail("degenerate polygon");
    return layer;
  }

  if (tag === "l") {
    if (layer.length !== 8) fail("line layer requires 8 items");
    checkColor(layer[1]);
    checkCoord(layer[2]);
    checkCoord(layer[3]);
    checkCoord(layer[4]);
    checkCoord(layer[5]);
    if (layer[2] === layer[4] && layer[3] === layer[5]) fail("zero-length line");
    if (layer[6] > 80 || layer[7] > 1000 || (layer[7] > 0 && layer[7] < 2)) fail("line style outside limits");
    if (!isFiniteNumber(layer[6]) || layer[6] <= 0) {
      fail("line width must be positive");
    }
    if (!isFiniteNumber(layer[7]) || layer[7] < 0) {
      fail("line dash gap must be non-negative");
    }
    return layer;
  }

  fail("unsupported layer type");
}

function formatNumber(value) {
  return Object.is(value, -0) ? "0" : String(value);
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, function (ch) {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&apos;";
  });
}

function renderLayer(layer) {
  const tag = layer[0];

  if (tag === "r") {
    return '<rect x="' + formatNumber(layer[2]) + '" y="' + formatNumber(layer[3]) +
      '" width="' + formatNumber(layer[4]) + '" height="' + formatNumber(layer[5]) +
      '" fill="' + layer[1] + '"/>';
  }

  if (tag === "c") {
    return '<circle cx="' + formatNumber(layer[2]) + '" cy="' + formatNumber(layer[3]) +
      '" r="' + formatNumber(layer[4]) + '" fill="' + layer[1] + '"/>';
  }

  if (tag === "p") {
    const points = [];
    for (let i = 2; i < layer.length; i += 2) {
      points.push(formatNumber(layer[i]) + "," + formatNumber(layer[i + 1]));
    }
    return '<polygon points="' + points.join(" ") + '" fill="' + layer[1] + '"/>';
  }

  const dash = layer[7] > 0
    ? ' stroke-dasharray="' + formatNumber(layer[7]) + " " + formatNumber(layer[7]) + '"'
    : "";
  return '<line x1="' + formatNumber(layer[2]) + '" y1="' + formatNumber(layer[3]) +
    '" x2="' + formatNumber(layer[4]) + '" y2="' + formatNumber(layer[5]) +
    '" stroke="' + layer[1] + '" stroke-width="' + formatNumber(layer[6]) +
    '" stroke-linecap="round"' + dash + "/>";
}

function renderPage(page, index, total) {
  const pageNumber = String(index + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0");
  const artwork = page.layers.map(renderLayer).join("");

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">',
    '<rect width="1080" height="1440" fill="#f6f1e5"/>',
    '<text x="60" y="92" font-family="Helvetica,Arial,sans-serif" font-size="22" letter-spacing="4" fill="#8b7f6a">VISUAL LESSON</text>',
    '<text x="1020" y="92" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="24" letter-spacing="2" fill="#4c4438">' + pageNumber + "</text>",
    '<text x="60" y="188" font-family="' + FONT + '" font-size="64" font-weight="700" fill="#2a251f">' + escapeXml(page.title) + "</text>",
    '<svg x="60" y="220" width="960" height="960" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">' + artwork + "</svg>",
    '<text x="60" y="1290" font-family="' + FONT + '" font-size="40" font-weight="500" fill="#2a251f">' + escapeXml(page.caption) + "</text>",
    '<line x1="60" y1="1372" x2="1020" y2="1372" stroke="#c9c0ad" stroke-width="2"/>',
    "</svg>"
  ].join("");
}

export function renderLesson(pages) {
  if (!Array.isArray(pages) || pages.length !== 4) {
    fail("pages must be an array with exactly 4 items");
  }

  const normalized = [];
  const signatures = new Set();
  let totalTextLength = 0;

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    if (page === null || typeof page !== "object" || Array.isArray(page)) {
      fail("each page must be an object");
    }

    const title = requireText(page.title, 2, 11, "title");
    const caption = requireText(page.caption, 8, 23, "caption");
    totalTextLength += Array.from(caption).length;
    if (totalTextLength > 180) fail("total text length must not exceed 180");

    if (!Array.isArray(page.layers)) fail("layers must be an array");
    if (page.layers.length < 6 || page.layers.length > 18) {
      fail("layers must contain 6 to 18 items");
    }

    const layers = page.layers.map(validateLayer);
    const first = layers[0];
    if (!(first[0] === "r" && first[2] === 0 && first[3] === 0 && first[4] === 1000 && first[5] === 1000)) {
      fail("first layer must be a rectangle filling the full canvas");
    }

    const background = layers.findLastIndex(l => l[0] === "r" && l[2] === 0 && l[3] === 0 && l[4] === 1000 && l[5] === 1000);
    const visible = layers.slice(background);
    if (visible.every(l => l[1].toLowerCase() === visible[0][1].toLowerCase())) fail("blank canvas");
    const signature = JSON.stringify(visible).toLowerCase();
    if (signatures.has(signature)) fail("each page image must be distinct");
    signatures.add(signature);

    normalized.push({ title: title, caption: caption, layers: layers });
  }

  return normalized.map(function (page, index) {
    return renderPage(page, index, normalized.length);
  });
}
