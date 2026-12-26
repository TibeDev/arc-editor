import type { UpdateChannel } from "../../lib/settings";
import type { UpdateInfo } from "../../lib/updater";

export function UpdateBanner({
  availableUpdate,
  dismissedUpdateVersion,
  updateInstalling,
  updatePercent,
  updateChecking,
  onInstall,
  onDismiss,
}: {
  availableUpdate:
    | (UpdateInfo & { channel: UpdateChannel; manual: boolean })
    | null;
  dismissedUpdateVersion: string;
  updateInstalling: boolean;
  updatePercent: number | null;
  updateChecking: boolean;
  onInstall: () => void;
  onDismiss: (version: string) => void;
}) {
  if (
    !availableUpdate ||
    availableUpdate.version === dismissedUpdateVersion
  )
    return null;
  return (
    <aside className="update-banner fixed top-[calc(var(--titlebar-height)+var(--space-sm)+2px)] right-lg z-message w-[min(360px,calc(100vw_-_var(--space-2xl)))] flex flex-col gap-sm px-lg py-sm border border-app-border rounded-md bg-[color-mix(in_srgb,var(--app-surface)_92%,transparent)] shadow-md text-app-text text-sm" aria-label="Update available">
      <div className="update-banner-copy flex flex-col gap-xs" role="status" aria-live="polite">
        <strong className="text-md font-medium">Arc {availableUpdate.version} is available</strong>
        <span className="text-app-muted">You have {availableUpdate.currentVersion}.</span>
      </div>
      {updateInstalling ? (
        <div className="update-banner-progress flex flex-col gap-xs text-app-muted">
          <span>
            {updatePercent === null
              ? "Downloading update…"
              : `Downloading update… ${updatePercent}%`}
          </span>
          <div className="h-xs overflow-hidden rounded-pill bg-app-border">
            <i className="block h-full bg-app-accent"
              style={{
                transform: `scaleX(${(updatePercent === null ? 15 : updatePercent) / 100})`,
              }}
            />
          </div>
        </div>
      ) : (
        <div className="update-banner-actions flex gap-sm">
          <button type="button" className="h-[26px] px-sm border border-app-border rounded-sm bg-app-selected text-app-text hover:bg-app-hover disabled:opacity-50 disabled:cursor-default" disabled={updateChecking} onClick={onInstall}>
            Install
          </button>
          <button
            type="button"
            className="secondary h-[26px] px-sm border border-app-border rounded-sm bg-transparent text-app-muted hover:bg-app-hover disabled:opacity-50 disabled:cursor-default"
            onClick={() => onDismiss(availableUpdate.version)}
          >
            Later
          </button>
        </div>
      )}
    </aside>
  );
}
