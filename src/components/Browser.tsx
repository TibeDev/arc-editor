import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FolderOpen,
  Globe,
  Minus,
  Plus,
  RotateCw,
  X,
} from "lucide-react";
import { Button, EmptyState, IconButton, Input } from "../ui";
import "./Browser.css";

export type PreviewBrowserTab = {
  id: string;
  url: string;
  title: string;
};

export type PreviewTab = {
  key: string;
  tabs: PreviewBrowserTab[];
  activeId: string;
};

type Props = {
  tab: PreviewTab;
  workspace: string;
  active: boolean;
  focused: boolean;
  obscured: boolean;
  appZoom: number;
  onChange: (
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => void;
  onAddTab: (url?: string) => void;
  onCloseTab: (tabId: string) => void;
  onActivateTab: (tabId: string) => void;
  onClosePanel: () => void;
};

type TabViewProps = {
  panelKey: string;
  browserTab: PreviewBrowserTab;
  workspace: string;
  active: boolean;
  focused: boolean;
  obscured: boolean;
  appZoom: number;
  onChange: (patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>) => void;
};

type PreviewBounds = { x: number; y: number; width: number; height: number };

type PreviewNavigation = {
  label: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error?: string;
};

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 5;

// Moving a preview between split panes remounts it under the same label; never
// close the native webview while another mount still owns that label.
const livePreviewMounts = new Map<string, number>();
const pendingPreviewCloses = new Map<string, number>();

function retainPreview(label: string) {
  livePreviewMounts.set(label, (livePreviewMounts.get(label) ?? 0) + 1);
  const timer = pendingPreviewCloses.get(label);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    pendingPreviewCloses.delete(label);
  }
}

function releasePreview(label: string, close: () => void) {
  const remaining = (livePreviewMounts.get(label) ?? 0) - 1;
  if (remaining > 0) {
    livePreviewMounts.set(label, remaining);
    return;
  }
  livePreviewMounts.delete(label);
  const timer = window.setTimeout(() => {
    pendingPreviewCloses.delete(label);
    close();
  }, 0);
  pendingPreviewCloses.set(label, timer);
}

function normalizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(trimmed))
    return `http://${trimmed}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  return `https://${trimmed}`;
}

function previewLabel(key: string): string {
  return `preview-${key.replaceAll(/[^a-zA-Z0-9\-/_]/g, "-")}`;
}

