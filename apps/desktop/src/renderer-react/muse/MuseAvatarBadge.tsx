// Floating circular Muse avatar: a 64px anchor slot for the persistent
// companion overlay, a tiny nameplate, and a clean glass popover holding the
// mood/skin switcher plus the collapse action. Token colours only.

import { useEffect, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";
import { useLayoutStore } from "../stores/layout-store.ts";
import { useMuseStore } from "../stores/muse-store.ts";
import { MusePetBar } from "./MusePetBar.tsx";

export function MuseAvatarBadge() {
  const skin = useMuseStore((state) => state.skin);
  const mood = useMuseStore((state) => state.mood);
  const setSkin = useMuseStore((state) => state.setSkin);
  const togglePetCollapsed = useLayoutStore((state) => state.togglePetCollapsed);

  const [open, setOpen] = useState(false);
  const badgeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const badge = badgeRef.current;
      if (badge && event.target instanceof Node && badge.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="muse-avatar-badge muse-avatar-badge--compact" ref={badgeRef}>
      <div
        className="muse-slot muse-slot--companion"
        data-muse-slot
        data-muse-slot-id="companion"
        aria-hidden="true"
      />
      <button
        id="btn-muse-nameplate"
        type="button"
        className="muse-nameplate"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={open ? "收起 Muse 菜单" : "打开 Muse 菜单"}
        onClick={() => setOpen((value) => !value)}
      >
        Muse
      </button>
      {open ? (
        <div className="muse-avatar-popover" role="dialog" aria-label="Muse 陪伴">
          <div className="muse-avatar-popover-head">
            <span className="muse-avatar-popover-title">Muse 陪伴</span>
            <button
              id="btn-pet-collapse"
              type="button"
              className="muse-avatar-collapse"
              title="收起陪伴为状态条"
              aria-label="收起陪伴"
              onClick={() => {
                setOpen(false);
                togglePetCollapsed();
              }}
            >
              <ChevronUp aria-hidden="true" size={12} strokeWidth={2} />
              <span>收起陪伴</span>
            </button>
          </div>
          <MusePetBar mood={mood} skin={skin} onSkin={setSkin} />
        </div>
      ) : null}
    </div>
  );
}
