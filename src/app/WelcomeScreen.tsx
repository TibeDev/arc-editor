import { Puzzle, Settings as SettingsIcon, Terminal as TerminalIcon } from "lucide-react";
import { IconButton } from "../ui";
import { brandAssets } from "./brand";

export function WelcomeScreen({
  message,
  notificationsEnabled,
  light,
  onOpenTerminal,
  onOpenPlugins,
  onOpenSettings,
  onOpenWorkspace,
}: {
  message: string;
  notificationsEnabled: boolean;
  light: boolean;
  onOpenTerminal: () => void;
  onOpenPlugins: () => void;
  onOpenSettings: () => void;
  onOpenWorkspace: () => void;
}) {
  return (
    <section className="welcome-screen">
      <div className="welcome-tools">
        <IconButton
          className="settings-launch"
          label="New terminal (Ctrl+T)"
          title="New terminal (Ctrl+T)"
          onClick={onOpenTerminal}
        >
          <TerminalIcon size={15} />
        </IconButton>
        <IconButton
          className="settings-launch"
          label="Open plugins"
          title="Open plugins"
          onClick={onOpenPlugins}
        >
          <Puzzle size={15} />
        </IconButton>
        <IconButton
          className="settings-launch"
          label="Open settings (Ctrl+,)"
          title="Settings (Ctrl+,)"
          onClick={onOpenSettings}
        >
          <SettingsIcon size={15} />
        </IconButton>
      </div>
      <div className="welcome-content">
        <img
          className="welcome-logo"
          src={brandAssets(light).logo}
          alt="Arc"
          draggable={false}
        />
        <button
          type="button"
          className="welcome-open"
          onClick={onOpenWorkspace}
        >
          Open Folder
        </button>
        <div className="welcome-shortcuts">
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>K</kbd> <kbd>Ctrl</kbd> <kbd>O</kbd>
            </span>
            <span>Open folder</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>T</kbd>
            </span>
            <span>New terminal</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>B</kbd>
            </span>
            <span>Show file viewer</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>W</kbd>
            </span>
            <span>Close editor</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>S</kbd>
            </span>
            <span>Save file</span>
          </div>
          <div>
            <span>
              <kbd>Shift</kbd> <kbd>Alt</kbd> <kbd>F</kbd>
            </span>
            <span>Format document</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>\</kbd>
            </span>
            <span>Split editor</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>\</kbd>
            </span>
            <span>Horizontal split</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>,</kbd>
            </span>
            <span>Settings</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>N</kbd>
            </span>
            <span>New file</span>
          </div>
          <div>
            <span>
              <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>N</kbd>
            </span>
            <span>New folder</span>
          </div>
        </div>
        {message && notificationsEnabled && (
          <div
            className={`welcome-message ${message.startsWith("Could not") ? "error" : ""}`}
          >
            {message}
          </div>
        )}
      </div>
    </section>
  );
}
