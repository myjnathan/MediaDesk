// One persistent fluffy companion anchored in the left sidebar across all tabs.
// Collapsing the sidebar gently tucks the companion into a compact corner card.

import { useLayoutEffect, useRef, useState } from "react";
import { useShellStore } from "../app-state.ts";
import { LAYOUT_CHANGE_EVENT, useLayoutStore } from "../stores/layout-store.ts";
import { useMuseStore } from "../stores/muse-store.ts";
import { MuseScene } from "./MuseScene.tsx";
import { MusePetBar } from "./MusePetBar.tsx";

interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const COMPACT_WIDTH_PX = 220;

function collapsedCornerRect(): StageRect {
  const width = 172;
  const height = 148;
  return {
    left: Math.max(16, window.innerWidth - width - 20),
    top: Math.max(64, window.innerHeight - height - 20),
    width,
    height,
  };
}

export function MuseCompanionStage() {
  const activeTab = useShellStore((state) => state.activeTab);
  const sidebarCollapsed = useShellStore((state) => state.sidebarCollapsed);
  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const petCollapsed = useLayoutStore((state) => state.petCollapsed);
  const mood = useMuseStore((state) => state.mood);
  const finish = useMuseStore((state) => state.finish);
  const skin = useMuseStore((state) => state.skin);
  const petImpulse = useMuseStore((state) => state.petImpulse);
  const reducedMotion = useMuseStore((state) => state.reducedMotion);
  const orbitLocked = useMuseStore((state) => state.orbitLocked);
  const setSkin = useMuseStore((state) => state.setSkin);
  const poke = useMuseStore((state) => state.poke);
  const pet = useMuseStore((state) => state.pet);

  const [compact, setCompact] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const mode = sidebarCollapsed ? "corner" : "hero";
  const stageCollapsed = petCollapsed && !sidebarCollapsed;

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
      setCompact(rect.width < COMPACT_WIDTH_PX);
    };

    const measure = () => {
      raf = 0;
      if (stageCollapsed) return;
      if (sidebarCollapsed) {
        apply(collapsedCornerRect());
        return;
      }
      const slot = document.querySelector<HTMLElement>('[data-muse-slot-id="companion"]');
      if (!slot) {
        apply(collapsedCornerRect());
        return;
      }
      const rect = slot.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) {
        apply(collapsedCornerRect());
        return;
      }
      apply({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };

    const scheduleMeasure = () => {
      if (raf === 0) raf = requestAnimationFrame(measure);
    };

    scheduleMeasure();
    if (!petCollapsed && !sidebarCollapsed) {
      const slot = document.querySelector<HTMLElement>('[data-muse-slot-id="companion"]');
      if (slot) {
        observer = new ResizeObserver(scheduleMeasure);
        observer.observe(slot);
      }
    }
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);
    window.addEventListener(LAYOUT_CHANGE_EVENT, scheduleMeasure);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
      window.removeEventListener(LAYOUT_CHANGE_EVENT, scheduleMeasure);
    };
  }, [activeTab, sidebarCollapsed, sidebarMode, petCollapsed]);

  return (
    <div
      ref={frameRef}
      className={`muse-companion muse-companion--${mode}${
        sidebarMode === "floating" && !sidebarCollapsed ? " is-floating" : ""
      }`}
      data-muse-companion
      data-muse-stage-mode={mode}
      data-muse-collapsed={stageCollapsed ? "true" : "false"}
      data-muse-floating={sidebarMode === "floating" ? "true" : "false"}
      data-muse-live-mood={mood}
      data-muse-finish={finish}
      data-muse-skin={skin}
      data-muse-compact={compact ? "true" : "false"}
      data-muse-reduced-motion={reducedMotion ? "true" : "false"}
      data-muse-orbit-locked={orbitLocked ? "true" : "false"}
    >
      <MuseScene
        finish={finish}
        skin={skin}
        impulse={petImpulse}
        mood={mood}
        reducedMotion={reducedMotion}
        orbitLocked={orbitLocked}
        onPoke={poke}
        onPet={pet}
        className="muse-companion-scene"
      >
        <MusePetBar mood={mood} skin={skin} onSkin={setSkin} />
      </MuseScene>
    </div>
  );
}
