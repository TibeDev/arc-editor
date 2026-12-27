import { Puzzle, Settings as SettingsIcon, Terminal as TerminalIcon } from "lucide-react";
import { IconButton } from "../../ui";
import { brandAssets } from "../brand";

export function WelcomeScreen({
  light,
  onOpenTerminal,
  onOpenPlugins,
  onOpenSettings,
  onOpenWorkspace,
}: {
  light: boolean;
  onOpenTerminal: () => void;
  onOpenPlugins: () => void;
  onOpenSettings: () => void;
  onOpenWorkspace: () => void;
}) {
  return (
    <section className="welcome-screen min-w-0 flex-1 grid place-items-center bg-app-canvas">
      <div className="welcome-tools absolute bottom-[calc(var(--space-sm)+2px)] left-[calc(var(--space-sm)+2px)] flex gap-xs">
        <IconButton
          className="settings-launch fixed z-tools top-[calc(var(--titlebar-height)+var(--space-sm)-1px)] right-sm w-2xl h-2xl p-0 grid place-items-center leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
          label="New terminal (Ctrl+T)"
          onClick={onOpenTerminal}
        >
          <TerminalIcon size={15} />
        </IconButton>
        <IconButton
          className="settings-launch fixed z-tools top-[calc(var(--titlebar-height)+var(--space-sm)-1px)] right-sm w-2xl h-2xl p-0 grid place-items-center leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
          label="Open plugins"
          onClick={onOpenPlugins}
        >
          <Puzzle size={15} />
        </IconButton>
        <IconButton
          className="settings-launch fixed z-tools top-[calc(var(--titlebar-height)+var(--space-sm)-1px)] right-sm w-2xl h-2xl p-0 grid place-items-center leading-none bg-transparent text-app-muted border-0 *:block enabled:hover:bg-transparent! enabled:hover:text-app-text"
          label="Open settings (Ctrl+,)"
          onClick={onOpenSettings}
        >
          <SettingsIcon size={15} />
        </IconButton>
      </div>
      <div className="welcome-content w-[min(300px,calc(100%_-_var(--space-3xl)-var(--space-xs)))] flex items-center flex-col">
        <img
          className="welcome-logo block w-[min(180px,70vw)] h-auto mb-2xl"
          src={brandAssets(light).logo}
          alt="Arc"
          draggable={false}
        />
        <button
          type="button"
          className="welcome-open min-w-[152px] px-xl py-sm border border-app-border bg-app-raised text-app-text text-md hover:bg-app-hover"
          onClick={onOpenWorkspace}
        >
          Open Folder
        </button>
        <div className="welcome-shortcuts w-full grid gap-lg mt-2xl">
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">K</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">O</kbd>
            </span>
            <span>Open folder</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">T</kbd>
            </span>
            <span>New terminal</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">B</kbd>
            </span>
            <span>Show file viewer</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">W</kbd>
            </span>
            <span>Close editor</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">S</kbd>
            </span>
            <span>Save file</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Shift</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Alt</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">F</kbd>
            </span>
            <span>Format document</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">\</kbd>
            </span>
            <span>Split editor</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Shift</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">\</kbd>
            </span>
            <span>Horizontal split</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">,</kbd>
            </span>
            <span>Settings</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">N</kbd>
            </span>
            <span>New file</span>
          </div>
          <div className="flex items-center justify-between text-app-secondary text-sm">
            <span className="flex gap-xs">
              <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Ctrl</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">Shift</kbd> <kbd className="min-w-[23px] p-xs border border-app-border bg-app-raised text-app-secondary text-center font-code text-xs">N</kbd>
            </span>
            <span>New folder</span>
          </div>
        </div>
      </div>
    </section>
  );
}
