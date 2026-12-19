// Bottom export, copy, and status bar for the final publication preview.
// Draft-First only: exports local PNG/ZIP or copies WeChat HTML, never publishes.

import { Copy, Download, FileCode2, FolderOpen, SlidersHorizontal } from "lucide-react";
import { StatusLine } from "../StatusLine.tsx";

interface PublicationPreviewBarProps {
  isWechat: boolean;
  hasContent: boolean;
  loading: boolean;
  editorDirty: boolean;
  exportPath: string | null;
  onCopyRich(): void;
  onCopySource(): void;
  onExportPng(): void;
  onExportZip(): void;
  onRevealExport(): void;
  onOpenStudio(): void;
  onSaveDraft(): void;
}

export function PublicationPreviewBar({
  isWechat,
  hasContent,
  loading,
  editorDirty,
  exportPath,
  onCopyRich,
  onCopySource,
  onExportPng,
  onExportZip,
  onRevealExport,
  onOpenStudio,
  onSaveDraft,
}: PublicationPreviewBarProps) {
  return (
    <div className="pub-preview-footer">
      <div className="pub-preview-actions">
        {isWechat ? (
          <>
            <button
              id="btn-preview-copy-rich"
              type="button"
              className="btn small primary"
              disabled={!hasContent || loading}
              onClick={onCopyRich}
            >
              <Copy aria-hidden="true" size={13} strokeWidth={1.9} />
              复制公众号排版
            </button>
            <button
              id="btn-preview-copy-html"
              type="button"
              className="btn small"
              disabled={!hasContent || loading}
              onClick={onCopySource}
            >
              <FileCode2 aria-hidden="true" size={13} strokeWidth={1.9} />
              复制源码
            </button>
          </>
        ) : (
          <>
            <button
              id="btn-preview-export-png"
              type="button"
              className="btn small primary"
              disabled={!hasContent || loading}
              onClick={onExportPng}
            >
              <Download aria-hidden="true" size={13} strokeWidth={1.9} />
              导出 PNG
            </button>
            <button
              id="btn-preview-export-zip"
              type="button"
              className="btn small"
              disabled={!hasContent || loading}
              onClick={onExportZip}
            >
              <Download aria-hidden="true" size={13} strokeWidth={1.9} />
              导出 ZIP
            </button>
            {exportPath ? (
              <button
                id="btn-preview-open-export"
                type="button"
                className="btn small ghost"
                onClick={onRevealExport}
              >
                <FolderOpen aria-hidden="true" size={13} strokeWidth={1.9} />
                打开目录
              </button>
            ) : null}
          </>
        )}
        <button
          id="btn-preview-open-studio"
          type="button"
          className="btn small ghost"
          onClick={onOpenStudio}
        >
          <SlidersHorizontal aria-hidden="true" size={13} strokeWidth={1.9} />
          排版与草稿箱
        </button>
        {editorDirty ? (
          <button id="btn-preview-save" type="button" className="btn small" onClick={onSaveDraft}>
            保存草稿
          </button>
        ) : null}
      </div>

      <div className="pub-preview-status">
        <StatusLine id={isWechat ? "wechat-status" : "export-status"} />
        <StatusLine id="editor-status" />
        <span className="count">{editorDirty ? "未保存" : "已保存到本机"}</span>
      </div>
    </div>
  );
}
