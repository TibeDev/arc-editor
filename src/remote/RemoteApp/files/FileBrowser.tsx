import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Presentation,
  RefreshCw,
} from "lucide-react";
import { listen } from "../../../lib/transport";
import { basename, extensionOf, parentPath } from "../../../lib/paths";
import { errorMessage } from "../../../lib/errors";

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
  imageUrl: string;
  error: string;
};

const CENTER_CLASSES =
  "remote-center flex h-full flex-col items-center justify-center gap-[10px] p-2xl text-center text-app-muted";
const CENTER_TEXT_CLASSES = "m-0 max-w-[420px] text-sm leading-[1.6]";
const FILES_CLASSES = "flex flex-col min-h-0 h-full overflow-hidden bg-app-canvas";
const FILE_BAR_CLASSES =
  "flex flex-wrap items-center gap-[calc(var(--space-xs)_*_0.5)] min-h-[34px] border-b border-app-border px-[6px] py-xs";
const CRUMB_CLASSES =
  "inline-flex min-h-[44px] items-center gap-[7px] rounded-sm bg-transparent px-[10px] py-0 text-sm text-app-muted no-underline hover:bg-app-hover hover:text-app-text";
const ENTRY_CLASSES =
  "flex w-full min-h-[48px] items-center gap-[9px] rounded-sm bg-transparent px-[10px] py-0 text-left text-lg text-app-text hover:bg-app-hover hover:text-app-text active:bg-app-selected active:hover:bg-app-hover";
const ERROR_CLASSES =
  "remote-error px-[calc(var(--space-sm)_+_var(--space-xs))] py-[10px] text-sm whitespace-pre-wrap text-app-error";
const NOTE_CLASSES =
  "remote-note px-[calc(var(--space-sm)_+_var(--space-xs))] py-[10px] text-sm text-app-muted";
const CODE_CLASSES =
  "flex-1 min-h-0 m-0 overflow-auto bg-app-canvas font-code text-sm leading-[1.6] whitespace-pre text-app-text";
const IMAGE_CLASSES =
  "flex flex-1 min-h-0 items-center justify-center overflow-auto p-lg";
const FILE_ICON_CLASS = "text-app-muted";
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"]);

function isImagePath(path: string) {
  return IMAGE_EXTENSIONS.has(extensionOf(path));
}

