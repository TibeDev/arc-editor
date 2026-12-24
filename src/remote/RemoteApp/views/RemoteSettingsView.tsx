import { Button, Select } from "../../../ui";
import type { Bootstrap } from "../../session";
import type { RemoteRoute } from "../../../lib/remote";
import type { PushAvailability } from "../../notifications";
import type { RemoteSpeechCapability, RemoteSpeechMode } from "../../speech";
import type { RemoteTab } from "../hooks/useRemoteLayout";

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
    <section className="remote-settings remote-settings-page">
            <div className="remote-settings-section">
              <h2>Connection</h2>
              <dl className="remote-settings-list">
                <div className="remote-settings-row">
                  <dt>Route</dt>
                  <dd>
                    {currentRoute?.label ?? "Unknown"} · {location.origin}
                  </dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Workspace</dt>
                  <dd>{session.workspace ?? "No folder open"}</dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Provider</dt>
                  <dd>
                    {providerLabel}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="remote-settings-section">
              <h2>Notifications</h2>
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
                <p className="remote-error" role="alert">
                  {pushError}
                </p>
              )}
            </div>
            <div className="remote-settings-section">
              <h2>Dictation</h2>
              {speech?.enabled ? (
                <>
                  <dl className="remote-settings-list">
                    <div className="remote-settings-row">
                      <dt>Model</dt>
                      <dd>{speech.modelName}</dd>
                    </div>
                    <div className="remote-settings-row">
                      <dt>Text appears</dt>
                      <dd>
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
            <div className="remote-settings-section">
              <h2>Session</h2>
              <dl className="remote-settings-list">
                <div className="remote-settings-row">
                  <dt>Arc version</dt>
                  <dd>{session.version}</dd>
                </div>
                <div className="remote-settings-row">
                  <dt>Environment</dt>
                  <dd>{session.environmentId}</dd>
                </div>
              </dl>
            </div>
            {disconnectError && (
              <div className="remote-error" role="alert">
                {disconnectError}
              </div>
            )}
            <Button
              variant="danger"
              className="remote-settings-danger"
              disabled={disconnecting}
              onClick={() => void confirmDisconnect()}
            >
              {disconnecting ? "Disconnecting…" : "Disconnect this browser"}
            </Button>
          </section>
  );
}
