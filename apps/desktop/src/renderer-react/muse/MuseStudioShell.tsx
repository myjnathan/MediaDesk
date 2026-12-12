// Expanded 360° Motion Studio: live SVG state graph, nine-state choreography
// deck, three finish modes and the orbit-lock / reduced-motion switches. The
// figurine canvas itself is the same persistent scene underneath.

import {
  Brain,
  CircleDot,
  Ear,
  Eye,
  Lock,
  Moon,
  Orbit,
  PartyPopper,
  PenLine,
  RefreshCw,
  TriangleAlert,
  Wind,
  X,
} from "lucide-react";
import type {
  MuseInteractionEvent,
  MuseMaterialFinish,
  MuseMoodState,
  MusePetSkin,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { MuseStateGraph } from "./MuseStateGraph.tsx";
import {
  MUSE_FINISH_OPTIONS,
  MUSE_SKIN_OPTIONS,
  MUSE_TRIGGER_DECK,
  type MuseGraphTransition,
} from "./muse-studio-model.ts";

const ICON = { size: 14, strokeWidth: 1.8, "aria-hidden": true } as const;

const TRIGGER_ICONS: Record<MuseMoodState, typeof Moon> = {
  idle: CircleDot,
  curious: Eye,
  listening: Ear,
  thinking: Brain,
  writing: PenLine,
  syncing: RefreshCw,
  celebrating: PartyPopper,
  alert: TriangleAlert,
  sleeping: Moon,
};

export interface MuseStudioShellProps {
  mood: MuseMoodState;
  transition: MuseGraphTransition | null;
  finish: MuseMaterialFinish;
  skin: MusePetSkin;
  reducedMotion: boolean;
  orbitLocked: boolean;
  onTrigger(event: MuseInteractionEvent): void;
  onFinish(finish: MuseMaterialFinish): void;
  onSkin(skin: MusePetSkin): void;
  onToggleReducedMotion(): void;
  onToggleOrbitLock(): void;
  onClose(): void;
}

export function MuseStudioShell({
  mood,
  transition,
  finish,
  skin,
  reducedMotion,
  orbitLocked,
  onTrigger,
  onFinish,
  onSkin,
  onToggleReducedMotion,
  onToggleOrbitLock,
  onClose,
}: MuseStudioShellProps) {
  return (
    <div className="muse-studio-shell" data-muse-studio>
      <div className="muse-studio-head">
        <span className="muse-studio-mark">
          <Orbit size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div>
          <h3>Motion Studio</h3>
          <p>实时状态图谱 · 九态编排 · 材质与动效</p>
        </div>
        <button
          type="button"
          className="btn small"
          data-muse-studio-close
          aria-label="关闭 Motion Studio"
          onClick={onClose}
        >
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
          关闭
        </button>
      </div>

      <section
        className="muse-studio-panel muse-studio-graph"
        aria-label="实时互动状态图"
        data-muse-graph-panel
      >
        <h4>互动状态图</h4>
        <MuseStateGraph mood={mood} transition={transition} />
        <p className="muse-studio-hint">高亮为当前心情，连线为最近一次迁移。</p>
      </section>

      <section className="muse-studio-panel muse-studio-controls" aria-label="编排控制台">
        <div className="muse-studio-group">
          <h4>材质</h4>
          <div className="muse-finish-switcher" role="group" aria-label="材质切换">
            {MUSE_FINISH_OPTIONS.map((option) => (
              <button
                key={option.finish}
                type="button"
                className="muse-finish-option"
                data-muse-finish-option={option.finish}
                aria-pressed={finish === option.finish}
                onClick={() => onFinish(option.finish)}
              >
                <span
                  className={`muse-finish-swatch muse-finish-swatch--${option.finish}`}
                  aria-hidden="true"
                />
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="muse-studio-group">
          <h4>宠物皮肤</h4>
          <div className="muse-skin-switcher" role="group" aria-label="宠物皮肤切换">
            {MUSE_SKIN_OPTIONS.map((option) => (
              <button
                key={option.skin}
                type="button"
                className="muse-skin-option"
                data-muse-skin-option={option.skin}
                aria-pressed={skin === option.skin}
                onClick={() => onSkin(option.skin)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="muse-studio-group">
          <h4>动效</h4>
          <div className="muse-toggle-row">
            <button
              type="button"
              className="muse-toggle"
              role="switch"
              aria-checked={reducedMotion}
              data-muse-toggle="reduced-motion"
              onClick={onToggleReducedMotion}
            >
              <Wind {...ICON} />
              减弱动态
              <span className="muse-toggle-state">{reducedMotion ? "开" : "关"}</span>
            </button>
            <button
              type="button"
              className="muse-toggle"
              role="switch"
              aria-checked={orbitLocked}
              data-muse-toggle="orbit-lock"
              onClick={onToggleOrbitLock}
            >
              <Lock {...ICON} />
              锁定环绕
              <span className="muse-toggle-state">{orbitLocked ? "开" : "关"}</span>
            </button>
          </div>
        </div>

        <div className="muse-studio-group">
          <h4>编排触发</h4>
          <div className="muse-trigger-deck" role="group" aria-label="九态编排触发">
            {MUSE_TRIGGER_DECK.map((trigger) => {
              const Icon = TRIGGER_ICONS[trigger.mood];
              return (
                <button
                  key={trigger.mood}
                  type="button"
                  className="muse-trigger"
                  data-muse-trigger={trigger.mood}
                  aria-pressed={mood === trigger.mood}
                  title={trigger.event.type}
                  onClick={() => onTrigger(trigger.event)}
                >
                  <Icon {...ICON} />
                  {trigger.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
