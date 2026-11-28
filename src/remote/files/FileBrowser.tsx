import { useEffect, useRef, useState } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { ArrowLeft, File, Folder, RefreshCw } from "lucide-react";
import { listen } from "../../lib/transport";

type Entry = {
  name: string;
  path: string;
  kind: "directory" | "file";
  size: number;
};

type OpenedFile = {
  path: string;
  image: boolean;
  mime: string;
  text: string;
  error: string;
};

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"];

function isImagePath(path: string) {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.includes(extension);
}

function formatSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function fileUrl(path: string) {
  return `/api/workspace/file?path=${encodeURIComponent(path)}`;
}

function CodeView({ text }: { text: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
        ],
      }),
    });
    return () => view.destroy();
  }, [text]);
  return <div className="remote-code" ref={host} />;
}

export default function FileBrowser({ workspace }: { workspace: string | null }) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const openedRef = useRef(opened);
  openedRef.current = opened;

  const loadTree = async (target: string) => {
    setLoading(true);
    try {
      const response = await fetch(
        `/api/workspace/tree?path=${encodeURIComponent(target)}`,
      );
      if (!response.ok) throw new Error((await response.text()) || "Could not load folder.");
      const body = (await response.json()) as { entries: Entry[] };
      setEntries(body.entries);
      setError("");
    } catch (cause) {
      setEntries([]);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };

  const openFile = async (file: string) => {
    setOpened({ path: file, image: isImagePath(file), mime: "", text: "", error: "" });
    if (isImagePath(file)) return;
    try {
      const response = await fetch(fileUrl(file));
      if (!response.ok) throw new Error((await response.text()) || "Could not open file.");
      const text = await response.text();
      setOpened({
        path: file,
        image: false,
        mime: response.headers.get("content-type") ?? "",
        text,
        error: "",
      });
    } catch (cause) {
      setOpened({
        path: file,
        image: false,
        mime: "",
        text: "",
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  };

  useEffect(() => {
    if (!workspace) return;
    void loadTree(pathRef.current);
  }, [workspace, path]);

  useEffect(() => {
    let disposeFiles: (() => void) | undefined;
    let disposeWorkspace: (() => void) | undefined;
    void listen("fs-changed", () => {
      void loadTree(pathRef.current);
      if (openedRef.current) void openFile(openedRef.current.path);
    }).then((dispose) => {
      disposeFiles = dispose;
    });
    void listen("workspace://changed", () => {
      setPath("");
      setOpened(null);
      void loadTree("");
    }).then((dispose) => {
      disposeWorkspace = dispose;
    });
    return () => {
      disposeFiles?.();
      disposeWorkspace?.();
    };
  }, []);

  if (!workspace) {
    return (
      <div className="remote-center">
        <p>No workspace is open in Arc. Open a folder on the desktop.</p>
      </div>
    );
  }

  const workspaceName = workspace.split(/[\\/]/).filter(Boolean).pop() ?? workspace;
  const segments = path.split("/").filter(Boolean);

  if (opened) {
    return (
      <div className="remote-files">
        <div className="remote-file-toolbar">
          <button type="button" className="remote-icon" onClick={() => setOpened(null)}>
            <ArrowLeft size={15} /> Back
          </button>
          <span className="remote-file-path">{opened.path}</span>
          <a className="remote-icon" href={fileUrl(opened.path)} download>
            Download
          </a>
        </div>
        {opened.error ? (
          <div className="remote-error">{opened.error}</div>
        ) : opened.image ? (
          <div className="remote-image">
            <img src={fileUrl(opened.path)} alt={opened.path} />
          </div>
        ) : (
          <CodeView text={opened.text} />
        )}
      </div>
    );
  }

  return (
    <div className="remote-files">
      <div className="remote-crumbs">
        <button
          type="button"
          className="remote-crumb"
          onClick={() => setPath("")}
        >
          {workspaceName}
        </button>
        {segments.map((segment, index) => {
          const target = segments.slice(0, index + 1).join("/");
          return (
            <button
              key={target}
              type="button"
              className="remote-crumb"
              onClick={() => setPath(target)}
            >
              / {segment}
            </button>
          );
        })}
        <button
          type="button"
          className="remote-icon remote-refresh"
          aria-label="Refresh"
          onClick={() => void loadTree(path)}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {error && <div className="remote-error">{error}</div>}
      {loading && <div className="remote-note">Loading…</div>}
      <ul className="remote-list">
        {path && (
          <li>
            <button
              type="button"
              className="remote-entry"
              onClick={() => {
                const parent = segments.slice(0, -1).join("/");
                setPath(parent);
              }}
            >
              <Folder size={15} /> ..
            </button>
          </li>
        )}
        {entries.map((entry) => (
          <li key={entry.path}>
            <button
              type="button"
              className="remote-entry"
              onClick={() => {
                if (entry.kind === "directory") setPath(entry.path);
                else void openFile(entry.path);
              }}
            >
              {entry.kind === "directory" ? <Folder size={15} /> : <File size={15} />}
              <span>{entry.name}</span>
              {entry.kind === "file" && (
                <span className="remote-size">{formatSize(entry.size)}</span>
              )}
            </button>
          </li>
        ))}
        {!loading && entries.length === 0 && !error && (
          <li className="remote-note">Empty folder.</li>
        )}
      </ul>
    </div>
  );
}
