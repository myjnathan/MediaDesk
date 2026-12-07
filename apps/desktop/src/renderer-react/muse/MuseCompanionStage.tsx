// One persistent figurine for the whole app. The overlay never unmounts: tab
// navigation only changes the measured slot (hero / dock / corner) and the
// expanded Motion Studio rect, and the single canvas springs between them.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MuseMoodState, MuseStageMode } from "../../../../../packages/core/src/muse-3d/types.ts";
import { useShellStore } from "../app-state.ts";
import { useMuseStore } from "../stores/muse-store.ts";
import { MuseScene } from "./MuseScene.tsx";
import { MuseRadialRing } from "./MuseRadialRing.tsx";
import { MuseStudioShell } from "./MuseStudioShell.tsx";
import {
  MUSE_PREVIEW_DURATION_MS,
  cycleStageMode,
  effectiveMuseMood,
  resolveStageMode,
  type MuseStageOverride,
} from "./muse-stage-mode.ts";

interface PreviewPose {
  mood: MuseMoodState;
  nonce: number;
}

interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function viewportRect(mode: MuseStageMode): StageRect | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (mode === "studio") {
    const width = Math.min(900, Math.max(420, vw * 0.86));
    const height = Math.min(640, Math.max(360, vh * 0.78));
    return { left: (vw - width) / 2, top: (vh - height) / 2, width, height };
  }
  if (mode === "dock") {
    const width = Math.min(340, Math.max(240, vw * 0.26));
    const height = Math.min(240, Math.max(180, vh * 0.28));
    return { left: vw - width - 32, top: 96, width, height };
  }
  if (mode === "corner") {
    const width = 180;
    const height = 156;
    return { left: vw - width - 28, top: vh - height - 28, width, height };
  }
  return null;
}

export function MuseCompanionStage() {
  const activeTab = useShellStore((state) => state.activeTab);
  const liveMood = useMuseStore((state) => state.mood);
  const lastTransition = useMuseStore((state) => state.lastTransition);
  const finish = useMuseStore((state) => state.finish);
  const reducedMotion = useMuseStore((state) => state.reducedMotion);
  const orbitLocked = useMuseStore((state) => state.orbitLocked);
  const dispatch = useMuseStore((state) => state.dispatch);
  const setFinish = useMuseStore((state) => state.setFinish);
  const setReducedMotion = useMuseStore((state) => state.setReducedMotion);
  const setOrbitLocked = useMuseStore((state) => state.setOrbitLocked);
  const poke = useMuseStore((state) => state.poke);
  const pet = useMuseStore((state) => state.pet);

  const [override, setOverride] = useState<MuseStageOverride>(null);
  const [preview, setPreview] = useState<PreviewPose | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [ringOpen, setRingOpen] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const previewNonce = useRef(0);

  const mode = resolveStageMode(activeTab, override, studioOpen);
  const previewMood = preview?.mood ?? null;
  const renderedMood = effectiveMuseMood(liveMood, previewMood);

  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => setPreview(null), MUSE_PREVIEW_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [preview]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let raf = 0;
    let observer: ResizeObserver | null = null;

    const apply = (rect: StageRect) => {
      frame.style.setProperty("--muse-stage-x", `${Math.round(rect.left)}px`);
      frame.style.setProperty("--muse-stage-y", `${Math.round(rect.top)}px`);
      frame.style.setProperty("--muse-stage-w", `${Math.round(rect.width)}px`);
      frame.style.setProperty("--muse-stage-h", `${Math.round(rect.height)}px`);
    };

    const slotId = override === "hero" ? "today" : activeTab;
    const measureSlot = () => {
      const slot = document.querySelector<HTMLElement>(`[data-muse-slot-id="${slotId}"]`);
      if (!slot) return;
      const rect = slot.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      apply({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };

    const measure = () => {
      raf = 0;
      // Tab-driven stages dock into their measured pane slot; only an explicit
      // ring override (or Motion Studio) anchors to the viewport.
      const fixed = studioOpen
        ? viewportRect("studio")
        : override && override !== "hero"
          ? viewportRect(override)
          : null;
      if (fixed) apply(fixed);
      else measureSlot();
    };
    const scheduleMeasure = () => {
      if (raf === 0) raf = requestAnimationFrame(measure);
    };

    scheduleMeasure();
    if (!studioOpen && (override === null || override === "hero")) {
      const slot = document.querySelector<HTMLElement>(`[data-muse-slot-id="${slotId}"]`);
      if (slot) {
        observer = new ResizeObserver(scheduleMeasure);
        observer.observe(slot);
      }
    }
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
    };
  }, [activeTab, override, studioOpen, mode]);

  const showPreview = (mood: MuseMoodState) => {
    previewNonce.current += 1;
    setPreview({ mood, nonce: previewNonce.current });
  };
  const handlePet = () => {
    setPreview(null);
    pet();
  };
  const handlePoke = () => {
    setPreview(null);
    poke();
  };
  const openStudio = () => {
    setPreview(null);
    setRingOpen(false);
    setStudioOpen(true);
  };
  const closeStudio = () => setStudioOpen(false);

  return (
    <>
      {studioOpen ? (
        <button
          type="button"
          className="muse-studio-backdrop"
          aria-label="关闭 Motion Studio"
          onClick={closeStudio}
        />
      ) : null}
      <div
        ref={frameRef}
        className={`muse-companion muse-companion--${mode}`}
        data-muse-companion
        data-muse-stage-mode={mode}
        data-muse-live-mood={liveMood}
        data-muse-preview={previewMood ?? ""}
        data-muse-dock={override ?? "auto"}
        data-muse-finish={finish}
        data-muse-reduced-motion={reducedMotion ? "true" : "false"}
        data-muse-orbit-locked={orbitLocked ? "true" : "false"}
      >
        <MuseScene
          finish={finish}
          mood={renderedMood}
          reducedMotion={reducedMotion}
          orbitLocked={orbitLocked}
          onPoke={handlePoke}
          onPet={handlePet}
          className="muse-companion-scene"
        >
          {studioOpen ? (
            <MuseStudioShell
              mood={liveMood}
              transition={lastTransition}
              finish={finish}
              reducedMotion={reducedMotion}
              orbitLocked={orbitLocked}
              onTrigger={dispatch}
              onFinish={setFinish}
              onToggleReducedMotion={() => setReducedMotion(!reducedMotion)}
              onToggleOrbitLock={() => setOrbitLocked(!orbitLocked)}
              onClose={closeStudio}
            />
          ) : (
            <MuseRadialRing
              mode={mode}
              open={ringOpen}
              previewMood={previewMood}
              onToggleOpen={() => setRingOpen((value) => !value)}
              onPreview={showPreview}
              onOpenStudio={openStudio}
              onPet={handlePet}
              onPoke={handlePoke}
              onCycleStage={() => setOverride(cycleStageMode(mode))}
            />
          )}
        </MuseScene>
      </div>
    </>
  );
}
