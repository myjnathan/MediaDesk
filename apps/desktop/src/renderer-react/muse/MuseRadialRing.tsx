// Contextual radial action ring around the figurine: mood previews, Motion
// Studio, tactile pet/poke and the dock/minimize cycle. Icons are Lucide
// vectors only; every colour comes from design tokens.

import {
  Brain,
  CircleDot,
  Eye,
  Heart,
  Moon,
  MousePointerClick,
  Orbit,
  PanelRightClose,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { MuseMoodState, MuseStageMode } from "../../../../../packages/core/src/muse-3d/types.ts";
import { stageModeLabel } from "./muse-stage-mode.ts";

export interface MuseRadialRingProps {
  mode: MuseStageMode;
  open: boolean;
  previewMood: MuseMoodState | null;
  onToggleOpen(): void;
  onPreview(mood: MuseMoodState): void;
  onOpenStudio(): void;
  onPet(): void;
  onPoke(): void;
  onCycleStage(): void;
}

const ICON_PROPS = { size: 15, strokeWidth: 1.8, "aria-hidden": true } as const;

export function MuseRadialRing({
  mode,
  open,
  previewMood,
  onToggleOpen,
  onPreview,
  onOpenStudio,
  onPet,
  onPoke,
  onCycleStage,
}: MuseRadialRingProps) {
  return (
    <>
      <button
        type="button"
        className="muse-ring-toggle"
        data-muse-ring-toggle
        aria-label="Muse 动作环"
        aria-expanded={open}
        onClick={onToggleOpen}
      >
        <CircleDot size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <div
        className="muse-radial-ring"
        data-muse-action-ring
        data-ring-open={open ? "true" : undefined}
      >
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="preview-idle"
          aria-label="预览休息"
          aria-pressed={previewMood === "idle"}
          onClick={() => onPreview("idle")}
        >
          <Moon {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="preview-curious"
          aria-label="预览好奇"
          aria-pressed={previewMood === "curious"}
          onClick={() => onPreview("curious")}
        >
          <Eye {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="preview-thinking"
          aria-label="预览思考"
          aria-pressed={previewMood === "thinking"}
          onClick={() => onPreview("thinking")}
        >
          <Brain {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="preview-celebrating"
          aria-label="预览庆祝"
          aria-pressed={previewMood === "celebrating"}
          onClick={() => onPreview("celebrating")}
        >
          <Sparkles {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="preview-alert"
          aria-label="预览警示"
          aria-pressed={previewMood === "alert"}
          onClick={() => onPreview("alert")}
        >
          <TriangleAlert {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="studio"
          aria-label="打开 Motion Studio"
          onClick={onOpenStudio}
        >
          <Orbit {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="pet"
          aria-label="抚摸 Muse"
          onClick={onPet}
        >
          <Heart {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="poke"
          aria-label="轻点 Muse"
          onClick={onPoke}
        >
          <MousePointerClick {...ICON_PROPS} />
        </button>
        <button
          type="button"
          className="muse-ring-item"
          data-muse-action="dock"
          aria-label={stageModeLabel(mode)}
          onClick={onCycleStage}
        >
          <PanelRightClose {...ICON_PROPS} />
        </button>
      </div>
    </>
  );
}
