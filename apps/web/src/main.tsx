import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/chat.css";
import "./styles/desktop.css";
import "./styles/scanner.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyTextSize, readTextSize } from "./textSize";

applyTextSize(readTextSize());

const root = document.getElementById("root");
if (!root) throw new Error("#root fehlt in index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
