type SourcePage = { index: number; pngDataUrl?: string; sourceText?: string };

export function planReel(pages: readonly SourcePage[], seconds: number) {
  if (!pages.length) throw new Error("没有可用的卡片，请检查正文和图片。");
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("每页停留时间无效。");
  return [...pages].sort((a, b) => a.index - b.index).map((page, index) => {
    if (page.index !== index || !page.pngDataUrl) {
      throw new Error(`第 ${index + 1} 页缺失或重复，请重新生成卡片。`);
    }
    return { index, src: page.pngDataUrl, text: page.sourceText ?? "",
      start: index * seconds, end: (index + 1) * seconds };
  });
}
