import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./styles/shell.css";
import { App } from "./App.tsx";

document.body.dataset.shell = "react";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root container for the React shell");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
