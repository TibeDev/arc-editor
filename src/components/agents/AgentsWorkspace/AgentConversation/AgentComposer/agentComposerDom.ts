import type { AgentsHostFiles } from "../../../host";
import { pathsFromUriList } from "../../../../../lib/agents/paths";

export const ARC_FILE_MIME = "application/x-arc-file";
export const DICTATION_PREVIEW_CHARS = 160;
export const DICTATION_BARS = [0.55, 0.85, 1, 0.72, 0.95, 0.62, 0.8];

export function formatCompactTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

function rangeBounds(target: Range): DOMRect | null {
  const rect = target.getBoundingClientRect();
  return rect.width || rect.height ? rect : null;
}

export function measureCaretRect(editor: HTMLElement, range: Range): DOMRect | null {
  const direct = rangeBounds(range) ?? [...range.getClientRects()].at(0);
  if (direct) return direct;
  if (!range.collapsed || !editor.contains(range.startContainer)) return null;
  const saved = range.cloneRange();
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  range.cloneRange().insertNode(marker);
  const box = marker.getBoundingClientRect();
  marker.remove();
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(saved);
  return box.width || box.height ? box : null;
}

export function pathsFromTransfer(
  data: Pick<DataTransfer, "getData"> & { files: ArrayLike<File> },
): string[] {
  const paths = new Set<string>();
  const arcPath = data.getData(ARC_FILE_MIME);
  if (arcPath) paths.add(arcPath);
  for (const path of pathsFromUriList(data.getData("text/uri-list"))) {
    paths.add(path);
  }
  for (const file of Array.from(data.files)) {
    const path = (file as File & { path?: string }).path;
    if (path) paths.add(path);
  }
  return [...paths];
}


export type PendingAttachment = {
  key: string;
  name: string;
  path?: string;
  thumbnail?: string;
};

export type Attachment = PendingAttachment & { id: string };

export function imageKey(file: File): string {
  const path = (file as File & { path?: string }).path;
  return path
    ? `path:${path}`
    : `image:${file.name}:${file.size}:${file.type}`;
}

export const FILE_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';

export function newAttachmentId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
}

export async function savePastedImage(
  file: File,
  files: AgentsHostFiles | undefined,
): Promise<PendingAttachment> {
  const thumbnail = URL.createObjectURL(file);
  const existingPath = (file as File & { path?: string }).path;
  const extension = file.type.split("/")[1] || "png";
  const name = file.name || `pasted-image-${Date.now()}.${extension}`;
  if (existingPath) {
    return { key: `path:${existingPath}`, name, path: existingPath, thumbnail };
  }
  const path = files
    ? await files.saveImage(file, name).catch(() => undefined)
    : undefined;
  return path
    ? { key: imageKey(file), name, path, thumbnail }
    : { key: imageKey(file), name, thumbnail };
}

export function tokenLeftOfText(range: Range): { node: Text; token: HTMLElement } | null {
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return null;
  const node = range.startContainer as Text;
  let previous = node.previousSibling;
  while (previous?.nodeType === Node.TEXT_NODE && !previous.textContent) {
    previous = previous.previousSibling;
  }
  if (previous instanceof HTMLElement && previous.dataset.fileId) {
    return { node, token: previous };
  }
  return null;
}

export function tokenBeforeCaret(range: Range): HTMLElement | null {
  const inside =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  const directlyInside = inside?.closest<HTMLElement>("[data-file-id]");
  if (directlyInside) return directlyInside;
  let node: Node | null = null;
  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    if (range.startOffset === 0) node = range.startContainer.previousSibling;
  } else {
    node = range.startContainer.childNodes[range.startOffset - 1] ?? null;
  }
  while (node) {
    if (node instanceof HTMLElement && node.dataset.fileId) return node;
    if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) {
      node = node.previousSibling;
      continue;
    }
    break;
  }
  return null;
}

export function selectRange(range: Range) {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function placeCaretAfter(token: HTMLElement) {
  const range = document.createRange();
  range.setStartAfter(token);
  range.collapse(true);
  selectRange(range);
  return range;
}

