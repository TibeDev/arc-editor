import { useEffect, useEffectEvent, useRef, useState } from "react";
import type {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent as ReactDragEvent,
  RefObject,
} from "react";
import type { AgentsHostFiles } from "../../../host";
import { basename } from "../../../../../lib/paths";
import {
  ARC_FILE_MIME,
  MAX_IMAGE_BYTES,
  isSupportedImageMime,
  newAttachmentId,
  normalizeImageMime,
  pathsFromTransfer,
  pastedImageName,
  readFileAsDataUrl,
} from "./agentComposerDom";
import type { Attachment } from "./agentComposerDom";

function handleComposerDragOver(event: ReactDragEvent<HTMLDivElement>) {
  if (
    event.dataTransfer.types.includes(ARC_FILE_MIME) ||
    event.dataTransfer.types.includes("Files")
  ) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable]"));
}

function clipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files ?? []);
  if (!files.length && data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files;
}

export function useComposerAttachments({
  editorRef,
  boxRef,
  hostFiles,
  insertText,
}: {
  editorRef: RefObject<HTMLDivElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  hostFiles: AgentsHostFiles | undefined;
  insertText: (text: string) => void;
}) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const attachmentsRef = useRef<Attachment[]>([]);
  const pickingFilesRef = useRef(false);
  const lifecycleRef = useRef({ mounted: false, generation: 0 });
  const hostFilesRef = useRef(hostFiles);
  const insertTextRef = useRef(insertText);

  useEffect(() => {
    const lifecycle = lifecycleRef.current;
    lifecycle.mounted = true;
    return () => {
      lifecycle.mounted = false;
      lifecycle.generation += 1;
    };
  }, []);

  useEffect(() => {
    hostFilesRef.current = hostFiles;
    insertTextRef.current = insertText;
  }, [hostFiles, insertText]);

  const applyAttachments = (next: Attachment[]) => {
    attachmentsRef.current = next;
    setAttachments(next);
  };

  const removeAttachment = (id: string, focusEditor = false) => {
    applyAttachments(
      attachmentsRef.current.filter((attachment) => attachment.id !== id),
    );
    setError(null);
    if (focusEditor) editorRef.current?.focus({ preventScroll: true });
  };

  const insertFiles = (paths: string[], focusEditor = true) => {
    const existing = new Set(
      attachmentsRef.current.flatMap((attachment) =>
        attachment.path ? [attachment.path] : [],
      ),
    );
    const added: Attachment[] = [];
    for (const path of paths) {
      if (!path || existing.has(path)) continue;
      existing.add(path);
      added.push({
        id: newAttachmentId(),
        name: basename(path) || path,
        path,
      });
    }
    if (!added.length) return;
    applyAttachments([...attachmentsRef.current, ...added]);
    setError(null);
    if (focusEditor) editorRef.current?.focus({ preventScroll: true });
  };

  const insertImages = async (files: File[], focusEditor: boolean) => {
    const generation = lifecycleRef.current.generation;
    const valid: Array<{ name: string; mime: string; file: File }> = [];
    const errors: string[] = [];
    for (const file of files) {
      const mime = normalizeImageMime(file.type);
      if (!isSupportedImageMime(mime)) {
        errors.push(`Unsupported image type${mime ? `: ${mime}` : ""}.`);
        continue;
      }
      const name = pastedImageName(file, mime);
      if (file.size > MAX_IMAGE_BYTES) {
        errors.push(`${name} is too large. Maximum size is 10 MiB.`);
        continue;
      }
      valid.push({ name, mime, file });
    }
    const results = await Promise.all(
      valid.map(async (entry) => {
        try {
          return { ...entry, dataUrl: await readFileAsDataUrl(entry.file) };
        } catch {
          return { ...entry, dataUrl: null };
        }
      }),
    );
    const lifecycle = lifecycleRef.current;
    if (!lifecycle.mounted || lifecycle.generation !== generation) return;
    const seen = new Set(
      attachmentsRef.current.flatMap((attachment) =>
        attachment.dataUrl ? [attachment.dataUrl] : [],
      ),
    );
    const added: Attachment[] = [];
    for (const result of results) {
      if (!result.dataUrl) {
        errors.push(`Could not read ${result.name}.`);
        continue;
      }
      if (seen.has(result.dataUrl)) continue;
      seen.add(result.dataUrl);
      added.push({
        id: newAttachmentId(),
        name: result.name,
        mime: result.mime,
        dataUrl: result.dataUrl,
      });
    }
    if (added.length) {
      applyAttachments([...attachmentsRef.current, ...added]);
      if (focusEditor) editorRef.current?.focus({ preventScroll: true });
    }
    setError(errors.length ? errors.join(" ") : null);
  };

  const dropFilesEvent = useEffectEvent((paths: string[]) => {
    insertFiles(paths);
  });

  useEffect(() => {
    if (!hostFiles) return;
    return hostFiles.onDropPaths((paths, x, y) => {
      const box = boxRef.current?.getBoundingClientRect();
      if (!box) return;
      if (x < box.left || x > box.right || y < box.top || y > box.bottom)
        return;
      dropFilesEvent(paths);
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

  const handlePasteData = (
    data: DataTransfer,
    preventDefault: () => void,
    fromEditor: boolean,
  ) => {
    const files = clipboardFiles(data);
    const images = files.filter((file) =>
      normalizeImageMime(file.type).startsWith("image/"),
    );
    if (images.length) {
      preventDefault();
      void insertImages(images, fromEditor);
      return;
    }
    const paths = pathsFromTransfer({
      getData: (type) => data.getData(type),
      files,
    });
    if (paths.length) {
      preventDefault();
      insertFiles(paths, fromEditor);
      return;
    }
    const text = data.getData("text/plain");
    if (!text) return;
    setError(null);
    if (!fromEditor) insertTextRef.current(text);
  };

  const onGlobalPaste = useEffectEvent((event: ClipboardEvent) => {
    if (event.defaultPrevented) return;
    const editor = editorRef.current;
    const target = event.target;
    if (
      editor &&
      target instanceof Node &&
      (target === editor || editor.contains(target))
    ) {
      return;
    }
    if (isEditableTarget(target)) return;
    const data = event.clipboardData;
    if (!data) return;
    handlePasteData(data, () => event.preventDefault(), false);
  });

  useEffect(() => {
    const listener = (event: ClipboardEvent) => onGlobalPaste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, []);

  const handlePaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const data = event.clipboardData;
    if (!data) return;
    handlePasteData(data, () => event.preventDefault(), true);
  };

  return {
    attachments,
    error,
    clearError: () => setError(null),
    pickFiles,
    removeAttachment,
    clearAttachments: () => {
      applyAttachments([]);
      setError(null);
    },
    handleDragOver: handleComposerDragOver,
    handleDrop,
    handlePaste,
  };
}
