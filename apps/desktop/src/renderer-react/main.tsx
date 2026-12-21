
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./styles/llm-switcher.css";
import "./styles/llm-hub-flat.css";
import { Studio } from "./story/Studio.tsx";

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
    <Studio />
  </StrictMode>,
);
import "./styles/creator.css";
