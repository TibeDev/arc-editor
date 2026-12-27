import { useEffect, useLayoutEffect, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type * as Monaco from "monaco-editor";
import { collectGroupIds } from "../../lib/splitLayout";
import type { GroupId, LayoutNode, SplitPlacement } from "../../lib/splitLayout";
import { DEFAULT_SETTINGS, SETTINGS_LIMITS } from "../../lib/settings";
import type { AppSettings } from "../../lib/settings";
import type { DiskFile } from "../../lib/files";
import { matchesShortcut } from "../../lib/shortcuts";
import type { AppScreen } from "../../lib/machinePreferences";
import { parentDirectory } from "../helpers";
import type { PluginCommand, PluginKeybinding } from "../../lib/pluginRuntime";
import type {
  ContextMenuState,
  EditorGroup,
  FileClipboard,
  NewItemKind,
  UndoBatch,
} from "../types";

export function useKeyboard({
  layout,
  groups,
  activeGroupId,
  setActiveGroupId,
  setActiveTab,
  editorViews,
  commandPaletteOpen,
  setCommandPaletteOpen,
  setCommandQuery,
  contextMenu,
  setContextMenu,
  settingsOpen,
  setSettingsOpen,
  themeMakerOpen,
  setThemeMakerOpen,
  renamingPath,
  newItemKind,
  selectedPath,
  selectedPaths,
  setSelectedPath,
  setSelectedPaths,
  setSelectedDirectory,
  setSelectionAnchor,
  selectedDirectory,
  files,
  settings,
  updateSettings,
  setViewerOpen,
  fileClipboard,
  undoStack,
  workspace,
  screen,
  pluginCommands,
  pluginKeybindings,
  conditionMatches,
  runPaletteCommand,
  currentSelection,
  deleteEntries,
  undoDeletion,
  copyEntry,
  pasteEntry,
  startRename,
  startCreating,
  formatFile,
  saveFile,
  closeTab,
  openWorkspace,
  openTerminal,
  openPreview,
  toggleScreen,
  enabled = true,
  createSplitGroup,
  onDebugStart,
  onDebugStop,
  onDebugRestart,
  onDebugStepOver,
  onDebugStepInto,
  onDebugStepOut,
  onDebugToggleBreakpoint,
}: {
  layout: LayoutNode;
  groups: EditorGroup[];
  activeGroupId: GroupId;
  setActiveGroupId: Dispatch<SetStateAction<GroupId>>;
  setActiveTab: (groupId: GroupId, path: string) => void;
  editorViews: MutableRefObject<
    Map<string, Map<GroupId, Monaco.editor.IStandaloneCodeEditor>>
  >;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setCommandQuery: Dispatch<SetStateAction<string>>;
  contextMenu: ContextMenuState | null;
  setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  settingsOpen: boolean;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  themeMakerOpen: boolean;
  setThemeMakerOpen: Dispatch<SetStateAction<boolean>>;
  renamingPath: string;
  newItemKind: NewItemKind | null;
  selectedPath: string;
  selectedPaths: Set<string>;
  setSelectedPath: Dispatch<SetStateAction<string>>;
  setSelectedPaths: Dispatch<SetStateAction<Set<string>>>;
  setSelectedDirectory: Dispatch<SetStateAction<string>>;
  setSelectionAnchor: (value: string) => void;
  selectedDirectory: string;
  files: DiskFile[];
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setViewerOpen: Dispatch<SetStateAction<boolean>>;
  fileClipboard: FileClipboard | null;
  undoStack: UndoBatch[];
  workspace: string;
  screen: AppScreen;
  pluginCommands: PluginCommand[];
  pluginKeybindings: PluginKeybinding[];
  conditionMatches: (pluginId: string, condition?: string) => boolean;
  runPaletteCommand: (command: PluginCommand) => Promise<void>;
  currentSelection: () => DiskFile[];
  deleteEntries: (entries: DiskFile[]) => Promise<void>;
  undoDeletion: () => Promise<void>;
  copyEntry: (entry: DiskFile) => void;
  pasteEntry: (destination: string) => Promise<void>;
  startRename: (target: DiskFile) => void;
  startCreating: (kind: NewItemKind, directory?: string) => void;
  formatFile: (path: string) => Promise<void>;
  saveFile: (path: string) => Promise<boolean>;
  closeTab: (groupId: GroupId, path: string) => Promise<void>;
  openWorkspace: () => Promise<void>;
  openTerminal: () => void;
  openPreview: (url?: string) => void;
  toggleScreen: () => void;
  enabled?: boolean;
  createSplitGroup: (targetId: GroupId, placement: SplitPlacement) => GroupId;
  onDebugStart: () => void;
  onDebugStop: () => void;
  onDebugRestart: () => void;
  onDebugStepOver: () => void;
  onDebugStepInto: () => void;
  onDebugStepOut: () => void;
  onDebugToggleBreakpoint: () => void;
}) {
  const folderChord = useRef(false);
  const folderChordTimer = useRef<number | undefined>(undefined);

  const handleKey = (event: KeyboardEvent) => {
    if (!enabled) return;
    const key = event.key.toLowerCase();
    const target = event.target as HTMLElement;
    if ((event.ctrlKey || event.metaKey) && key === "tab") {
      event.preventDefault();
      const inLayout = collectGroupIds(layout);
      const ordered = [
        ...inLayout,
        ...groups
          .map((group) => group.id)
          .filter((id) => !inLayout.includes(id)),
      ];
      const step = event.shiftKey ? -1 : 1;
      if (ordered.length > 1) {
        const current = Math.max(0, ordered.indexOf(activeGroupId));
        const nextId =
          ordered[(current + step + ordered.length) % ordered.length];
        setActiveGroupId(nextId);
        const nextGroup = groups.find((group) => group.id === nextId);
        const view = nextGroup?.activePath
          ? editorViews.current.get(nextGroup.activePath)?.get(nextId)
          : undefined;
        requestAnimationFrame(() => view?.focus());
      } else {
        const group = groups.find((entry) => entry.id === activeGroupId);
        if (group && group.tabs.length > 1) {
          const current = Math.max(0, group.tabs.indexOf(group.activePath));
          const nextPath =
            group.tabs[
              (current + step + group.tabs.length) % group.tabs.length
            ];
          setActiveTab(group.id, nextPath);
          const view = editorViews.current.get(nextPath)?.get(group.id);
          requestAnimationFrame(() => view?.focus());
        }
      }
      return;
    }
    if (
      (event.key === "F2" || event.key === "Delete") &&
      target.matches("input, textarea, [contenteditable='true']")
    )
      return;
    if (event.key === "Escape") {
      if (commandPaletteOpen) {
        setCommandPaletteOpen(false);
        return;
      }
      const hadMenu = Boolean(contextMenu);
      setContextMenu(null);
      if (hadMenu) return;
      const inViewer =
        !settingsOpen &&
        !themeMakerOpen &&
        Boolean(target.closest(".file-explorer")) &&
        !target.matches("input, textarea, [contenteditable='true']");
      if (inViewer && !renamingPath && !newItemKind) {
        if (selectedPath || selectedPaths.size) {
          setSelectedPath("");
          setSelectedPaths(new Set());
          setSelectedDirectory("");
          setSelectionAnchor("");
        }
      }
      return;
    }
    if (event.key === "F2" && selectedPath) {
      event.preventDefault();
      const entry = files.find((file) => file.path === selectedPath);
      if (entry) startRename(entry);
      return;
    }
    if (!target.closest(".monaco-editor")) {
      const ctrlOrMeta = event.ctrlKey || event.metaKey;
      const plain = !ctrlOrMeta && !event.altKey;
      if (event.key === "F5") {
        if (event.shiftKey && ctrlOrMeta) {
          event.preventDefault();
          onDebugRestart();
          return;
        }
        if (event.shiftKey && plain) {
          event.preventDefault();
          onDebugStop();
          return;
        }
        if (plain) {
          event.preventDefault();
          onDebugStart();
          return;
        }
      }
      if (event.key === "F9" && plain) {
        event.preventDefault();
        onDebugToggleBreakpoint();
        return;
      }
      if (event.key === "F10" && plain) {
        event.preventDefault();
        onDebugStepOver();
        return;
      }
      if (event.key === "F11") {
        if (event.shiftKey && plain) {
          event.preventDefault();
          onDebugStepOut();
          return;
        }
        if (plain) {
          event.preventDefault();
          onDebugStepInto();
          return;
        }
      }
    }
    if (event.key === "Delete" && selectedPath) {
      event.preventDefault();
      setContextMenu(null);
      void deleteEntries(currentSelection());
      return;
    }
    if (event.altKey && event.shiftKey && key === "f") {
      event.preventDefault();
      const group = groups.find((entry) => entry.id === activeGroupId);
      if (group?.activePath) void formatFile(group.activePath);
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.shiftKey && key === "p") {
      event.preventDefault();
      setCommandPaletteOpen(true);
      setCommandQuery("");
      return;
    }
    if (modifier && event.shiftKey && key === "a") {
      event.preventDefault();
      toggleScreen();
      return;
    }
    if (modifier && event.altKey && key === "p") {
      event.preventDefault();
      openPreview();
      return;
    }
    const pluginBinding = pluginKeybindings.find(
      (binding) =>
        conditionMatches(binding.pluginId, binding.condition) &&
        matchesShortcut(event, binding.shortcut),
    );
    if (pluginBinding) {
      const command = pluginCommands.find(
        (candidate) => candidate.id === pluginBinding.commandId,
      );
      if (command) {
        event.preventDefault();
          void runPaletteCommand(command);
        return;
      }
    }
    const pluginCommand = pluginCommands.find(
      (command) => command.shortcut && matchesShortcut(event, command.shortcut),
    );
    if (pluginCommand) {
      event.preventDefault();
      void runPaletteCommand(pluginCommand);
      return;
    }
    if (!modifier) return;
    if (key === "t") {
      event.preventDefault();
      openTerminal();
      return;
    }
    if (key === "n") {
      event.preventDefault();
      startCreating(event.shiftKey ? "folder" : "file");
      return;
    }
    const inFileViewer =
      !settingsOpen &&
      !themeMakerOpen &&
      Boolean(
        target.closest(".file-explorer, .context-menu") ||
        contextMenu ||
        (target === document.body &&
          (selectedPath ||
            undoStack.some((batch) => batch.workspace === workspace))),
      ) &&
      !target.matches("input, textarea, [contenteditable='true']");
    if (
      inFileViewer &&
      key === "z" &&
      undoStack.some((batch) => batch.workspace === workspace)
    ) {
      event.preventDefault();
      void undoDeletion();
      return;
    }
    if (inFileViewer && key === "c") {
      const entries = currentSelection();
      const last = entries.at(-1);
      if (last) {
        event.preventDefault();
        copyEntry(last);
        return;
      }
    }
    if (inFileViewer && key === "v" && fileClipboard) {
      event.preventDefault();
      const selected = files.find((file) => file.path === selectedPath);
      const destination = contextMenu
        ? contextMenu.target?.kind === "directory"
          ? contextMenu.target.path
          : contextMenu.target
            ? parentDirectory(contextMenu.target.path)
            : ""
        : selected?.kind === "directory"
          ? selected.path
          : selected
            ? parentDirectory(selected.path)
            : selectedDirectory;
      void pasteEntry(destination);
      return;
    }
    if (key === "," || event.code === "Comma") {
      event.preventDefault();
      if (themeMakerOpen) {
        setThemeMakerOpen(false);
        setSettingsOpen(true);
      } else {
        setSettingsOpen((current) => !current);
      }
      return;
    }
    const inCodeEditor = Boolean(target.closest(".monaco-editor"));
    if (key === "=" || key === "+" || event.code === "NumpadAdd") {
      event.preventDefault();
      if (inCodeEditor)
        updateSettings({
          fontSize: Math.min(
            SETTINGS_LIMITS.fontSize.max,
            settings.fontSize + 1,
          ),
        });
      else
        updateSettings({
          zoomLevel: Math.min(
            SETTINGS_LIMITS.zoomLevel.max,
            Math.round((settings.zoomLevel + 0.1) * 10) / 10,
          ),
        });
      return;
    }
    if (key === "-" || event.code === "NumpadSubtract") {
      event.preventDefault();
      if (inCodeEditor)
        updateSettings({
          fontSize: Math.max(
            SETTINGS_LIMITS.fontSize.min,
            settings.fontSize - 1,
          ),
        });
      else
        updateSettings({
          zoomLevel: Math.max(
            SETTINGS_LIMITS.zoomLevel.min,
            Math.round((settings.zoomLevel - 0.1) * 10) / 10,
          ),
        });
      return;
    }
    if (key === "0" || event.code === "Numpad0") {
      event.preventDefault();
      updateSettings(
        inCodeEditor
          ? { fontSize: DEFAULT_SETTINGS.fontSize }
          : { zoomLevel: 1 },
      );
      return;
    }
    if (key === "k") {
      event.preventDefault();
      folderChord.current = true;
      window.clearTimeout(folderChordTimer.current);
      folderChordTimer.current = window.setTimeout(() => {
        folderChord.current = false;
      }, 1500);
      return;
    }
    if (event.code === "Backslash") {
      event.preventDefault();
      createSplitGroup(activeGroupId, {
        direction: event.shiftKey ? "horizontal" : "vertical",
        after: true,
      });
      return;
    }
    if (folderChord.current) {
      folderChord.current = false;
      window.clearTimeout(folderChordTimer.current);
      if (key === "o") {
        event.preventDefault();
        void openWorkspace();
        return;
      }
    }
    if (key === "b") {
      event.preventDefault();
      if (screen === "agents") {
        updateSettings({ agentSidebarHidden: !settings.agentSidebarHidden });
      } else {
        setViewerOpen((value) => !value);
      }
    } else if (key === "w") {
      event.preventDefault();
      const group = groups.find((entry) => entry.id === activeGroupId);
      if (group?.activePath) void closeTab(activeGroupId, group.activePath);
    } else if (key === "s") {
      event.preventDefault();
      const group = groups.find((entry) => entry.id === activeGroupId);
      if (group?.activePath) void saveFile(group.activePath);
    }
  };
  const keyHandlerRef = useRef(handleKey);
  useLayoutEffect(() => {
    keyHandlerRef.current = handleKey;
  });
  useEffect(() => {
    const dispatchKey = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener("keydown", dispatchKey);
    return () => window.removeEventListener("keydown", dispatchKey);
  }, []);
}
