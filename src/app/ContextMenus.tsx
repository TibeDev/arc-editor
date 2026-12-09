import type { PluginContextMenuItem } from "../lib/pluginRuntime";
import type { DiskFile } from "../lib/files";
import { parentDirectory } from "./helpers";
import type { ContextMenuState, FileClipboard, NewItemKind } from "./types";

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
  return (
    <div
      className="context-menu ui-menu"
      style={{ left: contextMenu.x, top: contextMenu.y }}
      onMouseLeave={onClose}
      onClick={(event) => event.stopPropagation()}
    >
      {contextMenu.target ? (
        (() => {
          const target = contextMenu.target;
          return (
            <>
              {pluginContextMenuItems.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => void onRunPluginContextMenuItem(item, target)}
                >
                  {item.label}
                </button>
              ))}
              {pluginContextMenuItems.length > 0 && (
                <div className="menu-divider" />
              )}
              {pluginContextMenuItems.length === 0 && (
                <div className="menu-divider" />
              )}
              <button
                type="button"
                onClick={() => {
                  const directory =
                    target.kind === "directory"
                      ? target.path
                      : parentDirectory(target.path);
                  onStartCreating("file", directory);
                }}
              >
                Create File
              </button>
              <button
                type="button"
                onClick={() => {
                  const directory =
                    target.kind === "directory"
                      ? target.path
                      : parentDirectory(target.path);
                  onStartCreating("folder", directory);
                }}
              >
                Create Folder
              </button>
              <div className="menu-divider" />
              <button type="button" onClick={() => onStartRename(target)}>
                Rename <kbd>F2</kbd>
              </button>
              <button type="button" onClick={() => onDuplicate(target)}>
                Duplicate
              </button>
              <button type="button" onClick={() => onCopy(target)}>
                Copy <kbd>Ctrl+C</kbd>
              </button>
              <button
                type="button"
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
                <kbd>Ctrl+V</kbd>
              </button>
              <div className="menu-divider" />
              <button
                type="button"
                className="danger-item"
                onClick={onDeleteSelection}
              >
                Delete <kbd>Del</kbd>
              </button>
              <div className="menu-divider" />
              <button
                type="button"
                onClick={() => onOpenContainingFolder(target)}
              >
                Open Containing Folder
              </button>
              <button type="button" onClick={() => onCopyPath(target, false)}>
                Copy Path
              </button>
              <button type="button" onClick={() => onCopyPath(target, true)}>
                Copy Relative Path
              </button>
            </>
          );
        })()
      ) : (
        <>
          {pluginContextMenuItems.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => void onRunPluginContextMenuItem(item)}
            >
              {item.label}
            </button>
          ))}
          {pluginContextMenuItems.length > 0 && <div className="menu-divider" />}
          {pluginContextMenuItems.length === 0 && <div className="menu-divider" />}
          <button
            type="button"
            disabled={!fileClipboard}
            onClick={() => onPaste("")}
          >
            Paste here <kbd>Ctrl+V</kbd>
          </button>
          <div className="menu-divider" />
          <button type="button" onClick={() => onOpenContainingFolder()}>
            Open Containing Folder
          </button>
          <div className="menu-divider" />
          <button type="button" onClick={() => onStartCreating("file")}>
            Create File
          </button>
          <button type="button" onClick={() => onStartCreating("folder")}>
            Create Folder
          </button>
        </>
      )}
    </div>
  );
}
