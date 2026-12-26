import { Button, Select } from "../../../ui";
import type { Bootstrap } from "../../session";
import type { RemoteRoute } from "../../../lib/remote";
import type { PushAvailability } from "../../notifications";
import type { RemoteSpeechCapability, RemoteSpeechMode } from "../../speech";
import type { RemoteTab } from "../hooks/useRemoteLayout";

const SETTINGS_PAGE_CLASSES =
  "flex flex-1 flex-col min-h-0 w-full overflow-y-auto gap-2xl bg-app-canvas p-lg min-[1000px]:w-[min(760px,100%)] min-[1000px]:px-[32px] min-[1000px]:py-[28px]";
const SETTINGS_SECTION_CLASSES = "flex flex-col gap-[10px]";
const SETTINGS_H2_CLASSES = "m-0 text-xs font-medium text-app-muted";
const SETTINGS_LIST_CLASSES = "grid gap-[10px] m-0 p-0";
const SETTINGS_ROW_CLASSES = "flex flex-col gap-[calc(var(--space-xs)_*_0.5)]";
const SETTINGS_DT_CLASSES = "text-xs font-medium text-app-muted";
const SETTINGS_DD_CLASSES = "m-0 wrap-anywhere text-lg text-app-text";
const ERROR_CLASSES =
  "remote-error px-[calc(var(--space-sm)_+_var(--space-xs))] py-[10px] text-sm whitespace-pre-wrap text-app-error";

export default function RemoteSettingsView({
  session,
  currentRoute,
  providerLabel,
  pushState,
  pushError,
  pushBusy,
  changePush,
  speech,
  activeSpeechMode,
  changeSpeechMode,
  disconnecting,
  disconnectError,
  confirmDisconnect,
}: {
  session: Bootstrap;
  currentRoute: RemoteRoute | null;
  providerLabel: string;
  pushState: PushAvailability | "loading";
  pushError: string;
  pushBusy: boolean;
  changePush: (enable: boolean) => Promise<void>;
  speech: RemoteSpeechCapability | undefined;
  activeSpeechMode: RemoteSpeechMode;
  changeSpeechMode: (mode: RemoteSpeechMode) => void;
  disconnecting: boolean;
  disconnectError: string;
  confirmDisconnect: () => Promise<void>;
  tab: RemoteTab;
}) {
  return (
    <section className={["remote-settings", "remote-settings-page", SETTINGS_PAGE_CLASSES].join(" ")}>
            <div className={["remote-settings-section", SETTINGS_SECTION_CLASSES].join(" ")}>
              <h2 className={SETTINGS_H2_CLASSES}>Connection</h2>
              <dl className={["remote-settings-list", SETTINGS_LIST_CLASSES].join(" ")}>
                <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                  <dt className={SETTINGS_DT_CLASSES}>Route</dt>
                  <dd className={SETTINGS_DD_CLASSES}>
                    {currentRoute?.label ?? "Unknown"} · {location.origin}
                  </dd>
                </div>
                <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                  <dt className={SETTINGS_DT_CLASSES}>Workspace</dt>
                  <dd className={SETTINGS_DD_CLASSES}>{session.workspace ?? "No folder open"}</dd>
                </div>
                <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                  <dt className={SETTINGS_DT_CLASSES}>Provider</dt>
                  <dd className={SETTINGS_DD_CLASSES}>
                    {providerLabel}
                  </dd>
                </div>
              </dl>
            </div>
            <div className={["remote-settings-section", SETTINGS_SECTION_CLASSES].join(" ")}>
              <h2 className={SETTINGS_H2_CLASSES}>Notifications</h2>
              {pushState === "unsupported" ? (
                <p>
                  Open Arc through HTTPS (Tailscale) to enable phone
                  notifications. Plain HTTP has no secure context for browser
                  push.
                </p>
              ) : pushState === "denied" ? (
                <p>
                  Notifications are blocked for this site. Allow them in the
                  browser settings, then reload this page.
                </p>
              ) : (
                <div className="remote-settings-notifications">
                  <p>
                    Get a notification when a chat finishes while this tab is
                    hidden.
                  </p>
                  <Button
                    size="sm"
                    disabled={pushBusy || pushState === "loading"}
                    onClick={() => void changePush(pushState !== "subscribed")}
                  >
                    {pushState === "subscribed"
                      ? "Disable notifications"
                      : "Enable notifications"}
                  </Button>
                </div>
              )}
              {pushError && (
                <p className={ERROR_CLASSES} role="alert">
                  {pushError}
                </p>
              )}
            </div>
            <div className={["remote-settings-section", SETTINGS_SECTION_CLASSES].join(" ")}>
              <h2 className={SETTINGS_H2_CLASSES}>Dictation</h2>
              {speech?.enabled ? (
                <>
                  <dl className={["remote-settings-list", SETTINGS_LIST_CLASSES].join(" ")}>
                    <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                      <dt className={SETTINGS_DT_CLASSES}>Model</dt>
                      <dd className={SETTINGS_DD_CLASSES}>{speech.modelName}</dd>
                    </div>
                    <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                      <dt className={SETTINGS_DT_CLASSES}>Text appears</dt>
                      <dd className={SETTINGS_DD_CLASSES}>
                        <Select
                          size="sm"
                          ariaLabel="When dictated text appears"
                          value={activeSpeechMode}
                          disabled={!speech.live}
                          options={[
                            { value: "after-stop", label: "After you stop" },
                            ...(speech.live ? [{ value: "live", label: "While you speak" }] : []),
                          ]}
                          onChange={(next) => changeSpeechMode(next === "live" ? "live" : "after-stop")}
                        />
                      </dd>
                    </div>
                  </dl>
                  <p>
                    Audio goes to Arc on your desktop and is transcribed there. On a plain
                    LAN link it is not encrypted, so use Tailscale.
                  </p>
                </>
              ) : (
                <p>
                  Turn on speech to text and install a model in Arc on your desktop, then
                  reload this page.
                </p>
              )}
            </div>
            <div className={["remote-settings-section", SETTINGS_SECTION_CLASSES].join(" ")}>
              <h2 className={SETTINGS_H2_CLASSES}>Session</h2>
              <dl className={["remote-settings-list", SETTINGS_LIST_CLASSES].join(" ")}>
                <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                  <dt className={SETTINGS_DT_CLASSES}>Arc version</dt>
                  <dd className={SETTINGS_DD_CLASSES}>{session.version}</dd>
                </div>
                <div className={["remote-settings-row", SETTINGS_ROW_CLASSES].join(" ")}>
                  <dt className={SETTINGS_DT_CLASSES}>Environment</dt>
                  <dd className={SETTINGS_DD_CLASSES}>{session.environmentId}</dd>
                </div>
              </dl>
            </div>
            {disconnectError && (
              <div className={ERROR_CLASSES} role="alert">
                {disconnectError}
              </div>
            )}
            <Button
              variant="danger-outline"
              size="touch"
              className={["remote-settings-danger", "mt-xs"].join(" ")}
              disabled={disconnecting}
              onClick={() => void confirmDisconnect()}
            >
              {disconnecting ? "Disconnecting…" : "Disconnect this browser"}
            </Button>
          </section>
  );
}
