import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./ui/shell.css";
import "./ui/workspace.css";
import "./ui/archive.css";
import "./ui/pages.css";
import "./ui/candidate-review.css";
import "./ui/dsh-workbench-surface.css";
import { AppShell } from "./ui/AppShell.tsx";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root container for the React shell");

createRoot(container).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
