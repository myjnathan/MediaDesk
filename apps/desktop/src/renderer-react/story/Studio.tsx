import { useCallback, useEffect, useRef, useState } from "react";
import { Globe, Plus, Puzzle, Search, Settings2 } from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { ExtensionCenter } from "../components/extensions/ExtensionCenter.tsx";
import { TabBar } from "../components/TabBar.tsx";
import { StoryDesk } from "./StoryDesk.tsx";
import { StudioAvatarMenu } from "./StudioAvatarMenu.tsx";
import { StudioFinderDialog } from "./StudioFinderDialog.tsx";
import { StudioSettingsDialog } from "./StudioSettingsDialog.tsx";
import { modeForKey } from "./mode-shortcuts.ts";
import { useStudioStore } from "./studio-store.ts";
import "./studio.css";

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
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [web, setWeb] = useState(false);
  const [busy, working] = useState(false);
  const [reset, clear] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const closeFinder = useCallback(() => setFinderOpen(false), []);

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
  }, [avatarOpen, settingsOpen, extensionsOpen, finderOpen, openSettings, setMode]);

  return (
    <div
      ref={root}
      className={"md-studio studio-theme-" + theme}
      data-studio-mode={mode}
    >
      <div className="md-top">
        <strong><i aria-hidden="true" />MediaDesk</strong>
        <TabBar activeTab={tab} onSelect={select} />
        <nav>
          <button
            id="studio-finder-button"
            type="button"
            title="查找 (⌘K)"
            aria-label="查找"
            aria-keyshortcuts="Meta+K Control+K"
            aria-haspopup="dialog"
            aria-expanded={finderOpen}
            onClick={() => {
              setAvatarOpen(false);
              setFinderOpen(true);
            }}
          >
            <Search aria-hidden="true" size={17} strokeWidth={1.8} />
            <span className="md-hide-narrow">查找 ⌘K</span>
          </button>
          {tab === "workshop" && (
            <button type="button" aria-pressed={web} disabled={busy} onClick={() => setWeb(!web)}>
              <Globe aria-hidden="true" size={17} strokeWidth={1.8} />
              <span className="md-hide-narrow">网页</span>
            </button>
          )}
          <button
            type="button"
            title="新创作"
            aria-label="新创作"
            disabled={busy}
            onClick={() => {
              select("workshop");
              clear((n) => n + 1);
            }}
          >
            <Plus aria-hidden="true" size={16} strokeWidth={1.8} />
            <span className="md-hide-narrow">新创作</span>
          </button>
          <button
            type="button"
            title="技能、搜索与记忆"
            aria-label="扩展"
            onClick={() => {
              setAvatarOpen(false);
              openExtensions();
            }}
          >
            <Puzzle aria-hidden="true" size={17} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            title="设置 (⌘,)"
            aria-label="设置"
            aria-haspopup="dialog"
            onClick={() => {
              setAvatarOpen(false);
              openSettings();
            }}
          >
            <Settings2 aria-hidden="true" size={18} strokeWidth={1.8} />
            <span className="md-hide-narrow">设置</span>
          </button>
          <StudioAvatarMenu open={avatarOpen} onOpenChange={setAvatarOpen} />
        </nav>
      </div>
      <StoryDesk
        tab={tab}
        web={web}
        closeWeb={() => setWeb(false)}
        active={tab === "workshop" && !settingsOpen && !extensionsOpen && !avatarOpen}
        reset={reset}
        working={working}
      />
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
