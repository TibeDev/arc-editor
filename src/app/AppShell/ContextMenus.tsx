import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { PluginContextMenuItem } from "../../lib/pluginRuntime";
import type { DiskFile } from "../../lib/files";
import { menuIndex, restoreFocus, typeaheadIndex } from "../../lib/a11y";
import { parentDirectory } from "../helpers";
import type { ContextMenuState, FileClipboard, NewItemKind } from "../types";
import { Button, usePopoverLayer } from "../../ui";

export function ContextMenus({
  contextMenu,
  pluginContextMenuItems,
  fileClipboard,
  onRunPluginContextMenuItem,
  onClose,
  onStartCreating,
  onStartRename,
  onDuplicate,
  onCopy,
  onPaste,
  onDeleteSelection,
  onOpenContainingFolder,
  onCopyPath,
}: {
  contextMenu: ContextMenuState;
  pluginContextMenuItems: PluginContextMenuItem[];
  fileClipboard: FileClipboard | null;
  onRunPluginContextMenuItem: (
    item: PluginContextMenuItem,
    target?: DiskFile,
  ) => void;
  onClose: () => void;
  onStartCreating: (kind: NewItemKind, directory?: string) => void;
  onStartRename: (target: DiskFile) => void;
  onDuplicate: (target: DiskFile) => void;
  onCopy: (target: DiskFile) => void;
  onPaste: (directory: string) => void;
  onDeleteSelection: () => void;
  onOpenContainingFolder: (target?: DiskFile) => void;
  onCopyPath: (target: DiskFile, relative: boolean) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  usePopoverLayer(menuRef);

  useEffect(() => {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const targetPath = contextMenu.target?.path;
    const row = targetPath
      ? document.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(targetPath)}"]`)
      : null;
    returnFocusRef.current = active && active !== document.body ? active : row;
    const menu = menuRef.current;
    menu?.querySelector<HTMLElement>(".ui-menu-item:not(:disabled)")?.focus();
    return () => restoreFocus(returnFocusRef.current);
  }, [contextMenu.target?.path]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    const items = Array.from(menu.querySelectorAll<HTMLElement>(".ui-menu-item"))
      .filter((element) => !(element as HTMLButtonElement).disabled);
    if (!items.length) return;
    const current = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
    const next = menuIndex(current, items.length, event.key);
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = typeaheadIndex(
        items.map((item) => item.textContent ?? ""),
        current,
        event.key,
      );
      if (match !== null) {
        event.preventDefault();
        items[match]?.focus();
      }
    }
  };

  return (
    <div
      ref={menuRef}
      popover="manual"
      className="context-menu ui-menu"
      role="menu"
      aria-label="File actions"
      tabIndex={-1}
      style={{ left: contextMenu.x, top: contextMenu.y }}
      onMouseLeave={onClose}
      onClick={(event) => {
        event.stopPropagation();
        const target = event.target as HTMLElement;
        if (target.closest("button:not(:disabled)")) onClose();
      }}
      onKeyDown={onMenuKeyDown}
    >
      {contextMenu.target ? (
        (() => {
          const target = contextMenu.target;
          return (
            <>
              {pluginContextMenuItems.map((item) => (
                <Button
                variant="ghost"
                  type="button"
                  role="menuitem"
                  className="ui-menu-item"
                  key={item.id}
                  onClick={() => void onRunPluginContextMenuItem(item, target)}
                >
                  {item.label}
                </Button>
              ))}
              <div className="menu-divider ui-menu-separator" role="separator" />
              <Button
                variant="ghost"
                type="button"
                role="menuitem"
                className="ui-menu-item"
                onClick={() => {
                  const directory =
                    target.kind === "directory"
                      ? target.path
                      : parentDirectory(target.path);
                  onStartCreating("file", directory);
                }}
              >
                Create File
              </Button>
              <Button
                variant="ghost"
                type="button"
                role="menuitem"
                className="ui-menu-item"
                onClick={() => {
                  const directory =
                    target.kind === "directory"
                      ? target.path
                      : parentDirectory(target.path);
                  onStartCreating("folder", directory);
                }}
              >
                Create Folder
              </Button>
              <div className="menu-divider ui-menu-separator" role="separator" />
              <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onStartRename(target)}>
                Rename <kbd className="ui-menu-shortcut">F2</kbd>
              </Button>
              <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onDuplicate(target)}>
                Duplicate
              </Button>
              <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onCopy(target)}>
                Copy <kbd className="ui-menu-shortcut">Ctrl+C</kbd>
              </Button>
              <Button
                variant="ghost"
                type="button"
                role="menuitem"
                className="ui-menu-item"
                disabled={!fileClipboard}
                onClick={() =>
                  onPaste(
                    target.kind === "directory"
                      ? target.path
                      : parentDirectory(target.path),
                  )
                }
              >
                Paste{" "}
                {target.kind === "directory" ? "into Folder" : "Beside"}{" "}
                <kbd className="ui-menu-shortcut">Ctrl+V</kbd>
              </Button>
              <div className="menu-divider ui-menu-separator" role="separator" />
              <Button
                variant="ghost"
                type="button"
                role="menuitem"
                className="ui-menu-item danger-item is-danger"
                onClick={onDeleteSelection}
              >
                Delete <kbd className="ui-menu-shortcut">Del</kbd>
              </Button>
              <div className="menu-divider ui-menu-separator" role="separator" />
              <Button
                variant="ghost"
                type="button"
                role="menuitem"
                className="ui-menu-item"
                onClick={() => onOpenContainingFolder(target)}
              >
                Open Containing Folder
              </Button>
              <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onCopyPath(target, false)}>
                Copy Path
              </Button>
              <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onCopyPath(target, true)}>
                Copy Relative Path
              </Button>
            </>
          );
        })()
      ) : (
        <>
          {pluginContextMenuItems.map((item) => (
            <Button
                variant="ghost"
              type="button"
              role="menuitem"
              className="ui-menu-item"
              key={item.id}
              onClick={() => void onRunPluginContextMenuItem(item)}
            >
              {item.label}
            </Button>
          ))}
          <div className="menu-divider ui-menu-separator" role="separator" />
          <Button
                variant="ghost"
            type="button"
            role="menuitem"
            className="ui-menu-item"
            disabled={!fileClipboard}
            onClick={() => onPaste("")}
          >
            Paste here <kbd className="ui-menu-shortcut">Ctrl+V</kbd>
          </Button>
          <div className="menu-divider ui-menu-separator" role="separator" />
          <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onOpenContainingFolder()}>
            Open Containing Folder
          </Button>
          <div className="menu-divider ui-menu-separator" role="separator" />
          <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onStartCreating("file")}>
            Create File
          </Button>
          <Button variant="ghost" type="button" role="menuitem" className="ui-menu-item" onClick={() => onStartCreating("folder")}>
            Create Folder
          </Button>
        </>
      )}
    </div>
  );
}
