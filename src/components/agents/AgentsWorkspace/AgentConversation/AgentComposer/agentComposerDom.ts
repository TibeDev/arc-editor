import { pathsFromUriList } from "../../../../../lib/agents/paths";

export const ARC_FILE_MIME = "application/x-arc-file";
export const DICTATION_PREVIEW_CHARS = 160;
export const DICTATION_BARS = [0.55, 0.85, 1, 0.72, 0.95, 0.62, 0.8];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const IMAGE_EXTENSIONS = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "image/avif": "avif",
} as const satisfies Record<string, string>;

type ImageMime = keyof typeof IMAGE_EXTENSIONS;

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

export function normalizeImageMime(type: string): string {
  return type.split(";")[0].trim().toLowerCase();
}

export function isSupportedImageMime(mime: string): boolean {
  return Object.hasOwn(IMAGE_EXTENSIONS, mime);
}

export function imageExtension(mime: string): string | undefined {
  return Object.hasOwn(IMAGE_EXTENSIONS, mime)
    ? IMAGE_EXTENSIONS[mime as ImageMime]
    : undefined;
}

export function pastedImageName(file: File, mime: string): string {
  const trimmed = file.name?.trim().split(/[\\/]/).pop();
  if (trimmed) return trimmed;
  return `pasted-image-${Date.now()}.${imageExtension(mime) ?? "png"}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Image read failed"));
    reader.onabort = () => reject(new Error("Image read aborted"));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string" && result.startsWith("data:")) {
        resolve(result);
        return;
      }
      reject(new Error("Image read failed"));
    };
    reader.readAsDataURL(file);
  });
}

export type Attachment = {
  id: string;
  name: string;
  path?: string;
  mime?: string;
  dataUrl?: string;
};

export function isImageAttachment(
  attachment: Attachment,
): attachment is Attachment & { mime: string; dataUrl: string } {
  return Boolean(attachment.mime && attachment.dataUrl);
}

export function newAttachmentId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
}

export function selectRange(range: Range) {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
