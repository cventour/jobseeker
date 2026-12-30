import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

requestAnimationFrame(() => {
  if ("__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/core").then(({ invoke }) =>
      invoke("mark_first_paint").catch(() => undefined),
    );
  }
});
