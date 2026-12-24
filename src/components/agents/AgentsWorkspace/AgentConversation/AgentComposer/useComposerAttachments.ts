import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  FormEvent as ReactFormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  RefObject,
} from "react";
import type { AgentsHostFiles } from "../../../host";
import { basename } from "../../../../../lib/paths";
import {
  ARC_FILE_MIME,
  FILE_ICON_SVG,
  imageKey,
  newAttachmentId,
  pathsFromTransfer,
  placeCaretAfter,
  savePastedImage,
  selectRange,
  tokenBeforeCaret,
  tokenLeftOfText,
} from "./agentComposerDom";
import type { Attachment, PendingAttachment } from "./agentComposerDom";

function handleComposerDragOver(event: ReactDragEvent<HTMLDivElement>) {
  if (
    event.dataTransfer.types.includes(ARC_FILE_MIME) ||
    event.dataTransfer.types.includes("Files")
  ) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
}

export function useComposerAttachments({
  editorRef,
  boxRef,
  hostFiles,
  syncValue,
  getRange,
  insertText,
}: {
  editorRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  hostFiles: AgentsHostFiles | undefined;
  syncValue: () => void;
  getRange: () => Range | null;
  insertText: (text: string) => void;
}) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const attachmentsRef = useRef<Attachment[]>([]);
  const pendingSelectionRef = useRef<Range | null>(null);
  const skipBeforeInputRef = useRef(false);
  const pickingFilesRef = useRef(false);

  const applyAttachments = (next: Attachment[]) => {
    attachmentsRef.current = next;
    setAttachments(next);
  };

  useLayoutEffect(() => {
    const range = pendingSelectionRef.current;
    const editor = editorRef.current;
    if (!range || !editor) return;
    pendingSelectionRef.current = null;
    if (!editor.contains(range.startContainer)) return;
    editor.focus({ preventScroll: true });
    selectRange(range);
  }, [attachments, editorRef]);

  const removeAttachment = (id: string, focusEditor = false) => {
    const editor = editorRef.current;
    const token = editor
      ? [...editor.querySelectorAll<HTMLElement>("[data-file-id]")].find(
          (entry) => entry.dataset.fileId === id,
        )
      : null;
    let caret: Range | null = null;
    if (token) {
      caret = document.createRange();
      caret.setStartBefore(token);
      caret.collapse(true);
      token.remove();
    }
    applyAttachments(attachmentsRef.current.filter((entry) => entry.id !== id));
    if (focusEditor && editor && caret) {
      editor.focus({ preventScroll: true });
      selectRange(caret);
      pendingSelectionRef.current = caret.cloneRange();
    }
    syncValue();
  };

  const insertAttachments = (pending: PendingAttachment[]) => {
    const editor = editorRef.current;
    if (!editor || !pending.length) return;
    const existing = new Set([
      ...attachmentsRef.current.map((entry) => entry.key),
      ...[...editor.querySelectorAll<HTMLElement>("[data-file-key]")].flatMap(
        (token) => {
          const key = token.dataset.fileKey;
          return key ? [key] : [];
        },
      ),
    ]);
    const unique = pending.filter((entry) => {
      if (!entry.key || existing.has(entry.key)) return false;
      existing.add(entry.key);
      return true;
    });
    if (!unique.length) return;
    const added = unique.map((entry) => ({
      ...entry,
      id: newAttachmentId(),
    }));
    applyAttachments([...attachmentsRef.current, ...added]);
    editor.focus();
    const range = getRange();
    if (!range) return;
    range.deleteContents();
    let lastToken: HTMLElement | null = null;
    for (const attachment of added) {
      const token = document.createElement("span");
      token.className = "agents-file-token agents-image-token";
      token.contentEditable = "false";
      token.dataset.fileId = attachment.id;
      token.dataset.fileKey = attachment.key;
      if (attachment.path) token.dataset.filePath = attachment.path;
      if (attachment.thumbnail) {
        const image = document.createElement("img");
        image.className = "agents-file-thumb";
        image.src = attachment.thumbnail;
        image.alt = "";
        token.append(image);
      } else {
        const icon = document.createElement("span");
        icon.className = "agents-file-thumb agents-file-kind-icon";
        icon.innerHTML = FILE_ICON_SVG;
        token.append(icon);
      }
      const label = document.createElement("span");
      label.className = "agents-file-name";
      label.textContent = attachment.name;
      const remove = document.createElement("span");
      remove.className = "agents-file-remove";
      remove.textContent = "×";
      remove.setAttribute("role", "button");
      remove.setAttribute("aria-label", `Remove ${attachment.name}`);
      remove.tabIndex = 0;
      remove.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        removeAttachment(attachment.id, true);
      });
      token.append(label, remove);
      range.insertNode(token);
      range.setStartAfter(token);
      range.collapse(true);
      lastToken = token;
    }
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    syncValue();
    if (lastToken) {
      const caret = placeCaretAfter(lastToken);
      pendingSelectionRef.current = caret.cloneRange();
    }
  };

  const handledInKeyDown = () => {
    skipBeforeInputRef.current = true;
    window.setTimeout(() => {
      skipBeforeInputRef.current = false;
    }, 0);
  };

  const deleteTextBeforeCaret = (
    node: Text,
    offset: number,
    token: HTMLElement,
  ) => {
    const editor = editorRef.current;
    if (!editor || offset < 1) return;
    const text = node.textContent ?? "";
    const next = text.slice(0, offset - 1) + text.slice(offset);
    node.textContent = next;
    const range = document.createRange();
    if (next) {
      range.setStart(node, offset - 1);
    } else {
      node.remove();
      range.setStartAfter(token);
    }
    range.collapse(true);
    editor.focus({ preventScroll: true });
    selectRange(range);
    pendingSelectionRef.current = range.cloneRange();
    syncValue();
  };

  const insertFiles = (paths: string[]) => {
    insertAttachments(
      [...new Set(paths.filter(Boolean))].map((path) => ({
        key: `path:${path}`,
        name: basename(path) || path,
        path,
      })),
    );
  };

  const insertFilesEvent = useEffectEvent((paths: string[]) => {
    insertFiles(paths);
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const observer = new MutationObserver(() => {
      const live = new Set(
        [...editor.querySelectorAll<HTMLElement>("[data-file-id]")].map(
          (token) => token.dataset.fileId,
        ),
      );
      const next = attachmentsRef.current.filter((entry) => live.has(entry.id));
      if (next.length !== attachmentsRef.current.length) {
        attachmentsRef.current = next;
        setAttachments(next);
      }
    });
    observer.observe(editor, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [editorRef]);

  useEffect(() => {
    if (!hostFiles) return;
    return hostFiles.onDropPaths((paths, x, y) => {
      const box = boxRef.current?.getBoundingClientRect();
      if (!box) return;
      if (x < box.left || x > box.right || y < box.top || y > box.bottom)
        return;
      insertFilesEvent(paths);
    });
  }, [boxRef, hostFiles]);

  const pickFiles = async () => {
    if (!hostFiles || pickingFilesRef.current) return;
    pickingFilesRef.current = true;
    try {
      insertFiles(await hostFiles.pickFiles());
    } catch {
      // A dismissed picker is not an error; keep the draft unchanged.
    } finally {
      pickingFilesRef.current = false;
    }
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const paths = pathsFromTransfer(event.dataTransfer);
    if (!paths.length) return;
    event.preventDefault();
    insertFiles(paths);
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const token = target.closest<HTMLElement>("[data-file-id]");
    if (target.closest(".agents-file-remove") && token?.dataset.fileId) {
      event.preventDefault();
      event.stopPropagation();
      removeAttachment(token.dataset.fileId, true);
      return;
    }
    const file = target.closest<HTMLElement>("[data-file-path]");
    if (!file?.dataset.filePath) return;
    event.preventDefault();
    hostFiles?.reveal(file.dataset.filePath);
  };

  const handlePaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const imageFiles = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (imageFiles.length) {
      event.preventDefault();
      const existingKeys = new Set([
        ...attachmentsRef.current.map((entry) => entry.key),
        ...[
          ...(editorRef.current?.querySelectorAll<HTMLElement>(
            "[data-file-key]",
          ) ?? []),
        ].flatMap((token) => {
          const key = token.dataset.fileKey;
          return key ? [key] : [];
        }),
      ]);
      const images = imageFiles.filter((file) => {
        const key = imageKey(file);
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      });
      if (images.length) {
        void Promise.all(
          images.map((image) => savePastedImage(image, hostFiles)),
        ).then(insertAttachments);
      }
      return;
    }
    const paths = pathsFromTransfer(event.clipboardData);
    if (paths.length) {
      event.preventDefault();
      insertFiles(paths);
      return;
    }
    const text = event.clipboardData.getData("text/plain");
    if (text) {
      event.preventDefault();
      insertText(text);
    }
  };

  const handleBeforeInput = (event: ReactFormEvent<HTMLDivElement>) => {
    if (skipBeforeInputRef.current) {
      skipBeforeInputRef.current = false;
      event.preventDefault();
      return;
    }
    const input = event.nativeEvent as InputEvent;
    if (input.inputType !== "deleteContentBackward") return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const token = tokenBeforeCaret(range);
    if (token?.dataset.fileId) {
      event.preventDefault();
      handledInKeyDown();
      removeAttachment(token.dataset.fileId, true);
      return;
    }
    const text = tokenLeftOfText(range);
    if (text && range.startOffset > 0) {
      event.preventDefault();
      handledInKeyDown();
      deleteTextBeforeCaret(text.node, range.startOffset, text.token);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Backspace") return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const token = tokenBeforeCaret(range);
    if (token?.dataset.fileId) {
      event.preventDefault();
      removeAttachment(token.dataset.fileId, true);
      return;
    }
    const text = tokenLeftOfText(range);
    if (text && range.startOffset > 0) {
      event.preventDefault();
      deleteTextBeforeCaret(text.node, range.startOffset, text.token);
    }
  };

  return {
    attachments,
    pickFiles,
    removeAttachment,
    clearAttachments: () => applyAttachments([]),
    handleDragOver: handleComposerDragOver,
    handleDrop,
    handleClick,
    handlePaste,
    handleBeforeInput,
    handleKeyDown,
  };
}
