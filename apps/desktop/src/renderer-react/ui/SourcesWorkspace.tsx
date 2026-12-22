import { BookMarked, Plus } from "lucide-react";
import { useLibrary } from "./sources/useLibrary.ts";
import { LibraryRail } from "./sources/LibraryRail.tsx";
import { LibraryList } from "./sources/LibraryList.tsx";
import { FileSheet } from "./sources/FileSheet.tsx";
import { WikiSheet } from "./sources/WikiSheet.tsx";
import { WikiCreateSheet } from "./sources/WikiCreateSheet.tsx";
import { AccessSheet } from "./sources/AccessSheet.tsx";

export function SourcesWorkspace() {
  const lib = useLibrary();

  function renderSheet() {
    if (lib.creating) {
      return (
        <WikiCreateSheet
          candidates={lib.candidates}
          loading={lib.loadingCandidates}
          busy={lib.busy}
          onCancel={() => lib.setCreating(false)}
          onCreate={lib.createWiki}
        />
      );
    }
    if (lib.mode === "access") {
      return (
        <AccessSheet
          folders={lib.folders}
          revokedCount={lib.revokedCount}
          notes={lib.notes}
          alerts={lib.alerts}
          busy={lib.busy}
          selectedId={lib.selectedAccessId}
          onSelect={lib.setSelectedAccessId}
          onRevoke={lib.revokeFolder}
          onOpenFile={(folderId, relPath) => void lib.openFile(folderId, relPath)}
        />
      );
    }
    if (lib.file) {
      return (
        <FileSheet
          file={lib.file}
          busy={lib.busy}
          onCite={lib.citeFile}
          onSaveNote={(note) => lib.saveNote(lib.file!.folder.id, lib.file!.relPath, note)}
          onOpenCitation={(folderId, relPath) => void lib.openFile(folderId, relPath)}
        />
      );
    }
    if (lib.topic) {
      return (
        <WikiSheet
          topic={lib.topic}
          busy={lib.busy}
          onCite={lib.citeTopic}
          onSaveOpinion={lib.saveOpinion}
          onRefresh={lib.refreshWiki}
          onOpenCitation={(folderId, relPath) => void lib.openFile(folderId, relPath)}
        />
      );
    }
    return (
      <div className="archive-blank">
        <BookMarked size={38} strokeWidth={1.5} aria-hidden="true" />
        <h2>选择一份资料</h2>
        <p>从中间列表选择文件或专题 Wiki，查看原文、说明与引用依据。</p>
      </div>
    );
  }

  return (
    <div className="archive-shell">
      <LibraryRail
        folders={lib.folders}
        mode={lib.mode}
        activeFolderId={lib.browse?.folder.id ?? null}
        allCount={lib.hits.length}
        wikiCount={lib.topics.length}
        accountName={lib.account?.currentName ?? "默认账号"}
        onMode={lib.changeMode}
        onFolder={(folderId) => void lib.browseFolder(folderId)}
        onAttach={lib.attachFolder}
      />
      <LibraryList
        heading={lib.heading}
        action={
          lib.mode === "wiki" && !lib.creating ? (
            <button type="button" className="soft" onClick={() => void lib.startCreate()}>
              <Plus size={14} aria-hidden="true" />
              建专题
            </button>
          ) : null
        }
        showSearch={lib.mode === "all" || lib.mode === "wiki"}
        query={lib.query}
        searchPlaceholder={lib.mode === "wiki" ? "搜索专题" : "搜索标题、来源或正文"}
        onQuery={lib.setQuery}
        searchBusy={lib.searchBusy}
        breadcrumb={
          lib.mode === "folders" && lib.browse
            ? `${lib.browse.folder.name}${lib.browse.relPath ? ` / ${lib.browse.relPath}` : ""}${lib.browse.truncated ? " · 仅显示前 200 项" : ""}`
            : undefined
        }
        parentLabel={lib.browse?.parent === "" ? "返回根目录" : "上一级"}
        onParent={
          lib.browse && lib.browse.parent !== null
            ? () => void lib.browseFolder(lib.browse!.folder.id, lib.browse!.parent ?? "")
            : undefined
        }
        items={lib.items}
        emptyText={
          lib.mode === "all"
            ? "没有匹配的资料，试试其他关键词或接入文件夹。"
            : lib.mode === "wiki"
              ? "还没有专题 Wiki，点击「建专题」创建。"
              : lib.mode === "access"
                ? "还没有授权文件夹。"
                : "该文件夹为空，或尚未接入文件夹。"
        }
      />
      <div className="archive-sheet">
        {lib.error ? (
          <div className="md-inline-error" role="alert">
            {lib.error}
          </div>
        ) : null}
        {renderSheet()}
      </div>
    </div>
  );
}