const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "json", "css", "html", "md", "py", "rs", "go",
  "java", "c", "cpp", "h", "sh", "toml", "yml", "yaml", "xml", "sql",
]);
const TEXT_EXTENSIONS = new Set(["txt", "log", "csv", "env", "ini", "conf"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "tar", "gz", "bz2", "xz", "7z", "rar"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mkv", "webm", "mov", "avi", "m4v"]);
const DOCUMENT_EXTENSIONS = new Set(["txt", "rtf", "doc", "docx", "docm", "dot", "dotx", "dotm", "odt"]);
const SPREADSHEET_EXTENSIONS = new Set(["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "xltm", "ods", "csv", "tsv"]);
const PRESENTATION_EXTENSIONS = new Set(["ppt", "pptx", "pptm", "pps", "ppsx", "ppsm", "pot", "potx", "potm", "odp"]);

function FileIcon({ path }: { path: string }) {
  const extension = extensionOf(path);
  if (isImagePath(path)) return <FileImage size={16} className={FILE_ICON_CLASS} />;
  if (AUDIO_EXTENSIONS.has(extension)) return <FileAudio size={16} className={FILE_ICON_CLASS} />;
  if (VIDEO_EXTENSIONS.has(extension)) return <FileVideo size={16} className={FILE_ICON_CLASS} />;
  if (extension === "pdf") return <FileText size={16} className={FILE_ICON_CLASS} />;
  if (DOCUMENT_EXTENSIONS.has(extension)) return <FileText size={16} className={FILE_ICON_CLASS} />;
  if (SPREADSHEET_EXTENSIONS.has(extension)) return <FileSpreadsheet size={16} className={FILE_ICON_CLASS} />;
  if (PRESENTATION_EXTENSIONS.has(extension)) return <Presentation size={16} className={FILE_ICON_CLASS} />;
  if (CODE_EXTENSIONS.has(extension)) return <FileCode size={16} className={FILE_ICON_CLASS} />;
  if (TEXT_EXTENSIONS.has(extension)) return <FileText size={16} className={FILE_ICON_CLASS} />;
  if (ARCHIVE_EXTENSIONS.has(extension)) return <FileArchive size={16} className={FILE_ICON_CLASS} />;
  return <File size={16} className={FILE_ICON_CLASS} />;
}

function formatSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function fileUrl(path: string) {
  return `/api/workspace/file?path=${encodeURIComponent(path)}`;
}

async function fetchFile(path: string): Promise<Response> {
  return fetch(fileUrl(path));
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = basename(name) || "file";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const KEYWORDS = new Set(
  `as async await break case catch class const continue default defer delete do else elif enum esac except export extends false finally fn for from func function go if impl implements import in instanceof interface lambda let local loop match mod mut new None not null of or package pass pub readonly require return select self Self static struct super switch this throw trait true try type typeof undefined use var void where while with yield die echo fi then done`.split(
    /\s+/,
  ),
);
const HASH_COMMENT_EXTENSIONS = new Set([
  "py", "rb", "sh", "bash", "zsh", "yml", "yaml", "toml", "env", "ini", "conf",
]);
const SKIP_HIGHLIGHT_EXTENSIONS = new Set(["md", "mdx", "txt", "log", "csv"]);

type HighlightSegment = { text: string; className?: string };

const TOKEN_CLASSES = {
  keyword: "remote-tok-keyword text-app-syntax-keyword",
  string: "remote-tok-string text-app-syntax-string",
  number: "remote-tok-number text-app-syntax-number",
  comment: "remote-tok-comment text-app-muted italic",
} satisfies Record<string, string>;

function highlightSegments(path: string, text: string): HighlightSegment[] {
  const extension = extensionOf(path);
  if (SKIP_HIGHLIGHT_EXTENSIONS.has(extension)) return [{ text }];
  if (!CODE_EXTENSIONS.has(extension) && !HASH_COMMENT_EXTENSIONS.has(extension)) {
    return [{ text }];
  }
  if (text.length > 200_000) return [{ text }];
  const hashComments = HASH_COMMENT_EXTENSIONS.has(extension);
  const pattern = new RegExp(
    [
      hashComments ? "#[^\\n]*" : "",
      "/\\*[\\s\\S]*?\\*/",
      "//[^\\n]*",
      '"(?:[^"\\\\\\n]|\\\\.)*"',
      "'(?:[^'\\\\\\n]|\\\\.)*'",
      "`(?:[^`\\\\]|\\\\.)*`",
      "\\b(?:0[xX][\\da-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b",
      "\\b[A-Za-z_$][\\w$]*\\b",
    ]
      .filter(Boolean)
      .join("|"),
    "g",
  );
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const value = match[0];
    if (!value) continue;
    let className: keyof typeof TOKEN_CLASSES | "" = "";
    if (
      value.startsWith("//") ||
      value.startsWith("/*") ||
      (hashComments && value.startsWith("#"))
    ) {
      className = "comment";
    } else if (/^["'`]/.test(value)) {
      className = "string";
    } else if (/^\d/.test(value)) {
      className = "number";
    } else if (KEYWORDS.has(value)) {
      className = "keyword";
    }
    if (!className) continue;
    const from = match.index ?? 0;
    if (from > cursor) segments.push({ text: text.slice(cursor, from) });
    segments.push({ text: value, className: TOKEN_CLASSES[className] });
    cursor = from + value.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments;
}

function CodeView({ text, path }: { text: string; path: string }) {
  const segments = useMemo(() => highlightSegments(path, text), [path, text]);
  return (
    <pre className={["remote-code", CODE_CLASSES].join(" ")} aria-label={path}>
      <code className="block px-[calc(var(--space-sm)_+_var(--space-xs))] py-[10px]">
        {segments.map((segment, index) =>
          segment.className ? (
            <span key={index} className={segment.className}>
              {segment.text}
            </span>
          ) : (
            segment.text
          ),
        )}
      </code>
    </pre>
  );
}

export default function FileBrowser({ workspace }: { workspace: string | null }) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const pathRef = useRef(path);
  const openedRef = useRef(opened);
  useEffect(() => {
    pathRef.current = path;
    openedRef.current = opened;
  }, [path, opened]);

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
    } catch (error_) {
      setEntries([]);
      setError(errorMessage(error_));
    } finally {
      setLoading(false);
    }
  };

  const openFile = async (file: string) => {
    const image = isImagePath(file);
    setOpened({
      path: file,
      image,
      mime: "",
      text: "",
      imageUrl: "",
      error: "",
    });
    try {
      const response = await fetchFile(file);
      if (!response.ok) throw new Error((await response.text()) || "Could not open file.");
      if (image) {
        const blob = await response.blob();
        setOpened({
          path: file,
          image: true,
          mime: response.headers.get("content-type") ?? "",
          text: "",
          imageUrl: URL.createObjectURL(blob),
          error: "",
        });
        return;
      }
      const text = await response.text();
      setOpened({
        path: file,
        image: false,
        mime: response.headers.get("content-type") ?? "",
        text,
        imageUrl: "",
        error: "",
      });
    } catch (error_) {
      setOpened({
        path: file,
        image,
        mime: "",
        text: "",
        imageUrl: "",
        error: errorMessage(error_),
      });
    }
  };

  const download = async (file: string) => {
    try {
      const response = await fetchFile(file);
      if (!response.ok) throw new Error((await response.text()) || "Download failed.");
      downloadBlob(await response.blob(), file);
    } catch (error_) {
      setError(errorMessage(error_));
    }
  };

  useEffect(() => {
    if (!workspace) return;
    void loadTree(pathRef.current);
  }, [workspace, path]);

  useEffect(() => {
    const imageUrl = opened?.imageUrl;
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [opened?.imageUrl]);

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
      <div className={CENTER_CLASSES}>
        <p className={CENTER_TEXT_CLASSES}>No workspace is open in Arc. Open a folder on the desktop.</p>
      </div>
    );
  }

  const workspaceName = basename(workspace) || workspace;
  const segments = path.split("/").filter(Boolean);

  if (opened) {
    return (
      <div className={["remote-files", FILES_CLASSES].join(" ")}>
        <div className={["remote-file-toolbar", FILE_BAR_CLASSES].join(" ")}>
          <button
            type="button"
            className={["remote-icon", CRUMB_CLASSES].join(" ")}
            aria-label="Back to folder"
            onClick={() => setOpened(null)}
          >
            <ArrowLeft size={18} />
          </button>
          <span className="remote-file-title flex-1 min-w-0 truncate text-lg text-app-text">
            {opened.path.split("/").filter(Boolean).pop() ?? opened.path}
          </span>
          <button
            type="button"
            className={["remote-icon", CRUMB_CLASSES].join(" ")}
            onClick={() => void download(opened.path)}
          >
            Download
          </button>
        </div>
        {opened.error ? (
          <div className={ERROR_CLASSES} role="alert">
            {opened.error}
          </div>
        ) : opened.image ? (
          <div className={["remote-image", IMAGE_CLASSES].join(" ")}>
            {opened.imageUrl ? (
              <img className="max-w-full max-h-full object-contain" src={opened.imageUrl} alt={opened.path} />
            ) : (
              <div className={["remote-note", NOTE_CLASSES].join(" ")} role="status">
                Loading…
              </div>
            )}
          </div>
        ) : (
          <CodeView text={opened.text} path={opened.path} />
        )}
      </div>
    );
  }

  const shownSegments = segments.length > 2 ? segments.slice(-2) : segments;
  const hiddenCount = segments.length - shownSegments.length;
  const currentFolder =
    segments.at(-1) || workspaceName;

  return (
    <div className={["remote-files", FILES_CLASSES].join(" ")}>
      <div className={["remote-file-toolbar", FILE_BAR_CLASSES].join(" ")}>
        <button
          type="button"
          className={["remote-icon", CRUMB_CLASSES].join(" ")}
          aria-label="Up one folder"
          disabled={!path}
          onClick={() => setPath(parentPath(path))}
        >
          <ArrowUp size={18} />
        </button>
        <span className="remote-file-title flex-1 min-w-0 truncate text-lg text-app-text">{currentFolder}</span>
        <button
          type="button"
          className={["remote-icon", CRUMB_CLASSES].join(" ")}
          aria-label="Refresh"
          onClick={() => void loadTree(path)}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className={["remote-crumbs", FILE_BAR_CLASSES].join(" ")}>
        <button
          type="button"
          className={["remote-crumb", CRUMB_CLASSES].join(" ")}
          onClick={() => setPath("")}
        >
          {workspaceName}
        </button>
        {hiddenCount > 0 ? <span className={["remote-crumb", CRUMB_CLASSES].join(" ")}>…</span> : null}
        {shownSegments.map((segment, index) => {
          const target = segments
            .slice(0, hiddenCount + index + 1)
            .join("/");
          return (
            <button
              key={target}
              type="button"
              className={["remote-crumb", CRUMB_CLASSES].join(" ")}
              onClick={() => setPath(target)}
            >
              / {segment}
            </button>
          );
        })}
      </div>
      {error && (
        <div className={ERROR_CLASSES} role="alert">
          {error}
        </div>
      )}
      {loading && (
        <div className="remote-skeleton grid gap-sm p-sm" role="status" aria-label="Loading folder">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="remote-skeleton-row h-[44px] rounded-sm bg-app-raised" />
          ))}
        </div>
      )}
      <ul className="remote-list list-none m-0 p-sm overflow-auto flex-1">
        {path && !loading && (
          <li>
            <button
              type="button"
              className={["remote-entry", ENTRY_CLASSES].join(" ")}
              onClick={() => setPath(parentPath(path))}
            >
              <Folder size={16} className={FILE_ICON_CLASS} /> ..
            </button>
          </li>
        )}
        {!loading &&
          entries.map((entry) => (
            <li key={entry.path}>
              <button
                type="button"
                className={["remote-entry", ENTRY_CLASSES].join(" ")}
                onClick={() => {
                  if (entry.kind === "directory") setPath(entry.path);
                  else void openFile(entry.path);
                }}
              >
                {entry.kind === "directory" ? (
                  <Folder size={16} className={FILE_ICON_CLASS} />
                ) : (
                  <FileIcon path={entry.path} />
                )}
                <span>{entry.name}</span>
                {entry.kind === "file" && (
                  <span className="remote-size ml-auto font-code text-xs text-app-muted">{formatSize(entry.size)}</span>
                )}
              </button>
            </li>
          ))}
        {!loading && entries.length === 0 && !error && (
          <li className={["remote-note", NOTE_CLASSES].join(" ")} role="status">
            Empty folder.
          </li>
        )}
      </ul>
    </div>
  );
}
