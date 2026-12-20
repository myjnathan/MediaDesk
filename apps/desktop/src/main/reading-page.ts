const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
}

const STYLE = `
:root{color-scheme:light dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:#f3f5f8;color:#1d1d1f;font:16px/1.85 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Hiragino Sans GB","Noto Sans SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.sheet{max-width:720px;margin:0 auto;padding:28px clamp(16px,5vw,44px) 48px}
.masthead{display:flex;align-items:center;gap:8px;margin:0 0 20px;font-size:13px;color:#6e6e73;letter-spacing:.02em}
.mark{width:10px;height:10px;border-radius:50%;background:#007aff;box-shadow:0 0 0 4px rgba(0,122,255,.14)}
.brand{font-weight:650;color:#1d1d1f}
.product{color:#6e6e73}
.badge{margin-left:auto;padding:2px 10px;border-radius:999px;background:#e7f1ff;color:#0062cc;font-size:12px;font-weight:600;white-space:nowrap}
.reading-path{background:#fff;border:1px solid #e1e6ee;border-radius:18px;padding:16px 18px 18px;margin:0 0 26px;box-shadow:0 8px 24px rgba(29,29,31,.05)}
.path-head{display:flex;align-items:baseline;justify-content:space-between;margin:0 0 12px}
.path-label{font-size:12px;font-weight:700;letter-spacing:.14em;color:#6e6e73}
.path-count{font-size:12px;color:#8e8e93;font-variant-numeric:tabular-nums}
.path-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.path-step{position:relative}
.path-step:not(:last-child)::after{content:"";position:absolute;left:13px;top:29px;bottom:-12px;width:2px;border-radius:2px;background:linear-gradient(#9cc9ff,#007aff)}
.path-step:not(:last-child)::before{content:"";position:absolute;left:10px;bottom:-4px;width:6px;height:6px;border-right:2px solid #4a9dff;border-bottom:2px solid #4a9dff;transform:rotate(45deg)}
.path-step a{display:flex;align-items:flex-start;gap:12px;color:#1d1d1f;text-decoration:none;padding:2px 4px 2px 0;line-height:1.55}
.path-step a:hover .step-title,.path-step a:focus-visible .step-title{color:#007aff}
.step-no{flex:0 0 28px;width:28px;height:28px;border-radius:50%;background:#007aff;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,122,255,.28);font-variant-numeric:tabular-nums}
.step-title{font-size:15px;font-weight:600;overflow-wrap:anywhere;padding-top:1px}
.reading{background:#fff;border:1px solid #e1e6ee;border-radius:18px;padding:clamp(20px,5vw,36px);box-shadow:0 8px 24px rgba(29,29,31,.05)}
.page{scroll-margin-top:20px}
.page+.page{margin-top:28px;padding-top:26px;border-top:1px solid #e8ecf2}
.page-no{display:inline-block;margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;color:#007aff}
.reading h1,.reading h2{margin:0 0 10px;font-weight:700;letter-spacing:-.01em;line-height:1.35;color:#1d1d1f;overflow-wrap:anywhere}
.reading h1{font-size:clamp(24px,4.6vw,32px)}
.reading h2{font-size:clamp(19px,3.2vw,23px)}
.reading p{margin:0;color:#3a3a3c;font-size:clamp(15px,2.4vw,17px);line-height:1.95;white-space:pre-wrap;overflow-wrap:anywhere}
.colophon{margin:20px 4px 0;font-size:12px;color:#8e8e93;text-align:center;letter-spacing:.03em}
@media (prefers-color-scheme:dark){
body{background:#101114;color:#f5f5f7}
.masthead,.product,.path-label,.colophon{color:#a1a1a6}
.brand,.reading h1,.reading h2,.path-step a{color:#f5f5f7}
.reading,.reading-path{background:#1b1c20;border-color:#2c2e34;box-shadow:none}
.badge{background:#12263f;color:#64b5ff}
.page+.page{border-top-color:#2c2e34}
.reading p{color:#d1d1d6}
.path-step:not(:last-child)::after{background:linear-gradient(#2f5f9e,#0a84ff)}
.path-step:not(:last-child)::before{border-color:#4a9dff}
}
`;

export function readingPage(text: unknown): string {
  if (typeof text !== "string") throw new TypeError("readingPage requires a string");
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  const pages: {title: string; body?: string}[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    pages.push({title: lines[i], body: i + 1 < lines.length ? lines[i + 1] : undefined});
  }
  const path = pages.length ? `<nav class="reading-path" aria-label="阅读路径">
<div class="path-head"><span class="path-label">阅读路径</span><span class="path-count">${pages.length} 页</span></div>
<ol class="path-list">
${pages.map((page, index) =>
  `<li class="path-step"><a href="#page-${index + 1}"><span class="step-no" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span><span class="step-title">${escapeText(page.title.trim() ? page.title : `第 ${index + 1} 页`)}</span></a></li>`,
).join("\n")}
</ol>
</nav>` : "";
  const sections = pages.map((page, index) => {
    const tag = index === 0 ? "h1" : "h2";
    const title = page.title ? `<${tag}>${escapeText(page.title)}</${tag}>` : "";
    const body = page.body ? `<p>${escapeText(page.body)}</p>` : "";
    return `<section class="page" id="page-${index + 1}"><span class="page-no">第 ${index + 1} 页</span>${title}${body}</section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; img-src 'none'; media-src 'none'; frame-src 'none'; object-src 'none'; font-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>作品阅读</title>
<style>${STYLE}</style>
</head>
<body>
<div class="sheet">
<header class="masthead"><span class="mark" aria-hidden="true"></span><span class="brand">MediaDesk</span><span class="product">作品阅读</span><span class="badge">本地离线</span></header>
${path}
<article class="reading" aria-label="作品正文">
${sections}
</article>
<footer class="colophon">本地离线阅读 · 内容来自当前作品</footer>
</div>
</body>
</html>`;
}
