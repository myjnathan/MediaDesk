// Right-side final publication preview for Workshop: renders an immersive
// platform-native reading preview using actual exported PNG cardPages + real
// title/body/tags for Xiaohongshu and real sanitized compiled WeChat HTML for
// WeChat MP (zero fabricated author data), with page navigation, platform
// switching, edit/preview toggle, export actions, and loading/error recovery.

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, PenLine, RefreshCw } from "lucide-react";
import { prepareWechatMedia } from "../../../../../../packages/core/src/studio/wechat-media.ts";
import { parseMarkdown } from "../../../../../../packages/core/src/studio/markdown.ts";
import type { DraftTargetPlatform, StudioTheme } from "../../../shared/ipc-contract.ts";
import { useShellStore } from "../../app-state.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useVariantStore } from "../../stores/variant-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { platformLabel } from "../../domain/labels.ts";
import { CardArtworkStage } from "./CardArtworkStage.tsx";
import { PublicationPreviewBar } from "./PublicationPreviewBar.tsx";
import { SanitizedWechatHtml } from "./SanitizedWechatHtml.tsx";
import { estimateReadingStats, wechatHtmlStartsWithTitle } from "./xhs-note-extract.ts";

const PREVIEW_PLATFORMS: ReadonlyArray<{ id: DraftTargetPlatform; label: string }> = [
  { id: "xiaohongshu", label: "小红书" },
  { id: "wechat-mp", label: "公众号" },
];

const THEME_OPTIONS: ReadonlyArray<{ id: StudioTheme; label: string }> = [
  { id: "apple", label: "清透" },
  { id: "paper", label: "纸感" },
  { id: "ink", label: "墨色" },
];

