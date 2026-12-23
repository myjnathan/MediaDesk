import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFileAttachedRef,
  buildTopicAttachedRef,
} from "../apps/desktop/src/renderer-react/ui/sources/attach-ref.ts";
import type { FileRead, LibraryFolder, WikiCitation, WikiTopic } from "../apps/desktop/src/renderer-react/ui/sources/library-api.ts";

const folder: LibraryFolder = {
  id: "folder-a", name: "授权资料 A", path: "/fixtures/a", addedAt: "2026-12-23T00:00:00.000Z",
  readOnly: true, organize: false,
};

function fileRead(overrides: Partial<FileRead> = {}): FileRead {
  return {
    folder, relPath: "drafts/note.md", name: "note.md", mediaKind: "text", size: 100,
    modifiedAt: "2026-12-23T00:00:00.000Z", digest: "sha256:fixture", excerpt: "原文摘要",
    note: "用户手记", noteCurrent: true, changed: false, alerts: [], ...overrides,
  };
}

function citation(folderId: string, relPath: string, offline = false): WikiCitation {
  return {
    folderId, relPath, name: relPath, digest: "sha256:fixture", excerpt: "依据摘要",
    addedAt: "2026-12-23T00:00:00.000Z", ...(offline ? { status: "offline" as const } : {}),
  };
}

function topic(overrides: Partial<WikiTopic> = {}): WikiTopic {
  return {
    id: "wk_fixture", title: "雨天手机摄影专题", overview: "从多份授权资料归纳的概览",
    points: ["要点一", "要点二"], manualOpinion: "作者自己的判断", manualOpinionUpdatedAt: "2026-12-23T00:00:00.000Z",
    citations: [citation("folder-a", "a.md"), citation("folder-a", "b.md"), citation("folder-b", "c.md")],
    offlineCitations: 0, excludedCitations: 0, sourceAlerts: [],
    createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z", ...overrides,
  };
}

test("file citation builder carries lib id, folder dependency, source label and bounded text", () => {
  const plain = buildFileAttachedRef(fileRead());
  assert.deepEqual(plain, {
    id: "lib:folder-a/drafts/note.md",
    label: "note.md",
    text: "原文摘要",
    source: "授权文件夹《授权资料 A》 · drafts/note.md",
    folderIds: ["folder-a"],
  });
  assert.equal(buildFileAttachedRef(fileRead({ excerpt: "" })).text, "用户手记");
  const long = buildFileAttachedRef(fileRead({ excerpt: "", note: "长".repeat(1600) }));
  assert.equal(long.text.length, 1400);
  assert.deepEqual(long.folderIds, ["folder-a"]);
});

test("topic citation builder deduplicates all citation folders and keeps bounded derived text", () => {
  const built = buildTopicAttachedRef(topic());
  assert.deepEqual(built, {
    id: "wiki:wk_fixture",
    label: "雨天手机摄影专题",
    text: "概览：从多份授权资料归纳的概览\n要点：要点一；要点二\n我的观点：作者自己的判断",
    source: "专题 Wiki《雨天手机摄影专题》 · 3 份依据",
    folderIds: ["folder-a", "folder-b"],
  });
  const offline = buildTopicAttachedRef(topic({
    citations: [citation("folder-c", "offline.md", true), citation("folder-a", "a.md")],
    manualOpinion: "",
  }));
  assert.equal(offline.source, "专题 Wiki《雨天手机摄影专题》 · 1 份依据");
  assert.equal(offline.text, "概览：从多份授权资料归纳的概览\n要点：要点一；要点二");
  assert.deepEqual(offline.folderIds, ["folder-c", "folder-a"]);
  const bounded = buildTopicAttachedRef(topic({ points: [], manualOpinion: "", overview: "长".repeat(1600) }));
  assert.equal(bounded.text.length, 1400);
});
