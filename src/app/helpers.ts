import { showArcDialog } from "../lib/dialog";
import { extensionOf } from "../lib/files";

export const focusOnMount = (node: HTMLInputElement | null) => node?.focus();

export function parentDirectory(path: string) {
  return path.split("/").slice(0, -1).join("/");
}

export function pathRemap(from: string, to: string, isDirectory: boolean) {
  return (path: string) =>
    path === from
      ? to
      : isDirectory && path.startsWith(`${from}/`)
        ? `${to}${path.slice(from.length)}`
        : path;
}

export const HIDDEN_TOOLBAR_ACTIONS_KEY =
  "arc.plugins.hidden-toolbar-actions";

export function parseHiddenToolbarActions(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value)
      ? [
          ...new Set(
            value.filter(
              (id): id is string => typeof id === "string" && id.length > 0,
            ),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

export function setHiddenToolbarAction(
  current: string[],
  id: string,
  hidden: boolean,
): string[] {
  if (hidden) return current.includes(id) ? current : [...current, id];
  return current.filter((entry) => entry !== id);
}

export function toolbarDropTarget(
  footer: HTMLDivElement,
  clientX: number,
  clientY?: number,
) {
  let targetId = "";
  let after = false;
  for (const button of footer.querySelectorAll<HTMLElement>(
    ":scope > [data-toolbar-id]",
  )) {
    const rect = button.getBoundingClientRect();
    if (
      clientY !== undefined &&
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    ) {
      const quarter = rect.width / 4;
      if (clientX >= rect.left + quarter && clientX <= rect.right - quarter) {
        return {
          targetId: button.dataset.toolbarId ?? "",
          after: false,
          group: true,
        };
      }
    }
    if (clientX < rect.left + rect.width / 2) {
      return {
        targetId: button.dataset.toolbarId ?? "",
        after: false,
        group: false,
      };
    }
    targetId = button.dataset.toolbarId ?? "";
    after = true;
  }
  return { targetId, after, group: false };
}

// eslint-disable-next-line quality/no-known-value-widening -- extensions come from arbitrary file names.
export const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
};

export const isImageName = (name: string) =>
  extensionOf(name) in IMAGE_MIME;

export function shouldActivatePaneOnHover({
  enabled,
  pointerType,
  buttons,
  resizing,
}: {
  enabled: boolean;
  pointerType: string;
  buttons: number;
  resizing: boolean;
}): boolean {
  return enabled && pointerType !== "touch" && buttons === 0 && !resizing;
}

export function editorFlushDelay(documentLength: number): number {
  if (documentLength >= 1024 * 1024) return 500;
  if (documentLength >= 256 * 1024) return 250;
  return 120;
}

export async function askDirtyChoice(
  label: string,
): Promise<"save" | "discard" | "cancel"> {
  const answer = await showArcDialog({
    title: "Unsaved changes",
    message: `Save changes to ${label} before continuing?`,
    buttons: [
      { label: "Save", value: "save", primary: true },
      { label: "Discard", value: "discard", danger: true },
      { label: "Cancel", value: "cancel" },
    ],
  });
  return answer === "save" || answer === "discard" ? answer : "cancel";
}

export async function confirmDialog(
  question: string,
  options: { title?: string; confirmLabel?: string } = {},
): Promise<boolean> {
  const answer = await showArcDialog({
    title: options.title ?? "Confirm action",
    message: question,
    buttons: [
      { label: "Cancel", value: "cancel" },
      { label: options.confirmLabel ?? "Confirm", value: "confirm", danger: true },
    ],
  });
  return answer === "confirm";
}
