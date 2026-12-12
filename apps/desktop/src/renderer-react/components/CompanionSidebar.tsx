import { ChatPanel } from "./workshop/ChatPanel.tsx";

// Persistent left rail for every tab: the Muse companion on top, the AI chat
// below. The companion overlay measures the slot rect; nothing here remounts.
export function CompanionSidebar() {
  return (
    <aside className="companion-sidebar" aria-label="Muse 陪伴与 AI 对话">
      <div
        className="muse-slot muse-slot--companion"
        data-muse-slot
        data-muse-slot-id="companion"
        aria-hidden="true"
      />
      <ChatPanel />
    </aside>
  );
}
