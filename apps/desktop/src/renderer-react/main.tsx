import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./styles/shell.css";
import "./styles/panes.css";
import "./styles/queue.css";
import "./styles/calendar.css";
import "./styles/ideas.css";
import "./styles/content-mix.css";
import "./styles/bulk-import.css";
import "./styles/wechat.css";
import "./styles/automation.css";
import "./styles/muse.css";
import "./styles/muse-studio.css";
import "./styles/illustration.css";
import "./styles/import.css";
import "./styles/library.css";
import "./styles/focus-mode.css";
import "./styles/follow-card.css";
import "./styles/brand-kit.css";
import "./styles/hashtag.css";
import "./styles/proofread.css";
import "./styles/viral-topics.css";
import "./styles/companion-sidebar.css";
import "./styles/layout-redesign.css";
import { App } from "./App.tsx";

function platformId(): "darwin" | "win32" | "linux" {
  const probe = `${navigator.platform} ${navigator.userAgent}`;
  if (/mac/i.test(probe)) return "darwin";
  if (/win/i.test(probe)) return "win32";
  return "linux";
}

document.body.dataset.shell = "react";
document.body.dataset.platform = platformId();

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root container for the React shell");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
