import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FileText, Mic, Paperclip, Square, X } from "lucide-react";
import { useAgentsHost } from '../../../host';
import { formatShortcut } from "../../../../../lib/shortcuts";
import {
  DICTATION_BARS,
  DICTATION_PREVIEW_CHARS,
  formatCompactTokens,
  isImageAttachment,
  measureCaretRect,
} from "./agentComposerDom";
import type {
  AgentAttachment,
  AgentContextAttachment,
  AgentContextUsage,
  AgentPermissionMode,
  AgentProviderInstance,
  ProviderCommand,
  ProviderSkill,
} from "../../../../../lib/agents/types";
import { basename } from "../../../../../lib/paths";
import { Button, IconButton } from "../../../../../ui";
import AgentBranchPicker from "./AgentBranchPicker";
import AgentModePicker from "./AgentModePicker";
import AgentModelPicker from "../../../common/AgentModelPicker";
import { useComposerDictation } from "./useComposerDictation";
import { useComposerAttachments } from "./useComposerAttachments";

const MODEL_COMMAND: ProviderCommand = {
  name: "model",
  description: "Choose provider and model",
};

export default function AgentComposer({
  onSend,
  onStop,
  busy,
  commands,
  skills,
  history = [],
  providers,
  providerId,
  onProviderChange,
  projectPath,
  sourceId,
  hiddenModelIds = [],
  modelKey,
  variant = "",
  onModelChange,
  permissionMode,
  onPermissionModeChange,
  providerRunning,
  seedText = null,
  shortcutEnabled = true,
  initialText = "",
  onDraftChange,
  className = "",
  dock = false,
  contextAttachmentsEnabled = true,
  contextUsage,
  tokenReportEnabled = true,
  tokenReportOpen = false,
  onToggleTokenReport,
}: {
  onSend: (text: string, attachments: AgentAttachment[], context?: AgentContextAttachment[]) => void | Promise<void>;
  onStop: () => void;
  busy: boolean;
  commands: ProviderCommand[];
  skills: ProviderSkill[];
  history?: string[];
  providers: AgentProviderInstance[];
  providerId: string;
  onProviderChange: (providerId: string) => void;
  projectPath: string;
  sourceId?: string;
  hiddenModelIds?: string[];
  modelKey: string;
  variant?: string;
  onModelChange: (selection: {
    providerId: string;
    modelKey: string;
    variant?: string;
  }) => void;
  permissionMode: AgentPermissionMode;
  onPermissionModeChange: (mode: AgentPermissionMode) => void;
  providerRunning: boolean;
  seedText?: { id: number; text: string } | null;
  shortcutEnabled?: boolean;
  initialText?: string;
  onDraftChange?: (text: string) => void;
  className?: string;
  dock?: boolean;
  contextAttachmentsEnabled?: boolean;
  contextUsage?: AgentContextUsage;
  tokenReportEnabled?: boolean;
  tokenReportOpen?: boolean;
  onToggleTokenReport?: () => void;
}) {
  const [value, setValue] = useState(initialText);
  const [contextItems, setContextItems] = useState<AgentContextAttachment[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const historyNavRef = useRef<{ index: number | null; draft: string }>({
    index: null,
    draft: "",
  });
  const editorRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const appliedSeedIdRef = useRef<number | null>(null);
  const host = useAgentsHost();
  const hostFiles = host.files;
  const initialDraftRef = useRef(initialText);

  useLayoutEffect(() => {
    const text = initialDraftRef.current;
    const editor = editorRef.current;
    if (!text || !editor) return;
    editor.textContent = text;
  }, []);

  const hints = useMemo(() => {
    const trimmed = value.trimStart();
    if (trimmed.startsWith("/")) {
      const query = trimmed.slice(1).toLowerCase();
      const available = commands.some((command) => command.name === "model")
        ? commands
        : [MODEL_COMMAND, ...commands];
      return available
        .filter((command) => command.name.toLowerCase().includes(query))
        .slice(0, 8)
        .map((command) => ({
          key: `command-${command.name}`,
          label: `/${command.name}`,
          hint: command.description ?? "command",
        }));
    }
    if (trimmed.startsWith("$")) {
      const query = trimmed.slice(1).toLowerCase();
      return skills
        .filter((skill) => skill.name.toLowerCase().includes(query))
        .slice(0, 8)
        .map((skill) => ({
          key: `skill-${skill.name}`,
          label: `$${skill.name}`,
          hint: skill.description ?? "skill",
        }));
    }
    return [];
  }, [commands, skills, value]);

  const readEditorText = () => {
    const editor = editorRef.current;
    return editor ? (editor.innerText ?? editor.textContent ?? "") : "";
  };

  const syncValue = () => {
    const next = readEditorText();
    setValue(next);
    onDraftChange?.(next);
  };

  const currentRange = () => {
    const editor = editorRef.current;
    if (!editor) return null;
    const selection = window.getSelection();
    if (
      selection?.rangeCount &&
      editor.contains(selection.getRangeAt(0).commonAncestorContainer)
    ) {
      return selection.getRangeAt(0);
    }
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    return range;
  };

  const insertText = (text: string) => {
    const editor = editorRef.current;
    if (!editor || !text) return;
    editor.focus();
    const range = currentRange();
    if (!range) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    let inserted = false;
    if (typeof document.execCommand === "function") {
      try {
        inserted = document.execCommand("insertText", false, text);
      } catch {
        inserted = false;
      }
    }
    if (!inserted) {
      range.deleteContents();
      const fragment = document.createDocumentFragment();
      let last: Node | null = null;
      text.split("\n").forEach((line, index) => {
        if (index > 0) {
          last = document.createElement("br");
          fragment.append(last);
        }
        if (line) {
          last = document.createTextNode(line);
          fragment.append(last);
        }
      });
      range.insertNode(fragment);
      if (last) {
        const after = document.createRange();
        after.setStartAfter(last);
        after.collapse(true);
        selection?.removeAllRanges();
        selection?.addRange(after);
      }
    }
    syncValue();
  };

  const composer = useComposerAttachments({
    editorRef,
    boxRef,
    hostFiles,
    insertText,
  });
  const {
    attachments,
    error,
    clearError,
    pickFiles,
    removeAttachment,
    clearAttachments,
  } = composer;

  const {
    speech,
    dictating,
    dictationActive,
    pushToTalk,
    shortcut,
    startDictation,
  } = useComposerDictation({
    adapter: host.speechToText,
    editorRef,
    syncValue,
    getRange: currentRange,
    shortcutEnabled,
  });

  const replaceEditorText = (text: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.textContent = text;
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    syncValue();
  };

  const recallHistory = (direction: -1 | 1): boolean => {
    if (!history.length || attachments.length) return false;
    const nav = historyNavRef.current;
    let index = nav.index;
    if (index === null) {
      if (direction === 1) return false;
      nav.draft = readEditorText();
      index = history.length;
    }
    const next = index + direction;
    if (next >= history.length) {
      nav.index = null;
      replaceEditorText(nav.draft);
      return true;
    }
    const clamped = Math.max(0, next);
    nav.index = clamped;
    replaceEditorText(history[clamped]);
    return true;
  };

  const applySeedText = useEffectEvent((nextSeed: { text: string }) => {
    const existing = readEditorText().trim();
    replaceEditorText(
      existing ? `${existing}\n\n${nextSeed.text}` : nextSeed.text,
    );
  });
  useEffect(() => {
    if (!seedText || appliedSeedIdRef.current === seedText.id) return;
    appliedSeedIdRef.current = seedText.id;
    applySeedText(seedText);
  }, [seedText]);

  const addWorkspaceContext = async () => {
    if (!contextAttachmentsEnabled || !host.workspaceFocus) return;
    const focus = await host.workspaceFocus().catch(() => null);
    if (!focus) {
      clearError();
      return;
    }
    let item: AgentContextAttachment | null = null;
    if (focus.filePath && focus.selectionText) {
      item = {
        kind: "selection",
        label: basename(focus.filePath) || focus.filePath,
        path: focus.filePath,
        range:
          focus.selectionStart != null && focus.selectionEnd != null
            ? `${focus.selectionStart}-${focus.selectionEnd}`
            : undefined,
        text: focus.selectionText.slice(0, 2048),
      };
    } else if (focus.filePath) {
      item = {
        kind: "file",
        label: basename(focus.filePath) || focus.filePath,
        path: focus.filePath,
        range: focus.line != null ? `line ${focus.line}` : undefined,
      };
    }
    if (!item) return;
    setContextItems((current) => {
      const key = `${item.kind}:${item.path ?? ""}:${item.range ?? ""}:${item.text ?? ""}`;
      if (current.some((entry) => `${entry.kind}:${entry.path ?? ""}:${entry.range ?? ""}:${entry.text ?? ""}` === key)) return current;
      return [...current.slice(-7), item];
    });
  };

  const submit = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = readEditorText().trim();
    const imageAttachments: AgentAttachment[] = attachments
      .filter(isImageAttachment)
      .map((attachment) => ({
        name: attachment.name,
        mime: attachment.mime,
        dataUrl: attachment.dataUrl,
      }));
    if (!text && !imageAttachments.length && !contextItems.length) return;
    historyNavRef.current = { index: null, draft: "" };
    if (text === "/model") {
      editor.textContent = "";
      setValue("");
      clearAttachments();
      onDraftChange?.("");
      setModelPickerOpen(true);
      return;
    }
    const paths = [
      ...new Set(
        attachments.flatMap((attachment) =>
          attachment.path ? [attachment.path] : [],
        ),
      ),
    ];
    const body = paths.length
      ? [text, `Attached files:\n${paths.join("\n")}`]
          .filter(Boolean)
          .join("\n\n")
      : text;
    try {
      if (contextItems.length) await onSend(body, imageAttachments, contextItems);
      else await onSend(body, imageAttachments);
    } catch {
      return;
    }
    editor.textContent = "";
    setValue("");
    clearAttachments();
    setContextItems([]);
    onDraftChange?.("");
  };

  const dictationPreview =
    speech.state.partial.length > DICTATION_PREVIEW_CHARS
      ? `…${speech.state.partial.slice(-DICTATION_PREVIEW_CHARS)}`
      : speech.state.partial;
  const canSubmit =
    Boolean(value.trim()) || attachments.some(isImageAttachment) || contextItems.length > 0;

  return (
    <div
      className={[
        "agents-composer flex-none w-full max-w-[calc(var(--space-3xl)*30)] mx-auto pt-sm px-3xl pb-sm bg-transparent relative agents-max-760:p-sm agents-max-420:px-xs agents-max-420:pt-xs agents-max-420:pb-sm",
        dock ? "pointer-events-none *:pointer-events-auto" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hints.length ? (
        <div className="agents-composer-hints absolute bottom-[calc(100%-var(--space-xs))] left-xl right-xl max-h-[calc(var(--space-xs)*47.5)] overflow-y-auto scrollbar-none flex flex-col p-xs border border-app-border rounded-md bg-app-raised shadow-[0_calc(var(--space-sm))_calc(var(--space-2xl)-2px)_rgba(0,0,0,0.35)] z-split agents-max-760:left-sm agents-max-760:right-sm" role="listbox">
          {hints.map((hint) => (
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="flex items-baseline gap-sm px-sm py-xs rounded-sm bg-transparent text-app-text text-left text-md hover:bg-app-hover"
              key={hint.key}
              onMouseDown={(event) => {
                event.preventDefault();
                replaceEditorText(`${hint.label} `);
              }}
            >
              <strong>{hint.label}</strong>
              <small className="text-app-muted">{hint.hint}</small>
            </button>
          ))}
        </div>
      ) : null}
      {contextItems.length ? (
        <div className="agents-composer-context flex flex-wrap gap-sm mb-sm">
          {contextItems.map((item) => (
            <div className="agents-context-chip inline-flex items-center gap-xs max-w-[min(calc(var(--space-xs)*60),100%)] pl-sm pr-xs py-xs border border-app-border rounded-lg bg-app-raised text-app-muted" key={`${item.kind}:${item.path ?? item.label}:${item.range ?? ""}`}>
              <FileText size={14} />
              <span className="min-w-0 truncate text-app-secondary text-sm">{item.kind}: {item.label}{item.range ? ` (${item.range})` : ""}</span>
              <IconButton
                size="sm"
                label={`Remove context ${item.label}`}
                onClick={() => setContextItems((current) => current.filter((entry) => entry !== item))}
              >
                <X size={14} />
              </IconButton>
            </div>
          ))}
        </div>
      ) : null}
      {attachments.length ? (
        <div className="agents-composer-files flex flex-wrap gap-sm mb-sm">
          {attachments.map((attachment) => (
            <div className="agents-file-chip inline-flex items-center gap-xs max-w-[min(calc(var(--space-xs)*60),100%)] pl-sm pr-xs py-xs border border-app-border rounded-lg bg-app-raised text-app-muted" key={attachment.id}>
              {attachment.dataUrl && attachment.mime?.startsWith("image/") ? (
                <img
                  className="agents-file-chip-thumb w-xl h-xl flex-none rounded-xs object-cover"
                  src={attachment.dataUrl}
                  alt=""
                />
              ) : (
                <span className="agents-file-chip-thumb agents-file-kind-icon w-xl h-xl flex-none grid place-items-center rounded-xs bg-app-surface text-app-muted *:size-[calc(var(--font-md))]">
                  <FileText size={15} />
                </span>
              )}
              {hostFiles && attachment.path ? (
                <button
                  type="button"
                  className="agents-file-chip-name min-w-0 overflow-hidden p-0 border-0 bg-transparent text-app-accent-strong text-sm font-medium truncate hover:underline"
                  onClick={() => {
                    if (attachment.path) hostFiles.reveal(attachment.path);
                  }}
                >
                  {attachment.name}
                </button>
              ) : (
                <span className="agents-file-chip-name min-w-0 overflow-hidden p-0 border-0 bg-transparent text-app-accent-strong text-sm font-medium truncate">
                  {attachment.name}
                </span>
              )}
              <button
                type="button"
                className="agents-file-chip-remove flex-none w-xl h-xl inline-grid place-items-center p-0 border-0 rounded-sm bg-transparent text-app-muted leading-none hover:bg-app-hover hover:text-app-error"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => removeAttachment(attachment.id, true)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {error ? (
        <div className="agents-composer-error flex items-center gap-sm mb-sm px-sm py-xs rounded-lg bg-[color-mix(in_srgb,var(--app-error)_12%,var(--app-raised))] text-app-error text-sm leading-[calc(var(--leading-normal)*0.933333)]" role="alert">
          <span className="agents-composer-error-text flex-1 min-w-0 wrap-anywhere">{error}</span>
          <IconButton size="sm" label="Dismiss attachment error" onClick={clearError}>
            <X size={14} />
          </IconButton>
        </div>
      ) : null}
      {host.speechToText && speech.state.error ? (
        <div className="agents-dictation is-error flex items-center gap-sm min-h-control-md mb-sm pl-lg pr-xs py-xs border border-app-border rounded-xl bg-app-raised text-app-error text-md leading-[calc(var(--leading-normal)*0.933333)]" role="alert">
          <span className="agents-dictation-text flex-1 min-w-0 wrap-anywhere">{speech.state.error}</span>
          <IconButton size="sm" label="Dismiss" onClick={speech.dismissError}>
            <X size={14} />
          </IconButton>
        </div>
      ) : host.speechToText && dictationActive ? (
        <div
          className="agents-dictation-pill flex items-center gap-sm w-fit max-w-full mx-auto mt-0 mb-sm px-lg py-xs border border-app-border rounded-pill bg-[color-mix(in_srgb,var(--app-canvas)_88%,transparent)] text-app-muted text-md leading-[calc(var(--leading-normal)*0.933333)] shadow-sm"
          role="status"
          aria-label={
            speech.state.phase === "starting"
              ? "Loading speech model"
              : speech.state.phase === "stopping"
                ? "Transcribing"
                : "Listening"
          }
        >
          {speech.state.phase === "starting" ? (
            <>
              <span className="agents-dictation-spinner ui-motion-spin flex-none w-lg h-lg border-2 border-[color-mix(in_srgb,var(--app-text)_24%,transparent)] border-t-app-accent rounded-circle" aria-hidden="true" />
              <span className="agents-dictation-label flex-none text-app-text">
                Loading speech model…
              </span>
            </>
          ) : speech.state.phase === "stopping" ? (
            <span className="agents-dictation-spinner ui-motion-spin flex-none w-lg h-lg border-2 border-[color-mix(in_srgb,var(--app-text)_24%,transparent)] border-t-app-accent rounded-circle" aria-hidden="true" />
          ) : (
            <span className="agents-dictation-wave flex-none flex items-center gap-0.5 h-xl" aria-hidden="true">
              {DICTATION_BARS.map((scale, index) => (
                <span
                  key={index}
                  className="agents-dictation-bar w-0.5 h-[calc(var(--space-xs)*0.75)] rounded-pill bg-current transition-all duration-fast ease-standard"
                  style={{
                    height: `${3 + speech.state.level * scale * 13}px`,
                  }}
                />
              ))}
            </span>
          )}
          {dictationPreview ? (
            <span className="agents-dictation-preview min-w-0 truncate text-app-muted">{dictationPreview}</span>
          ) : null}
        </div>
      ) : null}
      <div
        ref={boxRef}
        className="agents-composer-box relative flex flex-col border border-app-border rounded-xl bg-[color-mix(in_srgb,var(--app-raised)_94%,transparent)] backdrop-blur-[calc(var(--space-xl)+2px)] backdrop-saturate-140 overflow-visible"
        onDragOver={composer.handleDragOver}
        onDrop={composer.handleDrop}
      >
        <div tabIndex={0}
          ref={editorRef}
          className="agents-composer-input w-full min-h-[calc(var(--space-xs)*19)] max-h-[220px] overflow-x-hidden overflow-y-auto scrollbar-none whitespace-pre-wrap wrap-anywhere pt-lg px-xl pb-sm border-0 bg-transparent text-app-text font-ui text-lg leading-normal outline-none agents-max-520:min-h-[calc(var(--space-xs)*15)] agents-max-520:px-sm agents-max-520:pt-sm agents-max-520:pb-xs agents-max-420:p-sm"
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-label="Chat message"
          aria-placeholder="Ask anything. @ files, $ skills, / commands"
          enterKeyHint="send"
          data-placeholder="Ask anything. @ files, $ skills, / commands"
          onInput={() => {
            historyNavRef.current = { index: null, draft: "" };
            syncValue();
          }}
          onPaste={composer.handlePaste}
          onKeyDown={(event) => {
            if (event.defaultPrevented || event.target !== editorRef.current)
              return;
            if (event.key === "Escape" && dictating) {
              event.preventDefault();
              void speech.cancel();
              return;
            }
            if (
              (event.key === "ArrowUp" || event.key === "ArrowDown") &&
              !event.shiftKey &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.altKey &&
              !hints.length &&
              !modelPickerOpen
            ) {
              const selection = window.getSelection();
              const editor = editorRef.current;
              if (selection?.rangeCount && selection.isCollapsed && editor) {
                const range = selection.getRangeAt(0);
                const all = document.createRange();
                all.selectNodeContents(editor);
                const lines = [...all.getClientRects()].filter(
                  (rect) => rect.height > 0,
                );
                const firstRect = lines.at(0);
                const lastRect = lines.at(-1);
                const caret = measureCaretRect(editor, range);
                const atTop =
                  !firstRect || !caret || caret.top <= firstRect.top + 2;
                const atBottom =
                  !lastRect || !caret || caret.bottom >= lastRect.bottom - 2;
                const atEdge = event.key === "ArrowUp" ? atTop : atBottom;
                if (atEdge && recallHistory(event.key === "ArrowUp" ? -1 : 1)) {
                  event.preventDefault();
                  return;
                }
              }
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
              return;
            }
          }}
        />
        {!value ? (
          <span
            className="agents-composer-placeholder absolute left-xl top-lg text-app-muted text-lg leading-normal pointer-events-none select-none agents-max-520:left-sm agents-max-520:top-sm"
            aria-hidden="true"
          >
            Ask anything. @ files, $ skills, / commands
          </span>
        ) : null}
        <div className="agents-composer-toolbar relative flex items-center flex-wrap gap-sm p-sm agents-max-520:gap-xs agents-max-520:px-xs agents-max-520:pt-xs agents-max-520:pb-sm">
          {hostFiles && (
            <IconButton
              label="Attach files"
              onClick={() => void pickFiles()}
            >
              <Paperclip size={15} />
            </IconButton>
          )}
          {contextAttachmentsEnabled && host.workspaceFocus && (
            <IconButton
              label="Attach workspace context"
              onClick={() => void addWorkspaceContext()}
            >
              <FileText size={15} />
            </IconButton>
          )}
          <div className="agents-composer-controls ml-auto flex items-center flex-wrap justify-end min-w-0 gap-sm agents-max-520:gap-xs">
            {tokenReportEnabled && onToggleTokenReport && contextUsage && (
              <Button
                size="sm"
                variant="ghost"
                className="agents-context-meter tabular-nums"
                aria-label="Open token report"
                aria-expanded={tokenReportOpen}
                onClick={onToggleTokenReport}
              >
                {formatCompactTokens(contextUsage.used)}{contextUsage.size ? ` / ${formatCompactTokens(contextUsage.size)}` : ""}
              </Button>
            )}
            <AgentModelPicker
              providers={providers}
              providerId={providerId}
              onProviderChange={onProviderChange}
              hiddenModelIds={hiddenModelIds}
              modelKey={modelKey}
              variant={variant}
              onModelChange={onModelChange}
              sourceId={sourceId}
              providerRunning={providerRunning}
              open={modelPickerOpen}
              onOpenChange={setModelPickerOpen}
            />
            <AgentModePicker
              mode={permissionMode}
              onChange={onPermissionModeChange}
            />
            {host.speechToText && (
              <IconButton
                label={`${
                  pushToTalk
                    ? "Hold to dictate"
                    : dictating
                      ? "Stop dictation"
                      : "Start dictation"
                }${shortcut ? ` (${formatShortcut(shortcut)})` : ""}`}
                className={`agents-composer-mic ${dictating ? "[html_&]:text-app-error" : ""}`.trim()}
                active={dictating}
                disabled={speech.state.phase === "stopping"}
                onMouseDown={(event) => event.preventDefault()}
                onPointerDown={(event) => {
                  if (!pushToTalk || event.button !== 0) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  startDictation();
                }}
                onPointerUp={() => {
                  if (pushToTalk) void speech.stop();
                }}
                onPointerCancel={() => {
                  if (pushToTalk) void speech.stop();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && dictating) {
                    event.preventDefault();
                    void speech.cancel();
                    return;
                  }
                  if (!pushToTalk || (event.key !== " " && event.key !== "Enter")) {
                    return;
                  }
                  event.preventDefault();
                  if (!event.repeat) startDictation();
                }}
                onKeyUp={(event) => {
                  if (!pushToTalk || (event.key !== " " && event.key !== "Enter")) {
                    return;
                  }
                  event.preventDefault();
                  void speech.stop();
                }}
                onClick={() => {
                  if (pushToTalk) return;
                  if (dictating) void speech.stop();
                  else startDictation();
                }}
              >
                <Mic size={15} />
              </IconButton>
            )}
            {busy ? (
              <IconButton
                label="Stop"
                className="agents-composer-send agents-composer-stop inline-flex! items-center! justify-center! w-control-md! h-control-md! border-0! rounded-circle! bg-app-error! text-app-accent-text! enabled:hover:bg-app-error! enabled:hover:text-app-accent-text! disabled:opacity-40! disabled:cursor-not-allowed!"
                onClick={onStop}
              >
                <Square size={14} />
              </IconButton>
            ) : (
              <IconButton
                label="Send"
                className="agents-composer-send inline-flex! items-center! justify-center! w-control-md! h-control-md! border-0! rounded-circle! bg-app-accent! text-app-accent-text! enabled:hover:bg-app-accent! enabled:hover:text-app-accent-text! disabled:opacity-40! disabled:cursor-not-allowed!"
                onClick={() => void submit()}
                disabled={!canSubmit}
              >
                <ArrowUp size={16} />
              </IconButton>
            )}
          </div>
        </div>
      </div>
      <div className={`agents-composer-footer flex flex-wrap items-center justify-end gap-sm mt-sm agents-max-520:gap-xs ${dock ? "pointer-events-none! *:pointer-events-auto" : ""}`.trim()}>
        <AgentBranchPicker root={projectPath} />
      </div>
    </div>
  );
}
