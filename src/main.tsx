import "./lib/tauriTransport";
import { perfMark } from "./lib/perf";
perfMark("frontend_boot_start");
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { migrateStorageNamespace } from "./lib/settings";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/tailwind.css";
import "./styles/motion.css";
import "./styles/styles.css";

migrateStorageNamespace();
perfMark("storage_namespace_ready");
void document.fonts.load('400 13px Allo');
document.fonts.addEventListener("loadingdone", () => perfMark("fonts_ready"), {
  once: true,
});
perfMark("styles_ready");

const disableBrowserBehaviors = () => {
  window.addEventListener("contextmenu", (event) => event.preventDefault());

  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const modifier = event.ctrlKey || event.metaKey;
    if (event.key === "F5" || (modifier && (key === "r" || key === "p" || key === "u"))) {
      event.preventDefault();
    }
    const editable = event.target instanceof Element && event.target.closest("input, textarea, [contenteditable='true']");
    if (!editable && event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
    }
  });

  window.addEventListener("dragstart", (event) => {
    if (event.target instanceof Element && event.target.closest("[draggable='true']")) return;
    event.preventDefault();
  });
};

disableBrowserBehaviors();

async function start() {
  const params = new URLSearchParams(window.location.search);
  const gallery = import.meta.env.DEV && params.has("ui");
  const preview = import.meta.env.DEV && params.has("preview");
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("Missing #root element.");
  const root = ReactDOM.createRoot(rootElement);
  if (preview) {
    const { renderPreview } = await import("./dev/preview");
    await renderPreview(root, params);
    return;
  }
  if (gallery) {
    const { default: UiGallery } = await import("./ui/gallery/UiGallery");
    root.render(
      <React.StrictMode>
        <UiGallery />
      </React.StrictMode>,
    );
    return;
  }
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

// eslint-disable-next-line unicorn/prefer-top-level-await
void start();
