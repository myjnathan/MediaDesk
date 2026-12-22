import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorText } from "../../ipc.ts";
import { useAppStore } from "../../state/app-store.ts";
import { takeSourceFocus, subscribeSourceFocus } from "../source-focus.ts";
import { libraryApi } from "./library-api.ts";
import type {
  BrowseResult,
  FileRead,
  LibraryAlert,
  LibraryFolder,
  LibraryHit,
  LibraryMode,
  LibraryNote,
  WikiSourceInput,
  WikiTopic,
} from "./library-api.ts";
import { usableCount } from "./library-count.ts";
import { buildLibraryItems, headingForMode } from "./library-view.ts";

export function useLibrary() {
  const account = useAppStore((state) => state.account);
  const addAttachedRef = useAppStore((state) => state.addAttachedRef);
  const showToast = useAppStore((state) => state.showToast);
  const setArea = useAppStore((state) => state.setArea);
  const accountKey = account?.currentId ?? "default";

  const [mode, setMode] = useState<LibraryMode>("all");
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [revokedCount, setRevokedCount] = useState(0);
  const [notes, setNotes] = useState<LibraryNote[]>([]);
  const [alerts, setAlerts] = useState<LibraryAlert[]>([]);
  const [topics, setTopics] = useState<WikiTopic[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<LibraryHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [browse, setBrowse] = useState<BrowseResult | null>(null);
  const [file, setFile] = useState<FileRead | null>(null);
  const [topic, setTopic] = useState<WikiTopic | null>(null);
  const [selectedAccessId, setSelectedAccessId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [candidates, setCandidates] = useState<LibraryHit[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const browsing = useRef(false);
  const refreshAll = useCallback(() => setReloadToken((value) => value + 1), []);

  useEffect(() => {
    setFolders([]);
    setRevokedCount(0);
    setNotes([]);
    setAlerts([]);
    setTopics([]);
    setHits([]);
    setBrowse(null);
    setFile(null);
    setTopic(null);
    setCreating(false);
    setSelectedAccessId(null);
    setQuery("");
  }, [accountKey]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [state, wiki] = await Promise.all([libraryApi.state(), libraryApi.wikiList()]);
        if (!live) return;
        setFolders(state.folders);
        setRevokedCount(state.revokedCount);
        setNotes(state.notes);
        setAlerts(state.alerts);
        setTopics(wiki.topics);
        setError("");
      } catch (err) {
        if (live) setError(errorText(err));
      }
    })();
    return () => {
      live = false;
    };
  }, [accountKey, reloadToken]);

  useEffect(() => {
    if (mode !== "all") return;
    let live = true;
    setSearchBusy(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await libraryApi.search(query);
          if (!live) return;
          setHits(result.hits);
          setSearchBusy(false);
        } catch (err) {
          if (!live) return;
          setSearchBusy(false);
          setError(errorText(err));
        }
      })();
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mode, query, accountKey, reloadToken]);

  async function browseFolder(folderId: string, relPath = "") {
    if (browsing.current) return;
    browsing.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await libraryApi.browse(folderId, relPath);
      setBrowse(result);
      setFile(null);
      setTopic(null);
      setCreating(false);
      setMode("folders");
    } catch (err) {
      setError(errorText(err));
    } finally {
      browsing.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (mode !== "folders" || browse || folders.length === 0 || browsing.current) return;
    void browseFolder(folders[0]!.id);
  }, [mode, browse, folders]);

  async function openFile(folderId: string, relPath: string) {
    setBusy(true);
    setError("");
    try {
      const result = await libraryApi.read(folderId, relPath);
      setFile(result);
      setTopic(null);
      setCreating(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function openTopic(topicId: string) {
    setBusy(true);
    setError("");
    try {
      const result = await libraryApi.wikiRead(topicId);
      setTopic(result.topic);
      setFile(null);
      setCreating(false);
      setMode("wiki");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function consume() {
      const target = takeSourceFocus();
      if (!target) return;
      if (target.kind === "file") {
        setMode("all");
        void openFile(target.folderId, target.relPath);
      } else {
        void openTopic(target.topicId);
      }
    }
    consume();
    return subscribeSourceFocus(consume);
  }, [accountKey]);

  async function attachFolder(path: string): Promise<string | null> {
    try {
      const result = await libraryApi.attach(path);
      if (result.canceled) return "未选择文件夹。";
      if (result.folder) {
        showToast(`已只读接入《${result.folder.name}》`);
        refreshAll();
        await browseFolder(result.folder.id);
      }
      return null;
    } catch (err) {
      return errorText(err);
    }
  }

  async function revokeFolder(folderId: string) {
    if (busy) return;
    setBusy(true);
    try {
      await libraryApi.revoke(folderId);
      if (browse?.folder.id === folderId) setBrowse(null);
      if (file?.folder.id === folderId) setFile(null);
      if (selectedAccessId === folderId) setSelectedAccessId(null);
      showToast("已撤销文件夹授权，后续不再读取该目录。");
      refreshAll();
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function saveNote(folderId: string, relPath: string, note: string) {
    setBusy(true);
    try {
      const result = await libraryApi.note(folderId, relPath, note);
      setFile((previous) =>
        previous && previous.folder.id === folderId && previous.relPath === relPath
          ? { ...previous, note: result.note.note, noteCurrent: true }
          : previous,
      );
      showToast("已保存手动说明。");
      refreshAll();
    } catch (err) {
      setError(errorText(err));
      showToast(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function startCreate() {
    setCreating(true);
    setTopic(null);
    setFile(null);
    setError("");
    setLoadingCandidates(true);
    try {
      const result = await libraryApi.search("");
      setCandidates(result.hits);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoadingCandidates(false);
    }
  }

  async function createWiki(
    title: string,
    sources: WikiSourceInput[],
    opinion: string,
  ): Promise<string | null> {
    if (busy) return "正在处理，请稍候。";
    setBusy(true);
    try {
      const result = await libraryApi.wikiCreate(title, sources, opinion);
      setCreating(false);
      setTopic(result.topic);
      setFile(null);
      setMode("wiki");
      showToast("已创建专题 Wiki。");
      refreshAll();
      return null;
    } catch (err) {
      return errorText(err);
    } finally {
      setBusy(false);
    }
  }

  async function saveOpinion(text: string) {
    if (!topic) return;
    setBusy(true);
    try {
      const result = await libraryApi.wikiOpinion(topic.id, text);
      setTopic(result.topic);
      setTopics((previous) => previous.map((item) => (item.id === result.topic.id ? result.topic : item)));
      showToast("已保存我的观点。");
    } catch (err) {
      setError(errorText(err));
      showToast(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function refreshWiki() {
    if (!topic) return;
    setBusy(true);
    try {
      const result = await libraryApi.wikiRefresh(topic.id);
      setTopic(result.topic);
      setTopics((previous) => previous.map((item) => (item.id === result.topic.id ? result.topic : item)));
      showToast(
        result.alertsAdded > 0
          ? `核对完成，新增 ${result.alertsAdded} 处来源更正。`
          : "核对完成，来源无新增变化。",
      );
    } catch (err) {
      setError(errorText(err));
      showToast(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function changeMode(next: LibraryMode) {
    setError("");
    if (next !== "wiki") setCreating(false);
    setMode(next);
    if (next === "folders" && !browse && folders.length > 0) void browseFolder(folders[0]!.id);
  }

  function citeFile() {
    if (!file) return;
    addAttachedRef({
      id: `lib:${file.folder.id}/${file.relPath}`,
      label: file.name,
      text: (file.excerpt || file.note || file.name).slice(0, 1400),
      source: `授权文件夹《${file.folder.name}》 · ${file.relPath}`,
    });
    showToast("已将资料引用到对话。");
    setArea("home");
  }

  function citeTopic() {
    if (!topic) return;
    const text = [
      `概览：${topic.overview}`,
      ...(topic.points.length > 0 ? [`要点：${topic.points.join("；")}`] : []),
      ...(topic.manualOpinion ? [`我的观点：${topic.manualOpinion}`] : []),
    ]
      .join("\n")
      .slice(0, 1400);
    addAttachedRef({
      id: `wiki:${topic.id}`,
      label: topic.title,
      text,
      source: `专题 Wiki《${topic.title}》 · ${usableCount(topic)} 份依据`,
    });
    showToast("已将专题依据引用到对话。");
    setArea("home");
  }

  const wikiFiltered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return topics;
    return topics.filter((item) =>
      `${item.title} ${item.overview} ${item.manualOpinion} ${item.points.join(" ")}`
        .toLowerCase()
        .includes(needle),
    );
  }, [topics, query]);

  const selectedFileKey = file ? `${file.folder.id}/${file.relPath}` : null;
  const items = buildLibraryItems({
    mode,
    hits,
    topics: wikiFiltered,
    browse,
    folders,
    selectedFileKey,
    selectedTopicId: topic?.id ?? null,
    selectedAccessId,
    openFile: (folderId, relPath) => void openFile(folderId, relPath),
    browseFolder: (folderId, relPath) => void browseFolder(folderId, relPath),
    openTopic: (topicId) => void openTopic(topicId),
    selectAccess: setSelectedAccessId,
  });
  const heading = headingForMode(mode, browse);

  return {
    account, mode, folders, revokedCount, notes, alerts, topics, query, setQuery,
    hits, searchBusy, browse, file, topic, selectedAccessId, setSelectedAccessId,
    creating, setCreating, candidates, loadingCandidates, busy, error, items, heading,
    changeMode, browseFolder, openFile, saveNote, revokeFolder, startCreate,
    createWiki, saveOpinion, refreshWiki, attachFolder, citeFile, citeTopic,
  };
}
