import { readFileSync } from 'node:fs';
import { buildCardPages, renderCardHtmlPages } from '../packages/core/src/studio/card-renderer.ts';
import { parseDesignTokens, resolveStudioTheme } from '../packages/core/src/studio/tokens.ts';
import { compileWechatHtml } from '../packages/core/src/studio/wechat-theme.ts';

const css = readFileSync(
  new URL('../apps/desktop/src/renderer/design-tokens.css', import.meta.url),
  'utf8',
);

const title = '周末摄影散步｜MediaDesk 测试';
const markdown = `12 月 26 日 09:30，沿河走 **3.5 公里**，限 12 人。

## 从哪里出发？

1. 北门集合，带好水。
2. 沿河往东，到桥头折返。

![起点](file:///tmp/MediaDesk-check.sample/1.png)
图一｜北门，方块在左。

### 终点练习

![终点](file:///tmp/MediaDesk-check.sample/2.png)
图二｜桥头，方块在右。

> 下雨取消，不改期。

[查看路线](https://example.org/walk?id=12&day=26)`;

const tokens = resolveStudioTheme(parseDesignTokens(css), 'apple');
const pages = buildCardPages({ title, markdown });
// The real desktop resolver has its own authorization tests. Here the two
// supplied identifiers must produce two distinct, correctly ordered figures.
const refs = [...markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(match => match[1]);
const imageSources = new Map(refs.map((ref, i) => [ref, `data:image/png;base64,${i ? 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAFElEQVR4nGNgYPhLIhrVMKoBKwIAO8O9wUHv2ocAAAAASUVORK5CYII=' : 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAFUlEQVR4nGP4w8BAEiJN9aiGEaQBANoDvQHci1GoAAAAAElFTkSuQmCC'}`]));
const htmlPages = renderCardHtmlPages(pages, { theme: 'apple', tokens, imageSources });
const wechat = compileWechatHtml({ markdown, title, theme: 'apple', tokens });

const issues = [];
const figures = htmlPages.join('').match(/<img\b[^>]*>/g) ?? [];
if (figures.length !== 2) issues.push('双图稿应包含两张图片');
refs.forEach((ref, i) => {
  const src = imageSources.get(ref);
  const caption = i ? '图二｜桥头' : '图一｜北门';
  if (!figures[i]?.includes(src) || !htmlPages.some(html => html.includes(src) && html.includes(caption))) {
    issues.push(`第 ${i + 1} 张图片顺序错误或图注分离`);
  }
});
htmlPages.forEach((html, index) => {
  if (html.includes('file:///')) {
    issues.push(`卡片第 ${index + 1} 页含 file:/// 明文`);
  }
});
pages.forEach((page, index) => {
  if (index === pages.length - 1) return;
  const last = page.blocks?.at(-1);
  if (last?.type === 'heading') {
    issues.push(`卡片第 ${index + 1} 页最后一个块是 heading`);
  }
});

console.log(JSON.stringify({
  pageCount: pages.length,
  wechatWarningCount: wechat.warnings.length,
  issues,
}, null, 2));

if (issues.length > 0) process.exitCode = 1;
