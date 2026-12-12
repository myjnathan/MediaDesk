// Compact frosted strip pinned to the top of the pet stage: the live mood on the
// left, the three fluffy companions on the right. Token colours only.

import type { MuseMoodState, MusePetSkin } from "../../../../../packages/core/src/muse-3d/types.ts";
import { MUSE_SKIN_OPTIONS, musePetStatusLabel } from "./muse-studio-model.ts";

export interface MusePetBarProps {
  mood: MuseMoodState;
  skin: MusePetSkin;
  onSkin(skin: MusePetSkin): void;
}

export function MusePetBar({ mood, skin, onSkin }: MusePetBarProps) {
  return (
    <div className="muse-pet-bar" data-muse-pet-bar>
      <span className="muse-pet-status" data-muse-pet-status={mood}>
        <span className="muse-pet-status-dot" aria-hidden="true" />
        {musePetStatusLabel(mood)}
      </span>
      <div className="muse-skin-switcher" role="group" aria-label="宠物皮肤">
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
  );
}
