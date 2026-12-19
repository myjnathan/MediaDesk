import type { PointerEvent as ReactPointerEvent } from "react";
import {
  ChevronDown,
  GripHorizontal,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  RotateCcw,
  Square,
} from "lucide-react";
import { useLayoutStore } from "../stores/layout-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { MuseAvatarBadge } from "../muse/MuseAvatarBadge.tsx";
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
// a floating glass head pins the circular Muse avatar and the chat/sidebar
// controls, while the chat stream flows full-height beneath it.
export function CompanionSidebar() {
  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const petCollapsed = useLayoutStore((state) => state.petCollapsed);
  const floatRect = useLayoutStore((state) => state.floatRect);
  const setSidebarWidth = useLayoutStore((state) => state.setSidebarWidth);
  const resetSidebarWidth = useLayoutStore((state) => state.resetSidebarWidth);
  const togglePetCollapsed = useLayoutStore((state) => state.togglePetCollapsed);
  const setFloatRect = useLayoutStore((state) => state.setFloatRect);
  const toggleSidebarFloat = useLayoutStore((state) => state.toggleSidebarFloat);
  const toggleSidebarWide = useLayoutStore((state) => state.toggleSidebarWide);
  const toggleSidebarSide = useLayoutStore((state) => state.toggleSidebarSide);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);
  const resetChat = useWorkshopStore((state) => state.resetChat);
  const stopChat = useWorkshopStore((state) => state.stopChat);

  const isFloating = sidebarMode === "floating";
  const isDockRight = sidebarMode === "dock-right";
  const isWide = sidebarWidth >= 430;

  const onSidebarResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const originWidth = sidebarWidth;
    // Left handle (dock-right) widens on a leftward drag, so invert dx.
    const direction = isDockRight ? -1 : 1;
    startPointerDrag(event, (dx) => setSidebarWidth(originWidth + dx * direction), "col");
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
      <div className="companion-floating-head">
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

        <div className="companion-floating-row">
          <div className="companion-floating-zone companion-floating-zone--start">
            {!isFloating ? (
              <button
                id="btn-sidebar-widen"
                type="button"
                className="companion-head-btn"
                title={isWide ? "恢复标准宽度" : "展开更宽对话区"}
                aria-label={isWide ? "恢复标准宽度" : "展开更宽对话区"}
                onClick={toggleSidebarWide}
              >
                {isWide ? (
                  <Minimize2 aria-hidden="true" size={13} strokeWidth={1.8} />
                ) : (
                  <Maximize2 aria-hidden="true" size={13} strokeWidth={1.8} />
                )}
              </button>
            ) : null}
            <button
              id="btn-sidebar-float"
              type="button"
              className="companion-head-btn"
              title={isFloating ? "停靠到左侧" : "切换为自由浮窗（可任意拖动位置与大小）"}
              aria-label={isFloating ? "停靠到左侧" : "切换自由浮窗"}
              aria-pressed={isFloating}
              onClick={toggleSidebarFloat}
            >
              {isFloating ? (
                <PanelLeft aria-hidden="true" size={13} strokeWidth={1.8} />
              ) : (
                <PictureInPicture2 aria-hidden="true" size={13} strokeWidth={1.8} />
              )}
            </button>
          </div>

          <div className="companion-floating-center">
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
              <MuseAvatarBadge />
            )}
          </div>

          <div className="companion-floating-zone companion-floating-zone--end">
            <button
              id="btn-chat-reset"
              type="button"
              className="companion-head-btn"
              title="新会话"
              aria-label="新会话"
              onClick={() => void resetChat()}
            >
              <RotateCcw aria-hidden="true" size={13} strokeWidth={1.8} />
            </button>
            <button
              id="btn-chat-stop"
              type="button"
              className="companion-head-btn"
              title={chatBusy ? "停止中…" : "停止生成"}
              aria-label={chatBusy ? "停止中…" : "停止生成"}
              onClick={() => void stopChat()}
              disabled={!chatBusy}
            >
              <Square aria-hidden="true" size={11} strokeWidth={1.8} />
            </button>
            {!isFloating ? (
              <button
                id="btn-sidebar-side"
                type="button"
                className="companion-head-btn"
                title={isDockRight ? "停靠左侧" : "停靠右侧（可向左拉宽）"}
                aria-label={isDockRight ? "停靠左侧" : "停靠右侧"}
                aria-pressed={isDockRight}
                onClick={toggleSidebarSide}
              >
                {isDockRight ? (
                  <PanelLeft aria-hidden="true" size={13} strokeWidth={1.8} />
                ) : (
                  <PanelRight aria-hidden="true" size={13} strokeWidth={1.8} />
                )}
              </button>
            ) : null}
          </div>
        </div>
      </div>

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
