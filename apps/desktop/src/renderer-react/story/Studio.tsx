import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, Globe, Puzzle, Settings2 } from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { ExtensionCenter } from "../components/extensions/ExtensionCenter.tsx";
import { TabBar } from "../components/TabBar.tsx";
import { StoryDesk } from "./StoryDesk.tsx";
import { StudioAvatarMenu } from "./StudioAvatarMenu.tsx";
import { StudioFinderDialog } from "./StudioFinderDialog.tsx";
import { StudioModeBar } from "./StudioModeBar.tsx";
import { StudioSettingsDialog } from "./StudioSettingsDialog.tsx";
import { modeForKey } from "./mode-shortcuts.ts";
import { useStageBarStore, useStudioStore } from "./studio-store.ts";
import "./studio.css";

const FINDER_BUTTON_ID = "studio-finder-button";

export function Studio() {
  const tab = useShellStore((state) => state.activeTab);
  const select = useShellStore((state) => state.setActiveTab);
  const settingsOpen = useShellStore((state) => state.settingsOpen);
  const extensionsOpen = useShellStore((state) => state.extensionsOpen);
  const openSettings = useShellStore((state) => state.openSettings);
  const closeSettings = useShellStore((state) => state.closeSettings);
  const openExtensions = useShellStore((state) => state.openExtensions);
  const closeExtensions = useShellStore((state) => state.closeExtensions);
  const mode = useStudioStore((state) => state.mode);
  const setMode = useStudioStore((state) => state.setMode);
  const theme = useStudioStore((state) => state.theme);
  const partnerSize = useStudioStore((state) => state.partnerSize);
  const barPage = useStageBarStore((state) => state.page);
  const barPageCount = useStageBarStore((state) => state.pageCount);
  const barLocked = useStageBarStore((state) => state.locked);
  const barDisabled = useStageBarStore((state) => state.disabled);
  const barMove = useStageBarStore((state) => state.move);
  const barEdit = useStageBarStore((state) => state.edit);
  const barToggleLock = useStageBarStore((state) => state.toggleLock);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [web, setWeb] = useState(false);
  const [busy, working] = useState(false);
  const [reset, clear] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const closeFinder = useCallback(() => setFinderOpen(false), []);
  const openFinder = useCallback(() => {
    setAvatarOpen(false);
    setFinderOpen(true);
  }, []);
  const newWork = useCallback(() => {
    setAvatarOpen(false);
    select("workshop");
    clear((n) => n + 1);
  }, [select]);

  useEffect(() => {
    root.current?.style.setProperty("--partner-size", String(partnerSize));
  }, [partnerSize]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === "k") {
          event.preventDefault();
          if (settingsOpen || extensionsOpen) return;
          setAvatarOpen(false);
          setFinderOpen((value) => !value);
          return;
        }
        if (event.key === "," && !extensionsOpen && !avatarOpen && !finderOpen) {
          event.preventDefault();
          openSettings();
        }
        return;
      }
      if (avatarOpen || settingsOpen || extensionsOpen || finderOpen) return;
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape" && tab !== "workshop") {
        const editable = target ? /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable : false;
        if (!editable) {
          event.preventDefault();
          select("workshop");
          return;
        }
      }
      const dialogOpen = Boolean(document.querySelector("dialog[open]"));
      const next = modeForKey(event.key, {
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        tagName: target?.tagName ?? "BODY",
        isContentEditable: Boolean(target?.isContentEditable),
        dialogOpen,
      });
      if (next) {
        event.preventDefault();
        setMode(next);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [avatarOpen, settingsOpen, extensionsOpen, finderOpen, openSettings, setMode, tab, select]);

  return (
    <div
      ref={root}
      className={"md-studio studio-theme-" + theme}
      data-studio-mode={mode}
      aria-keyshortcuts="Meta+K Control+K"
    >
      <header className="md-top">
        <strong className="md-brand">
          <svg viewBox="0 0 32 32" width="24" height="24" fill="currentColor" aria-hidden="true">
            <path d="M2 9Q2 7 4 6L13 2V24L2 29ZM16 2 23 6V28L16 24ZM26 6 31 4V26L26 29Z" />
          </svg>
          MediaDesk
        </strong>
        <div className="md-top-actions">
          <TabBar activeTab={tab} onSelect={select} />
          <i className="md-top-line" aria-hidden="true" />
          <button
            type="button"
            className="md-icon-button"
            title="设置 (⌘,)"
            aria-label="设置"
            aria-haspopup="dialog"
            onClick={() => {
              setAvatarOpen(false);
              openSettings();
            }}
          >
            <Settings2 aria-hidden="true" size={18} strokeWidth={1.8} />
          </button>
          <StudioAvatarMenu open={avatarOpen} onOpenChange={setAvatarOpen} />
        </div>
      </header>
      <StoryDesk
        tab={tab}
        web={web}
        closeWeb={() => setWeb(false)}
        active={tab === "workshop" && !settingsOpen && !extensionsOpen && !avatarOpen}
        reset={reset}
        working={working}
        finderButtonId={FINDER_BUTTON_ID}
        onOpenFinder={openFinder}
        onNewWork={newWork}
      />
      <footer className="md-footer">
        <div className="md-footer-left">
          <small>MediaDesk · 本地优先</small>
          {tab === "workshop" && (
            <button
              type="button"
              className="md-footer-button"
              aria-pressed={web}
              aria-label="网页"
              title="网页"
              disabled={busy}
              onClick={() => setWeb(!web)}
            >
              <Globe aria-hidden="true" size={15} strokeWidth={1.8} />
            </button>
          )}
          <button
            type="button"
            className="md-footer-button"
            aria-label="扩展"
            title="技能、搜索与记忆"
            onClick={() => {
              setAvatarOpen(false);
              openExtensions();
            }}
          >
            <Puzzle aria-hidden="true" size={15} strokeWidth={1.8} />
          </button>
        </div>
        <div className="md-footer-center">
          {tab === "workshop" ? (
            <StudioModeBar
              mode={mode}
              page={barPage}
              pageCount={barPageCount}
              locked={barLocked}
              disabled={barDisabled}
              onMode={setMode}
              onMove={barMove}
              onEdit={barEdit}
              onToggleLock={barToggleLock}
            />
          ) : (
            <button type="button" className="md-footer-hint" title="返回创作" onClick={() => select("workshop")}>
              Esc 返回创作
            </button>
          )}
        </div>
        <div className="md-footer-right">
          <button
            type="button"
            className="md-footer-button md-footer-task"
            aria-label="任务"
            title="任务"
            onClick={() => select("schedule")}
          >
            <CalendarDays aria-hidden="true" size={15} strokeWidth={1.8} />
            <span>{busy ? "创作中" : "任务"}</span>
          </button>
        </div>
      </footer>
      <StudioSettingsDialog
        open={settingsOpen}
        onClose={closeSettings}
        onOpenExtensions={() => {
          closeSettings();
          openExtensions();
        }}
      />
      <ExtensionCenter open={extensionsOpen} onClose={closeExtensions} />
      <StudioFinderDialog open={finderOpen} onClose={closeFinder} />
    </div>
  );
}
