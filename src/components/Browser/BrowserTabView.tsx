import { useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ExternalLink, FolderOpen, Globe, RotateCw, X } from "lucide-react";
import { Button, EmptyState, IconButton, Input } from "../../ui";
import type { PreviewBrowserTab } from "./types";
import { normalizeUrl } from "./browserUrl";

type TabViewProps = {
  browserTab: PreviewBrowserTab;
  workspace: string;
  focused: boolean;
  onChange: (patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>) => void;
};

type PreviewError = { source: string; message: string };

export default function BrowserTabView({
  browserTab,
  workspace,
  focused,
  onChange,
}: TabViewProps) {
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
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<PreviewError | null>(null);
  const [serving, setServing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const urlInput = useRef<HTMLInputElement>(null);
  const message =
    error && error.source === browserTab.url ? error.message : "";
  const fail = (text: string) =>
    setError({ source: browserTab.url, message: text });

  useEffect(() => {
    if (!focused || browserTab.url) return;
    const frame = requestAnimationFrame(() => {
      urlInput.current?.focus();
      urlInput.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [focused, browserTab.url]);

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

  const reload = () => {
    if (!browserTab.url) return;
    setError(null);
    setReloadKey((value) => value + 1);
  };

  const navigate = (value: string) => {
    const url = normalizeUrl(value);
    if (url === null) {
      fail("Enter a valid http:// or https:// URL.");
      return;
    }
    if (!url) return;
    setError(null);
    if (url === browserTab.url) {
      reload();
      return;
    }
    onChange({ url });
  };

  const serveWorkspace = async () => {
    if (!isTauri()) {
      fail("Preview server is available in Arc desktop.");
      return;
    }
    setServing(true);
    setError(null);
    try {
      const info = await invoke<{ root: string; url: string }>(
        "preview_server_start",
        { root: workspace, entry: "" },
      );
      onChange({ url: info.url });
    } catch (error_) {
      fail(String(error_));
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
    void invoke("open_external_url", { url: browserTab.url }).catch(
      (error_: unknown) => fail(String(error_)),
    );
  };

  const handleLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    try {
      const title = event.currentTarget.contentDocument?.title.trim();
      if (title && title !== browserTab.title) {
        onChange({ title: title.slice(0, 80) });
      }
    } catch {
      // Cross-origin frames do not expose the document title.
    }
  };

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
          label="Reload"
          size="sm"
          disabled={!browserTab.url}
          onClick={reload}
        >
          <RotateCw size={15} />
        </IconButton>
        <Input
          ref={urlInput}
          className="browser-url flex-1"
          value={draft}
          spellCheck={false}
          placeholder="http://localhost:5173"
          aria-label="Browser URL"
          onChange={(event) => setDraft(event.target.value)}
        />
        <IconButton
          label="Open in browser"
          size="sm"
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
            <Button variant="ghost" size="sm" onClick={reload}>
              Retry
            </Button>
          )}
          <IconButton
            label="Dismiss browser error"
            size="sm"
            onClick={() => setError(null)}
          >
            <X size={15} />
          </IconButton>
        </div>
      )}
      <div className="browser-stage relative min-h-0 flex-1 flex bg-app-canvas">
        {browserTab.url ? (
          <>
            <iframe
              key={`${browserTab.url}:${reloadKey}`}
              className="browser-frame flex-1 w-full h-full border-0 bg-app-canvas"
              src={browserTab.url}
              title={browserTab.title.trim() || "Browser preview"}
              allow="clipboard-read; clipboard-write; fullscreen"
              referrerPolicy="no-referrer"
              onLoad={handleLoad}
              onError={() => fail("Preview failed to load.")}
            />
            <div
              className={`browser-drag-shield absolute inset-0 z-content ${dragging ? "" : "pointer-events-none"}`}
              aria-hidden
            />
          </>
        ) : (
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
