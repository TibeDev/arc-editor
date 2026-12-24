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
    <aside className="update-banner" aria-label="Update available">
      <div className="update-banner-copy" role="status" aria-live="polite">
        <strong>Arc {availableUpdate.version} is available</strong>
        <span>You have {availableUpdate.currentVersion}.</span>
      </div>
      {updateInstalling ? (
        <div className="update-banner-progress">
          <span>
            {updatePercent === null
              ? "Downloading update…"
              : `Downloading update… ${updatePercent}%`}
          </span>
          <div>
            <i
              style={{
                transform: `scaleX(${(updatePercent === null ? 15 : updatePercent) / 100})`,
              }}
            />
          </div>
        </div>
      ) : (
        <div className="update-banner-actions">
          <button type="button" disabled={updateChecking} onClick={onInstall}>
            Install
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => onDismiss(availableUpdate.version)}
          >
            Later
          </button>
        </div>
      )}
    </aside>
  );
}
