import type { PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronUp, GripHorizontal } from "lucide-react";
import { useLayoutStore } from "../stores/layout-store.ts";
import { ChatPanel } from "./workshop/ChatPanel.tsx";

type FloatResizeEdge = "e" | "w" | "s" | "se";

function startPointerDrag(
  event: ReactPointerEvent<HTMLElement>,
  onMove: (dx: number, dy: number) => void,
  cursorClass: string,
): void {
  if (event.button !== 0) return;
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  document.body.dataset.layoutDrag = cursorClass;

  const handleMove = (moveEvent: PointerEvent) => {
    onMove(moveEvent.clientX - startX, moveEvent.clientY - startY);
  };
  const handleUp = () => {
    delete document.body.dataset.layoutDrag;
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerup", handleUp);
    window.removeEventListener("pointercancel", handleUp);
  };

  window.addEventListener("pointermove", handleMove);
  window.addEventListener("pointerup", handleUp);
  window.addEventListener("pointercancel", handleUp);
}

// Persistent left rail (or macOS floating HUD) shared across all tabs:
// the Muse companion on top, the Pi AI chat below, with smooth drag handles.
export function CompanionSidebar() {
  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const petHeight = useLayoutStore((state) => state.petHeight);
  const petCollapsed = useLayoutStore((state) => state.petCollapsed);
  const floatRect = useLayoutStore((state) => state.floatRect);
  const setSidebarWidth = useLayoutStore((state) => state.setSidebarWidth);
  const resetSidebarWidth = useLayoutStore((state) => state.resetSidebarWidth);
  const setPetHeight = useLayoutStore((state) => state.setPetHeight);
  const resetPetHeight = useLayoutStore((state) => state.resetPetHeight);
  const togglePetCollapsed = useLayoutStore((state) => state.togglePetCollapsed);
  const setFloatRect = useLayoutStore((state) => state.setFloatRect);
  const toggleSidebarFloat = useLayoutStore((state) => state.toggleSidebarFloat);

  const isFloating = sidebarMode === "floating";
  const isDockRight = sidebarMode === "dock-right";

  const onSidebarResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const originWidth = sidebarWidth;
    // Left handle (dock-right) widens on a leftward drag, so invert dx.
    const direction = isDockRight ? -1 : 1;
    startPointerDrag(event, (dx) => setSidebarWidth(originWidth + dx * direction), "col");
  };

  const onPetResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const originHeight = petHeight;
    startPointerDrag(event, (_dx, dy) => setPetHeight(originHeight + dy), "row");
  };

  const onFloatMoveDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = { ...floatRect };
    startPointerDrag(
      event,
      (dx, dy) => setFloatRect({ ...origin, x: origin.x + dx, y: origin.y + dy }),
      "move",
    );
  };

  const onFloatResizeDown = (edge: FloatResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = { ...floatRect };
    startPointerDrag(
      event,
      (dx, dy) => {
        if (edge === "e") {
          setFloatRect({ ...origin, width: origin.width + dx });
        } else if (edge === "w") {
          const nextWidth = origin.width - dx;
          const deltaX = origin.width - Math.max(300, Math.min(720, nextWidth));
          setFloatRect({ ...origin, x: origin.x + deltaX, width: nextWidth });
        } else if (edge === "s") {
          setFloatRect({ ...origin, height: origin.height + dy });
        } else {
          setFloatRect({ ...origin, width: origin.width + dx, height: origin.height + dy });
        }
      },
      edge === "se" ? "nwse" : edge === "s" ? "row" : "col",
    );
  };

  return (
    <aside
      className={`companion-sidebar${isFloating ? " is-floating" : ""}`}
      data-sidebar-mode={sidebarMode}
      aria-label="Muse 陪伴与 AI 对话"
    >
      {isFloating ? (
        <div
          id="sidebar-float-handle"
          className="sidebar-float-grip"
          title="按住拖动位置，双击恢复停靠"
          onPointerDown={onFloatMoveDown}
          onDoubleClick={toggleSidebarFloat}
        >
          <GripHorizontal aria-hidden="true" size={14} strokeWidth={1.8} />
          <span>拖动移动浮窗 · 双击停靠左侧</span>
        </div>
      ) : null}

      {petCollapsed ? (
        <div id="pet-collapsed-pill" className="pet-collapsed-pill">
          <span className="pet-collapsed-dot" aria-hidden="true" />
          <span className="pet-collapsed-label">Muse 陪伴中</span>
          <button
            id="btn-pet-expand"
            type="button"
            className="pet-collapsed-expand"
            title="展开 Muse 陪伴"
            aria-label="展开 Muse 陪伴"
            onClick={togglePetCollapsed}
          >
            <ChevronDown aria-hidden="true" size={14} strokeWidth={2} />
          </button>
        </div>
      ) : (
        <>
          <div
            className="muse-slot muse-slot--companion"
            data-muse-slot
            data-muse-slot-id="companion"
            aria-hidden="true"
          />

          <div
            id="pet-chat-resize-handle"
            className="pet-chat-resize-handle"
            role="separator"
            aria-orientation="horizontal"
            aria-label="调整宠物区与对话区高度"
            aria-valuenow={petHeight}
            tabIndex={0}
            title="上下拖动调整对话区高度，双击重置"
            onPointerDown={onPetResizeDown}
            onDoubleClick={resetPetHeight}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setPetHeight(petHeight - 16);
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setPetHeight(petHeight + 16);
              }
            }}
          >
            <button
              id="btn-pet-collapse"
              type="button"
              className="pet-collapse-toggle"
              title="折叠 Muse 陪伴为状态条"
              aria-label="折叠 Muse 陪伴"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                togglePetCollapsed();
              }}
            >
              <ChevronUp aria-hidden="true" size={12} strokeWidth={2} />
            </button>
          </div>
        </>
      )}

      <ChatPanel />

      {!isFloating ? (
        <div
          id="sidebar-resize-handle"
          className="sidebar-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整左侧对话栏宽度"
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          title="左右拖动调整对话栏宽度，双击重置"
          onPointerDown={onSidebarResizeDown}
          onDoubleClick={resetSidebarWidth}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const widen = isDockRight
              ? event.key === "ArrowLeft"
              : event.key === "ArrowRight";
            setSidebarWidth(sidebarWidth + (widen ? 24 : -24));
          }}
        />
      ) : (
        <>
          <div
            className="sidebar-float-resize sidebar-float-resize-w"
            aria-hidden="true"
            onPointerDown={onFloatResizeDown("w")}
          />
          <div
            className="sidebar-float-resize sidebar-float-resize-e"
            aria-hidden="true"
            onPointerDown={onFloatResizeDown("e")}
          />
          <div
            className="sidebar-float-resize sidebar-float-resize-s"
            aria-hidden="true"
            onPointerDown={onFloatResizeDown("s")}
          />
          <div
            id="sidebar-float-resize-se"
            className="sidebar-float-resize sidebar-float-resize-se"
            title="拖动调整浮窗大小"
            aria-hidden="true"
            onPointerDown={onFloatResizeDown("se")}
          />
        </>
      )}
    </aside>
  );
}
