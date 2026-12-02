// Must stay the first import: records when JS starts, before React loads.
import { MEASURE_MODE, afterPaint, mark } from "./measure/marks";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { revealWindowWhenReady } from "./app/revealWindow";
import { installQuitHandler } from "./shared/lib/beforeQuit";
import { applyTheme, loadTheme } from "./shared/theme/theme";
import "./styles/global.css";

// Before first render to avoid a flash of the wrong theme.
const themeApplied = applyTheme(loadTheme());

// File drops reach the page as HTML events (see dragDropEnabled in tauri.conf.json).
// Outside a drop target the webview's default would open the file in place of the app.
// Text drags are left alone, so dropping text into a field still works.
for (const type of ["dragover", "drop"]) {
  window.addEventListener(type, (e) => {
    if ((e as DragEvent).dataTransfer?.types.includes("Files")) e.preventDefault();
  });
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

void revealWindowWhenReady(themeApplied);
installQuitHandler();
if (MEASURE_MODE) afterPaint(() => mark("shellPaint"));