function BrowserTabView({
  panelKey,
  browserTab,
  workspace,
  active,
  focused,
  obscured,
  appZoom,
  onChange,
}: TabViewProps) {
  const label = useMemo(
    () => previewLabel(`${panelKey}:${browserTab.id}`),
    [browserTab.id, panelKey],
  );
  const [draft, setDraft] = useState(browserTab.url);
  const [loading, setLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [serving, setServing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [urlFocused, setUrlFocused] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const visibleRef = useRef(false);
  const requestedUrl = useRef("");
  const ensurePromise = useRef<Promise<void> | null>(null);
  const browserTabRef = useRef(browserTab);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    browserTabRef.current = browserTab;
    onChangeRef.current = onChange;
  }, [browserTab, onChange]);

  // eslint-disable-next-line react/set-state-in-effect -- Syncs the URL draft with the active browserTab.
  useEffect(() => setDraft(browserTab.url), [browserTab.url]);

  const focusUrl = useCallback(() => {
    urlInput.current?.focus();
    urlInput.current?.select();
  }, []);

  useEffect(() => {
    if (!focused || browserTab.url) return;
    const frame = requestAnimationFrame(focusUrl);
    return () => cancelAnimationFrame(frame);
  }, [focused, browserTab.url, focusUrl]);

  const measure = useCallback((): PreviewBounds | null => {
    const element = stage.current;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const scale =
      (window.devicePixelRatio || 1) * (Number.isFinite(appZoom) && appZoom > 0 ? appZoom : 1);
    return {
      x: rect.x * scale,
      y: rect.y * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    };
  }, [appZoom]);

  const setVisible = useCallback(() => {
    if (!isTauri()) return;
    void invoke("preview_webview_set_visible", {
      label,
      visible: visibleRef.current && Boolean(measure()),
    }).catch(() => undefined);
  }, [label, measure]);

  const ensure = useCallback(
    (url: string) => {
      if (!isTauri() || !url) return;
      const bounds = measure();
      if (!bounds) return;
      const pending = invoke("preview_webview_ensure", { label, url, bounds })
        .then(() => setVisible())
        .catch((error_: unknown) => setError(String(error_)));
      ensurePromise.current = pending;
      void pending;
    },
    [label, measure, setVisible],
  );

  useEffect(() => {
    const start = () => setDragging(true);
    const end = () => setDragging(false);
    document.addEventListener("dragstart", start);
    document.addEventListener("dragend", end);
    document.addEventListener("drop", end);
    return () => {
      document.removeEventListener("dragstart", start);
      document.removeEventListener("dragend", end);
      document.removeEventListener("drop", end);
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    retainPreview(label);
    return () => {
      releasePreview(label, () => {
        const pending = ensurePromise.current;
        if (pending) {
          void (async () => {
            try {
              await pending;
            } finally {
              void invoke("preview_webview_close", { label }).catch(
                () => undefined,
              );
            }
          })();
        } else {
          void invoke("preview_webview_close", { label }).catch(
            () => undefined,
          );
        }
      });
    };
  }, [label]);

  useEffect(() => {
    if (!isTauri()) return;
    if (!active || !browserTab.url) return;
    if (requestedUrl.current === browserTab.url) return;
    requestedUrl.current = browserTab.url;
    ensure(browserTab.url);
  }, [active, ensure, browserTab.url]);

  useEffect(() => {
    visibleRef.current = Boolean(
      active && !obscured && !dragging && !urlFocused && browserTab.url,
    );
    setVisible();
  }, [active, obscured, dragging, setVisible, browserTab.url, urlFocused]);

  useEffect(() => {
    if (!isTauri()) return;
    const element = stage.current;
    let frame = 0;
    const update = () => {
      frame = 0;
      const bounds = measure();
      if (!bounds) {
        setVisible();
        return;
      }
      void invoke("preview_webview_set_bounds", { label, bounds }).catch(
        () => undefined,
      );
      setVisible();
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    schedule();
    const observer = new ResizeObserver(schedule);
    if (element) observer.observe(element);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [label, measure, setVisible]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const unlisten = [
      listen<PreviewNavigation>("preview:navigation", (event) => {
        if (cancelled || event.payload.label !== label) return;
        const update = event.payload;
        setLoading(update.loading);
        setCanGoBack(update.canGoBack);
        setCanGoForward(update.canGoForward);
        setLoadError(update.error ?? "");
        if (update.url) {
          requestedUrl.current = update.url;
          setDraft(update.url);
        }
        const patch: Partial<Pick<PreviewBrowserTab, "url" | "title">> = {};
        if (update.url && update.url !== browserTabRef.current.url) patch.url = update.url;
        const title = update.title.trim();
        if (title && title !== browserTabRef.current.title) patch.title = title.slice(0, 80);
        if (patch.url || patch.title) onChangeRef.current(patch);
      }),
      listen<{ label: string }>("preview:focus-url", (event) => {
        if (cancelled || event.payload.label !== label) return;
        setUrlFocused(true);
        if (isTauri())
          void invoke("preview_webview_set_visible", { label, visible: false })
            .catch(() => undefined)
            .then(() => window.setTimeout(focusUrl, 30));
        else requestAnimationFrame(focusUrl);
      }),
      listen<{ label: string; scale: number }>("preview:zoom", (event) => {
        if (cancelled || event.payload.label !== label) return;
        setZoom(event.payload.scale);
      }),
    ];
    return () => {
      cancelled = true;
      for (const listener of unlisten) {
        void listener.then((stop) => stop()).catch(() => undefined);
      }
    };
  }, [focusUrl, label]);

  const action = (name: "back" | "forward" | "reload" | "stop") => {
    if (!isTauri() || !browserTab.url) return;
    setError("");
    if (name === "reload") setLoadError("");
    void invoke("preview_webview_action", { label, action: name }).catch(
      (error_: unknown) => setError(String(error_)),
    );
  };

  const applyZoom = (next: number) => {
    const scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next * 100) / 100));
    setZoom(scale);
    if (!isTauri() || !browserTab.url) return;
    void invoke("preview_webview_set_zoom", { label, scale }).catch(
      (error_: unknown) => setError(String(error_)),
    );
  };

  const navigate = (value: string) => {
    const url = normalizeUrl(value);
    if (url === null) {
      setError("Enter a valid http:// or https:// URL.");
      return;
    }
    if (!url) return;
    setError("");
    setLoadError("");
    setUrlFocused(false);
    urlInput.current?.blur();
    if (url === browserTab.url) {
      requestedUrl.current = url;
      if (isTauri())
        void invoke("preview_webview_navigate", { label, url }).catch(
          (error_: unknown) => setError(String(error_)),
        );
      return;
    }
    onChange({ url });
  };

  const pasteClipboard = async () => {
    try {
      const text = await readText();
      const input = urlInput.current;
      const start = input?.selectionStart ?? draft.length;
      const end = input?.selectionEnd ?? draft.length;
      setDraft(draft.slice(0, start) + text + draft.slice(end));
      requestAnimationFrame(() => {
        input?.focus();
        const caret = start + text.length;
        input?.setSelectionRange(caret, caret);
      });
    } catch {
      // Leave the field unchanged when the clipboard cannot be read.
    }
  };

  const serveWorkspace = async () => {
    if (!isTauri()) {
      setError("Preview server is available in Arc desktop.");
      return;
    }
    setServing(true);
    setError("");
    setLoadError("");
    try {
      const info = await invoke<{ root: string; url: string }>(
        "preview_server_start",
        { root: workspace, entry: "" },
      );
      onChange({ url: info.url });
    } catch (error_) {
      setError(String(error_));
    } finally {
      setServing(false);
    }
  };

  const openExternal = () => {
    if (!browserTab.url) return;
    if (!isTauri()) {
      window.open(browserTab.url, "_blank", "noopener");
      return;
    }
    void invoke("open_external_url", { url: browserTab.url }).catch((error_: unknown) =>
      setError(String(error_)),
    );
  };

  const retry = () => {
    if (!browserTab.url) return;
    setError("");
    action("reload");
  };

  const handleShortcut = (event: React.KeyboardEvent) => {
    const control = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.altKey && event.key === "ArrowLeft") {
      event.preventDefault();
      action("back");
      return;
    }
    if (event.altKey && event.key === "ArrowRight") {
      event.preventDefault();
      action("forward");
      return;
    }
    if (control && key === "r") {
      event.preventDefault();
      action(loading ? "stop" : "reload");
      return;
    }
    if (control && (event.key === "+" || event.key === "=" || key === "+")) {
      event.preventDefault();
      applyZoom(zoom + 0.1);
      return;
    }
    if (control && (event.key === "-" || key === "-")) {
      event.preventDefault();
      applyZoom(zoom - 0.1);
      return;
    }
    if (control && event.key === "0") {
      event.preventDefault();
      applyZoom(1);
      return;
    }
    if (control && key === "l") {
      event.preventDefault();
      urlInput.current?.focus();
      urlInput.current?.select();
    }
  };

  const message = error || loadError;

  return (
    <div className="browser-pane">
      <form
        className="browser-bar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate(draft);
        }}
      >
        <IconButton
          label="Back"
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!canGoBack}
          onClick={() => action("back")}
        >
          <ArrowLeft size={15} />
        </IconButton>
        <IconButton
          label="Forward"
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!canGoForward}
          onClick={() => action("forward")}
        >
          <ArrowRight size={15} />
        </IconButton>
        <IconButton
          label={loading ? "Stop loading" : "Reload"}
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!browserTab.url}
          onClick={() => action(loading ? "stop" : "reload")}
        >
          {loading ? <X size={15} /> : <RotateCw size={15} />}
        </IconButton>
        <Input
          ref={urlInput}
          className="browser-url"
          value={draft}
          spellCheck={false}
          placeholder="http://localhost:5173"
          aria-label="Browser URL"
          onKeyDown={(event) => {
            handleShortcut(event);
            if (event.key === "Escape") {
              setUrlFocused(false);
              event.currentTarget.blur();
            }
            if (
              isTauri() &&
              (event.ctrlKey || event.metaKey) &&
              event.key.toLowerCase() === "v"
            ) {
              event.preventDefault();
              void pasteClipboard();
            }
          }}
          onBlur={() => setUrlFocused(false)}
          onPaste={(event) => {
            if (isTauri()) {
              event.preventDefault();
              void pasteClipboard();
            }
          }}
          onChange={(event) => setDraft(event.target.value)}
        />
        <IconButton
          label="Zoom out"
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!browserTab.url || zoom <= ZOOM_MIN}
          onClick={() => applyZoom(zoom - 0.1)}
        >
          <Minus size={15} />
        </IconButton>
        <Button
          variant="ghost"
          size="sm"
          className="browser-zoom"
          onKeyDown={handleShortcut}
          aria-label="Reset zoom"
          title="Reset zoom"
          disabled={!browserTab.url}
          onClick={() => applyZoom(1)}
        >
          {Math.round(zoom * 100)}%
        </Button>
        <IconButton
          label="Zoom in"
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!browserTab.url || zoom >= ZOOM_MAX}
          onClick={() => applyZoom(zoom + 0.1)}
        >
          <Plus size={15} />
        </IconButton>
        <IconButton
          label="Open in browser"
          size="sm"
          onKeyDown={handleShortcut}
          disabled={!browserTab.url}
          onClick={openExternal}
        >
          <ExternalLink size={15} />
        </IconButton>
      </form>
      {message && (
        <div className="browser-error" role="alert">
          <span>{message}</span>
          {browserTab.url && (
            <Button variant="ghost" size="sm" onClick={retry}>
              Retry
            </Button>
          )}
          <IconButton
            label="Dismiss browser error"
            size="sm"
            onClick={() => {
              setError("");
              setLoadError("");
            }}
          >
            <X size={15} />
          </IconButton>
        </div>
      )}
      {loading && (
        <div
          className="browser-progress"
          role="progressbar"
          aria-label="Page loading"
        />
      )}
      <div className="browser-stage" ref={stage}>
        {!browserTab.url && (
          <EmptyState
            icon={<Globe size={20} />}
            title="Open a URL above."
            description="Paste any http or https address, or serve workspace files."
            action={
              <Button
                variant="secondary"
                disabled={!workspace || serving}
                loading={serving}
                onClick={() => void serveWorkspace()}
              >
                <FolderOpen size={14} />
                {serving ? "Starting server..." : "Serve workspace files"}
              </Button>
            }
          />
        )}
      </div>
    </div>
  );
}