export function PublicationPreview() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const editorDirty = useWorkshopStore((state) => state.editorDirty);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);

  const activePlatform = useShellStore((state) => state.activePlatform);
  const setActivePlatform = useShellStore((state) => state.setActivePlatform);
  const setWorkshopDrawer = useShellStore((state) => state.setWorkshopDrawer);

  const theme = useStudioStore((state) => state.theme);
  const artwork = useStudioStore(state => state.artwork);
  const setArtwork = useStudioStore(state => state.setArtwork);
  const setTheme = useStudioStore((state) => state.setTheme);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const cardPages = useStudioStore((state) => state.cardPages);
  const cardDraftId = useStudioStore((state) => state.cardDraftId);
  const cardLoading = useStudioStore((state) => state.cardLoading);
  const cardError = useStudioStore((state) => state.cardError);
  const wechatHtml = useStudioStore((state) => state.wechatHtml);
  const wechatDraftId = useStudioStore((state) => state.wechatDraftId);
  const wechatLoading = useStudioStore((state) => state.wechatLoading);
  const wechatError = useStudioStore((state) => state.wechatError);
  const presetId = useStudioStore((state) => state.presetId);
  const layout = useStudioStore((state) => state.layout);
  const exportPath = useStudioStore((state) => state.exportPath);
  const syncLayoutForDraft = useStudioStore((state) => state.syncLayoutForDraft);
  const renderCard = useStudioStore((state) => state.renderCard);
  const renderWechat = useStudioStore((state) => state.renderWechat);
  const exportCards = useStudioStore((state) => state.exportCards);
  const revealExport = useStudioStore((state) => state.revealExport);
  const copyWechatRich = useStudioStore((state) => state.copyWechatRich);
  const copyWechatSource = useStudioStore((state) => state.copyWechatSource);

  const variantDraftId = useVariantStore((state) => state.draftId);
  const variantPlatform = useVariantStore((state) => state.platform);
  const variantOverrides = useVariantStore((state) => state.overrides);

  const [pageIndex, setPageIndex] = useState(0);
  const wechatSheetRef = useRef<HTMLDivElement>(null);

  const isWechat = activePlatform === "wechat-mp";
  const hasContent = editorContent.trim().length > 0;
  const freshCardPages = selectedDraftId && cardDraftId === selectedDraftId ? cardPages : [];
  const freshWechatHtml = selectedDraftId && wechatDraftId === selectedDraftId ? wechatHtml : "";

  const xhsVariantActive =
    !isWechat &&
    selectedDraftId !== null &&
    variantDraftId === selectedDraftId &&
    variantPlatform === activePlatform;

  const pendingWechatImages = useMemo(
    () => (isWechat && editorContent.includes("![") ? prepareWechatMedia(parseMarkdown(editorContent)).pending : []),
    [isWechat, editorContent],
  );

  const readingStats = useMemo(
    () => estimateReadingStats(editorContent, editorTitle),
    [editorContent, editorTitle],
  );

  const showWechatTitleHeader = useMemo(
    () => Boolean(editorTitle.trim()) && !wechatHtmlStartsWithTitle(freshWechatHtml, editorTitle),
    [editorTitle, freshWechatHtml],
  );

  useEffect(() => {
    setPageIndex(0);
  }, [selectedDraftId, activePlatform]);

  useEffect(() => {
    syncLayoutForDraft(selectedDraftId);
  }, [selectedDraftId, syncLayoutForDraft]);

  useEffect(() => {
    if (!selectedDraftId || !hasContent) return;
    if (isWechat) {
      if (wechatDraftId !== selectedDraftId && !wechatLoading && !wechatError) void renderWechat();
    } else if (cardDraftId !== selectedDraftId && !cardLoading && !cardError) {
      void renderCard();
    }
  }, [
    selectedDraftId,
    hasContent,
    isWechat,
    theme,
    wechatDraftId,
    wechatLoading,
    wechatError,
    cardDraftId,
    cardLoading,
    cardError,
    renderWechat,
    renderCard,
  ]);

  useEffect(() => {
    const node = wechatSheetRef.current;
    if (!node) return;
    node.style.setProperty("--wechat-line-height", String(layout.lineHeight));
    node.style.setProperty("--wechat-letter-spacing", `${layout.letterSpacing}px`);
    node.style.setProperty("--wechat-paragraph-spacing", `${layout.paragraphSpacing}px`);
    node.style.setProperty("--wechat-first-line-indent", `${layout.firstLineIndent}em`);
    node.style.setProperty("--wechat-side-padding", `${layout.sidePadding}px`);
    node.style.setProperty("--wechat-text-align", layout.justify ? "justify" : "left");
  }, [layout, freshWechatHtml, isWechat]);

  useEffect(() => {
    if (isWechat || freshCardPages.length <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setPageIndex((prev) => Math.max(0, prev - 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setPageIndex((prev) => Math.min(freshCardPages.length - 1, prev + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isWechat, freshCardPages.length]);

  const selectPlatform = (platform: DraftTargetPlatform) => {
    setActivePlatform(platform);
    if (!hasContent) return;
    if (platform === "wechat-mp") void renderWechat();
    else void renderCard();
  };

  const retryRender = () => {
    if (isWechat) void renderWechat();
    else void renderCard();
  };

  const loading = isWechat ? wechatLoading : cardLoading;
  const errorMessage = isWechat ? wechatError : cardError;
  const isCustomPlatform = activePlatform !== "xiaohongshu" && activePlatform !== "wechat-mp";

  return (
    <section
      id="publication-preview"
      className="pane-section editor-panel pub-preview-panel bento-card"
      data-preview-platform={isWechat ? "wechat-mp" : "xiaohongshu"}
      data-preview-draft-id={selectedDraftId ?? ""}
    >
      <div className="pub-preview-header">
        <div className="pub-preview-header-start">
          <div id="preview-platform-selector" className="segmented-control" role="tablist" aria-label="发布平台预览">
            {PREVIEW_PLATFORMS.map((platform) => {
              const active = platform.id === "wechat-mp" ? isWechat : !isWechat;
              return (
                <button
                  key={platform.id}
                  id={`btn-preview-platform-${platform.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`segmented-item${active ? " is-active" : ""}`}
                  onClick={() => selectPlatform(platform.id)}
                >
                  {platform.label}
                </button>
              );
            })}
          </div>
          {isCustomPlatform ? (
            <span className="pub-platform-note" title="当前目标平台，使用 3:4 卡片成品预览">
              {platformLabel(activePlatform)}
            </span>
          ) : null}
          <p className="sr-only" id="editor-context">
            {editorContextLabel(selectedDraftId, editorTitle)}
          </p>
        </div>

        <div className="pub-preview-header-end">
          {!isWechat && <select id="preview-artwork" className="select pub-theme-select" value={artwork}
            aria-label="封面配图" title="自动配图优先匹配本机素材库，其次使用插画。手动插图保留。"
            onChange={event => setArtwork(event.target.value as typeof artwork)}>
            <option value="auto">自动配图</option>
            <option value="illustration">仅插画</option>
            <option value="plain">纯文字</option>
          </select>}
          <select
            id="preview-theme-select"
            className="select pub-theme-select"
            aria-label="成品主题"
            value={theme}
            onChange={(event) => setTheme(event.target.value as StudioTheme)}
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>

          <div className="segmented-control pub-mode-toggle" role="group" aria-label="视图模式">
            <button
              id="btn-mode-preview"
              type="button"
              className="segmented-item is-active"
              aria-pressed="true"
              onClick={() => setViewMode("preview")}
            >
              <Eye aria-hidden="true" size={13} strokeWidth={1.9} />
              成品预览
            </button>
            <button
              id="btn-mode-edit"
              type="button"
              className="segmented-item"
              aria-pressed="false"
              onClick={() => setViewMode("edit")}
            >
              <PenLine aria-hidden="true" size={13} strokeWidth={1.9} />
              编辑原文
            </button>
          </div>
        </div>
      </div>

      <div className="pub-preview-stage">
        {!hasContent ? (
          <div id="pub-preview-empty" className="pub-preview-state">
            <p className="pub-preview-state-title">正文为空，暂时没有可预览的成品</p>
            <p className="pub-preview-state-hint">切换到编辑模式输入内容，或在左侧让 Muse 为你生成初稿。</p>
            <button type="button" className="btn primary" onClick={() => setViewMode("edit")}>
              <PenLine aria-hidden="true" size={14} strokeWidth={1.9} />
              返回编辑
            </button>
          </div>
        ) : loading ? (
          <div id="pub-preview-loading" className="pub-preview-state" role="status" aria-live="polite">
            <div className={isWechat ? "pub-skeleton pub-skeleton--wechat" : "pub-skeleton pub-skeleton--card"} />
            <p className="pub-preview-state-hint">
              {isWechat ? "正在生成公众号文章排版…" : "正在渲染小红书图集成品…"}
            </p>
          </div>
        ) : errorMessage ? (
          <div id="pub-preview-error" className="pub-preview-state pub-preview-error" role="alert">
            <p className="pub-preview-state-title">成品预览生成失败</p>
            <p className="pub-preview-state-hint">{errorMessage}</p>
            <div className="button-row">
              <button id="btn-preview-retry" type="button" className="btn primary" onClick={retryRender}>
                <RefreshCw aria-hidden="true" size={14} strokeWidth={1.9} />
                重新渲染
              </button>
              <button type="button" className="btn" onClick={() => setViewMode("edit")}>
                返回编辑
              </button>
            </div>
          </div>
        ) : isWechat ? (
          <div className="pub-wechat-viewport">
            {pendingWechatImages.length > 0 ? (
              <aside className="wechat-pending pub-wechat-pending" role="status">
                <strong>待补图 · {pendingWechatImages.length} 张</strong>
                <span>{pendingWechatImages.join(" · ")}</span>
              </aside>
            ) : null}
            <article
              id="pub-wechat-article"
              ref={wechatSheetRef}
              className={`pub-wechat-sheet studio-theme-${theme}`}
              data-preset={presetId}
            >
              <header className="pub-wx-article-head">
                {showWechatTitleHeader ? (
                  <h1 className="pub-wechat-title">{editorTitle}</h1>
                ) : null}
                <div className="pub-wx-article-meta">
                  <span>{`约 ${readingStats.charCount} 字`}</span>
                  <span aria-hidden="true">·</span>
                  <span>{`预计阅读 ${readingStats.minutes} 分钟`}</span>
                </div>
              </header>
              {freshWechatHtml ? (
                <SanitizedWechatHtml html={freshWechatHtml} />
              ) : (
                <p className="pub-preview-state-hint">正在准备公众号文章排版…</p>
              )}
            </article>
          </div>
        ) : freshCardPages.length > 0 ? (
          <CardArtworkStage
            pages={freshCardPages}
            pageIndex={pageIndex}
            title={editorTitle}
            markdown={editorContent}
            variantTitle={xhsVariantActive ? variantOverrides.title : undefined}
            variantBody={xhsVariantActive ? variantOverrides.body : undefined}
            onPageChange={setPageIndex}
          />
        ) : (
          <div className="pub-preview-state">
            <p className="pub-preview-state-hint">正在准备成品预览…</p>
            <button id="btn-preview-retry" type="button" className="btn small" onClick={retryRender}>
              <RefreshCw aria-hidden="true" size={13} strokeWidth={1.9} />
              刷新预览
            </button>
          </div>
        )}
      </div>

      <PublicationPreviewBar
        isWechat={isWechat}
        hasContent={hasContent}
        loading={loading}
        editorDirty={editorDirty}
        exportPath={exportPath}
        onCopyRich={() => void copyWechatRich()}
        onCopySource={() => void copyWechatSource()}
        onExportPng={() => void exportCards("png")}
        onExportZip={() => void exportCards("zip")}
        onRevealExport={() => void revealExport()}
        onOpenStudio={() => setWorkshopDrawer("export")}
        onSaveDraft={() => void submitEditorAction("save")}
      />
    </section>
  );
}
