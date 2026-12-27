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
import { Button, EmptyState, IconButton, Input } from "../../ui";
import type { PreviewBrowserTab } from "./types";
import { normalizeUrl, previewLabel } from "./browserUrl";
import { perfMark } from "../../lib/perf";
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





export default function BrowserTabView({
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
  const [draftEdit, setDraftEdit] = useState<{
    source: string;
    value: string;
  } | null>(null);
  const draft =
    draftEdit && draftEdit.source === browserTab.url
      ? draftEdit.value
      : browserTab.url;
  const setDraft = (value: string) =>
    setDraftEdit({ source: browserTab.url, value });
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
  const lastBoundsKey = useRef("");
  const lastVisible = useRef<boolean | null>(null);
  const browserTabRef = useRef(browserTab);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    lastBoundsKey.current = "";
    lastVisible.current = null;
  }, [label]);

  useEffect(() => {
    browserTabRef.current = browserTab;
    onChangeRef.current = onChange;
  }, [browserTab, onChange]);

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

  const setVisible = useCallback(
    (knownBounds?: PreviewBounds | null) => {
      if (!isTauri()) return;
      const bounds =
        knownBounds === undefined ? measure() : knownBounds;
      const visible = visibleRef.current && Boolean(bounds);
      if (lastVisible.current === visible) return;
      lastVisible.current = visible;
      void invoke("preview_webview_set_visible", {
        label,
        visible,
      }).catch(() => {
        lastVisible.current = null;
      });
    },
    [label, measure],
  );

  const ensure = useCallback(
    (url: string) => {
      if (!isTauri() || !url) return;
      const bounds = measure();
      if (!bounds) return;
      lastBoundsKey.current = `${bounds.x}|${bounds.y}|${bounds.width}|${bounds.height}`;
      perfMark("preview_open_start", { label });
      const pending = invoke("preview_webview_ensure", { label, url, bounds })
        .then(() => {
          lastVisible.current = null;
          setVisible(bounds);
          perfMark("preview_open_end", { label });
        })
        .catch((error_: unknown) => {
          setError(String(error_));
        });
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
        setVisible(null);
        return;
      }
      const key = `${bounds.x}|${bounds.y}|${bounds.width}|${bounds.height}`;
      if (key !== lastBoundsKey.current) {
        lastBoundsKey.current = key;
        void invoke("preview_webview_set_bounds", { label, bounds }).catch(
          () => {
            lastBoundsKey.current = "";
          },
        );
      }
      setVisible(bounds);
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
          setDraftEdit({ source: update.url, value: update.url });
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
    <div className="browser-pane min-h-0 flex-1 flex flex-col bg-app-canvas">
      <form
        className="browser-bar flex items-center gap-xs p-sm border-b border-app-border bg-app-surface"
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
          className="browser-url flex-1"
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
          className="browser-zoom min-w-max text-app-secondary tabular-nums"
          onKeyDown={handleShortcut}
          aria-label="Reset zoom"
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
        <div
          className="browser-error flex items-center gap-xs px-sm py-xs border-b border-app-border bg-app-surface text-app-error text-sm"
          role="alert"
        >
          <span className="flex-1 min-w-0">{message}</span>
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
          className="browser-progress h-0.5 flex-none bg-app-accent origin-left"
          role="progressbar"
          aria-label="Page loading"
        />
      )}
      <div
        className="browser-stage relative min-h-0 flex-1 flex bg-app-canvas"
        ref={stage}
      >
        {!browserTab.url && (
          <EmptyState
            className="flex-1"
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