export default function Browser({
  tab,
  workspace,
  active,
  focused,
  obscured,
  appZoom,
  onChange,
  onAddTab,
  onCloseTab,
  onActivateTab,
  onClosePanel,
}: Props) {
  const activeTab =
    tab.tabs.find((browserTab) => browserTab.id === tab.activeId) ??
    tab.tabs[0];

  return (
    <div className="browser">
      <div className="browser-tabs" role="tablist" aria-label="Browser tabs">
        {tab.tabs.map((browserTab) => {
          const selected = browserTab.id === tab.activeId;
          const title = browserTab.title.trim() || browserTab.url || "New tab";
          return (
            <div
              key={browserTab.id}
              className={`browser-tab ${selected ? "active" : ""}`}
            >
              <Button
                variant="ghost"
                size="sm"
                className="browser-tab-label"
                role="tab"
                aria-selected={selected}
                title={title}
                onClick={() => onActivateTab(browserTab.id)}
              >
                <Globe size={14} />
                <span>{title}</span>
              </Button>
              <IconButton
                label="Close browser tab"
                size="sm"
                onClick={() =>
                  tab.tabs.length > 1
                    ? onCloseTab(browserTab.id)
                    : onClosePanel()
                }
              >
                <X size={14} />
              </IconButton>
            </div>
          );
        })}
        <IconButton
          label="New browser tab"
          size="sm"
          onClick={() => onAddTab()}
        >
          <Plus size={15} />
        </IconButton>
      </div>
      <div className="browser-bodies">
        {activeTab &&
          tab.tabs.map((browserTab) => (
            <div
              key={browserTab.id}
              className={`browser-tab-host ${
                browserTab.id === tab.activeId ? "active" : ""
              }`}
              aria-hidden={browserTab.id !== tab.activeId}
            >
              <BrowserTabView
                panelKey={tab.key}
                browserTab={browserTab}
                workspace={workspace}
                active={active && browserTab.id === tab.activeId}
                focused={focused && browserTab.id === tab.activeId}
                obscured={obscured}
                appZoom={appZoom}
                onChange={(patch) => onChange(browserTab.id, patch)}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
