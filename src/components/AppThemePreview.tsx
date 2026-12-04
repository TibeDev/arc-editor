import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { scopeAppThemeCssForPreview } from "../lib/appThemes";
import type { AppThemeDefinition } from "../lib/settings";
import previewCss from "./AppThemePreview.css?inline";

export default function AppThemePreview({ theme, css }: { theme: AppThemeDefinition; css: string }) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const [shadowRoot, setShadowRoot] = useState<ShadowRoot | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setShadowRoot(host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  }, []);

  const scopedCss = `${previewCss}\n${scopeAppThemeCssForPreview(css, theme.id)}`;
  return (
    <span ref={hostRef} className="app-theme-card-preview-host" aria-hidden="true">
      {shadowRoot && createPortal(
        <>
          <style>{scopedCss}</style>
          <span
            className={`app-shell app-theme-card-preview app-theme-${theme.id}`}
            style={theme.interfaceFont ? { fontFamily: theme.interfaceFont } : undefined}
          >
            <span className="titlebar app-theme-preview-titlebar">
              <i />
              <i />
            </span>
            <span className="tab-strip app-theme-preview-tabs">
              <span className="editor-tab active">App.tsx</span>
              <span className="editor-tab">index.tsx</span>
            </span>
            <span className="app-theme-preview-body">
              <span className="app-theme-preview-tree">
                <span className="tree-row">src</span>
                <span className="tree-row selected">App.tsx</span>
              </span>
              <span className="app-theme-preview-canvas">
                <span className="action-button action-button--compact">+</span>
              </span>
            </span>
          </span>
        </>,
        shadowRoot,
      )}
    </span>
  );
}
