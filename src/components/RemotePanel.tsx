import { useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { QrCode, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { remoteApi, useRemoteStatus } from '../lib/remote';
import type { RemoteRoute } from '../lib/remote';
import { errorMessage } from "../lib/errors";
import { showArcDialog } from "../lib/dialog";
import { Button, IconButton } from "../ui";
import "./RemotePanel.css";

const QR_SIZE = 200;

export default function RemotePanel() {
  const {
    status,
    busy,
    error,
    run,
  } = useRemoteStatus();
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState("");
  const [qrKind, setQrKind] = useState<RemoteRoute["kind"] | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  const copy = async (url: string, label: string) => {
    setActionError("");
    try {
      await writeText(url);
      setCopied(label);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(""), 1600);
    } catch (error_) {
      setActionError(errorMessage(error_));
    }
  };

  const start = () =>
    run(async () => {
      setActionError("");
      const next = await remoteApi.start();
      if (!next.running || !next.firewall || next.firewallAllowed) return next;
      try {
        await remoteApi.allowFirewall(next.port);
        return await remoteApi.status();
      } catch (error_) {
        setActionError(errorMessage(error_));
        return next;
      }
    });

  const runAction = (op: Parameters<typeof run>[0]) => {
    setActionError("");
    return run(op);
  };

  const stop = () => runAction(() => remoteApi.stop());

  const toggleHttps = (enable: boolean) =>
    runAction(() =>
      enable
        ? remoteApi.enableTailscaleHttps()
        : remoteApi.disableTailscaleHttps(),
    );

  const running = status?.running ?? false;
  const url = status?.url ?? null;
  const sessions = status?.sessions ?? [];
  const routes = status?.routes ?? [];
  const tailscale = status?.tailscale;
  const token = url?.match(/#access=([^&]+)/)?.[1] ?? "";
  const routeLink = (route: RemoteRoute) =>
    token ? `${route.url}/#access=${token}` : route.url;
  const qrRoute = routes.find((route) => route.kind === qrKind);
  const qrValue = qrRoute ? routeLink(qrRoute) : url;

  const resetLink = async () => {
    const choice = await showArcDialog({
      title: "Reset access link?",
      message: "Every paired device will need the new link to reconnect.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Reset link", value: "reset", danger: true },
      ],
    });
    if (choice === "reset") void runAction(() => remoteApi.resetLink());
  };

  const revokeAll = async () => {
    const choice = await showArcDialog({
      title: "Revoke all trusted devices?",
      message: `This disconnects ${sessions.length} trusted device${sessions.length === 1 ? "" : "s"}. Each one must pair again with the access link.`,
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Revoke all", value: "revoke", danger: true },
      ],
    });
    if (choice === "revoke") {
      void runAction(async () => {
        await remoteApi.revokeAll();
        return remoteApi.status();
      });
    }
  };

  const revokeSession = async (session: (typeof sessions)[number]) => {
    const choice = await showArcDialog({
      title: `Revoke ${session.label}?`,
      message: "This device disconnects within 25 seconds and must pair again with the access link.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Revoke device", value: "revoke", danger: true },
      ],
    });
    if (choice === "revoke") {
      void runAction(async () => {
        await remoteApi.revoke(session.id);
        return remoteApi.status();
      });
    }
  };

  return (
    <div className="remote-panel">
      <div className="remote-content">
        <section className="remote-share">
          <div className="remote-share-top">
            {qrValue ? (
              <div className="remote-qr">
                <QRCodeSVG
                  value={qrValue}
                  size={QR_SIZE}
                  level="Q"
                  marginSize={4}
                  bgColor="#ffffff"
                  fgColor="#000000"
                  title="Arc pairing QR code"
                />
              </div>
            ) : (
              <div className="remote-qr remote-qr-placeholder" aria-hidden>
                <QRCodeSVG
                  value="arc-remote-placeholder"
                  size={QR_SIZE}
                  level="M"
                  marginSize={4}
                  bgColor="#ffffff"
                  fgColor="#000000"
                />
              </div>
            )}
            <div className="remote-share-info">
              <div className="remote-link-row">
                {routes.length > 0 ? (
                  routes.map((route) => (
                    <div className="remote-link-entry" key={route.kind}>
                      <Button
                        variant="ghost"
                        className="remote-link"
                        title={`Copy ${route.label} link`}
                        onClick={() => void copy(routeLink(route), route.label)}
                      >
                        {copied === route.label ? "Copied" : `${route.label}: ${routeLink(route)}`}
                      </Button>
                      <IconButton
                        label={`Show ${route.label} QR code`}
                        title={`Show ${route.label} QR code`}
                        className="remote-qr-toggle"
                        active={qrKind === route.kind}
                        onClick={() => setQrKind(route.kind)}
                      >
                        <QrCode size={15} />
                      </IconButton>
                    </div>
                  ))
                ) : url ? (
                  <Button variant="ghost" className="remote-link" title="Copy link" onClick={() => void copy(url, "Copied link")}>{copied === "Copied link" ? copied : url}</Button>
                ) : (
                  <div className="remote-link remote-link-empty">Start the server to create an access link.</div>
                )}
              </div>
            </div>
          </div>
          <div className="remote-actions">
            {running ? (
              <Button variant="secondary" loading={busy} disabled={busy} onClick={() => void stop()}>Stop server</Button>
            ) : (
              <Button variant="primary" loading={busy} disabled={!status || busy} onClick={() => void start()}>Start server</Button>
            )}
            {running && status?.tailscaleEnabled && tailscale?.running && !tailscale.serveActive && (
              <Button variant="secondary" disabled={busy} onClick={() => void toggleHttps(true)}>Enable Tailscale HTTPS</Button>
            )}
            {running && status?.tailscaleEnabled && tailscale?.serveActive && (
              <Button variant="secondary" disabled={busy} onClick={() => void toggleHttps(false)}>Disable Tailscale HTTPS</Button>
            )}
            {url && (
              <Button variant="secondary" onClick={() => void resetLink()}>Reset link</Button>
            )}
          </div>
          {url && status?.accessTokenExpiresAt ? (
            <p className="remote-hint">
              {/* eslint-disable-next-line react/purity -- Pairing link expiry is checked at render time. */}
              {status.accessTokenExpiresAt > Date.now()
                ? `New devices can pair with this link until ${new Date(status.accessTokenExpiresAt).toLocaleString()}.`
                : "This link has expired for new devices. Reset it to pair another device."}
            </p>
          ) : null}
          {actionError || error ? <div className="remote-error">{actionError || error}</div> : null}
        </section>

        <section className="remote-devices">
          <div className="remote-section-heading">
            <h2>Trusted devices</h2>
            {sessions.length > 0 && (
              <Button variant="ghost" size="sm" className="remote-text-button" onClick={() => void revokeAll()}>Revoke all</Button>
            )}
          </div>
          {sessions.length === 0 ? (
            <p className="remote-hint">
              {status && !status.lanEnabled && !status.tailscaleEnabled
                ? "No devices yet. Only this computer can reach the server. Turn on Tailscale or home network access in Settings."
                : "No devices yet. Open the link on another device."}
            </p>
          ) : (
            sessions.map((session) => (
              <div className="remote-device" key={session.id}>
                <div>
                  <strong>{session.label}</strong>
                  <span>Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
                </div>
                <IconButton label={`Revoke ${session.label}`} title="Revoke session" disabled={busy} onClick={() => void revokeSession(session)}>
                  <Trash2 size={15} />
                </IconButton>
              </div>
            ))
          )}
          {sessions.length > 0 && <p className="remote-hint">Revoking a device disconnects it within 25 seconds.</p>}
        </section>
      </div>
    </div>
  );
}
