import { useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { LoaderCircle, QrCode, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { remoteApi, type RemoteRoute, type RemoteStatus } from "../lib/remote";
import "../styles/controls.css";
import "./RemotePanel.css";

export default function RemotePanel() {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [qrKind, setQrKind] = useState<RemoteRoute["kind"] | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    void remoteApi.status().then(setStatus).catch((cause: unknown) => setError(String(cause)));
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const copy = async (url: string, label: string) => {
    try {
      await writeText(url);
      setCopied(label);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(""), 1600);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const allowFirewall = async (next: RemoteStatus) => {
    if (!next.running || !next.firewall || next.firewallAllowed) return next;
    try {
      await remoteApi.allowFirewall(next.port);
      return await remoteApi.status();
    } catch (cause) {
      setError(String(cause));
      return next;
    }
  };

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      setStatus(await allowFirewall(await remoteApi.start()));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setError("");
    try {
      setStatus(await remoteApi.stop());
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const changePort = async (port: number) => {
    if (!status || !Number.isFinite(port) || port === status.port) return;
    setBusy(true);
    setError("");
    try {
      const next = await remoteApi.configSet({
        enabled: status.enabled,
        port,
        allowedHosts: status.allowedHosts,
        publicHost: status.publicHost,
      });
      setStatus(await allowFirewall(next));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    try {
      setStatus(await remoteApi.status());
    } catch (cause) {
      setError(String(cause));
    }
  };

  const toggleHttps = async (enable: boolean) => {
    setBusy(true);
    setError("");
    try {
      setStatus(
        await (enable
          ? remoteApi.enableTailscaleHttps()
          : remoteApi.disableTailscaleHttps()),
      );
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const running = status?.running ?? false;
  const url = status?.url ?? null;
  const sessions = status?.sessions ?? [];
  const routes = status?.routes ?? [];
  const tailscale = status?.tailscale;
  const token = url?.match(/#access=([^&]+)/)?.[1] ?? "";
  const routeLink = (route: RemoteRoute) =>
    token ? `${route.url}/#access=${token}` : route.url;
  const tailscaleHttp = routes.some(
    (route) => route.kind === "tailscale" && !route.secure,
  );
  const qrRoute = routes.find((route) => route.kind === qrKind);
  const qrValue = qrRoute ? routeLink(qrRoute) : url;

  return (
    <div className="remote-panel">
      <div className="remote-content">
        <section className="remote-share">
          {qrValue ? (
            <div className="remote-qr">
              <QRCodeSVG value={qrValue} size={112} bgColor="#ffffff" fgColor="#000000" />
            </div>
          ) : (
            <div className="remote-qr remote-qr-placeholder" aria-hidden>
              <QRCodeSVG value="arc-remote-placeholder" size={112} bgColor="#ffffff" fgColor="#000000" />
            </div>
          )}
          <div className="remote-share-info">
            <div className="remote-link-row">
              {routes.length > 0 ? (
                routes.map((route) => (
                  <div className="remote-link-entry" key={route.kind}>
                    <button
                      className="remote-link"
                      title={`Copy ${route.label} link`}
                      onClick={() => void copy(routeLink(route), route.label)}
                    >
                      {copied === route.label ? "Copied" : `${route.label}: ${routeLink(route)}`}
                    </button>
                    <button
                      className={`icon-button remote-qr-toggle ${qrKind === route.kind ? "active" : ""}`}
                      title={`Show ${route.label} QR code`}
                      aria-label={`Show ${route.label} QR code`}
                      onClick={() => setQrKind(qrKind === route.kind ? null : route.kind)}
                    >
                      <QrCode size={15} />
                    </button>
                  </div>
                ))
              ) : url ? (
                <button className="remote-link" title="Copy link" onClick={() => void copy(url, "Copied link")}>{copied === "Copied link" ? copied : url}</button>
              ) : (
                <div className="remote-link remote-link-empty">Start the server to create an access link.</div>
              )}
            </div>
            {url && <p className="remote-hint">Only share this link with trusted devices. It grants full access to Arc.</p>}
            {tailscaleHttp && <p className="remote-hint">Tailscale is using HTTP. Enable HTTPS below for full browser features.</p>}
            {tailscale && (
              <p className="remote-hint">
                {tailscale.running
                  ? `Tailscale running${tailscale.serveActive ? " with HTTPS" : ""}${tailscale.dnsName ? ` · ${tailscale.dnsName}` : ""}`
                  : tailscale.installed
                    ? "Tailscale installed but not running"
                    : "Tailscale not detected"}
              </p>
            )}
            <div className="remote-actions">
              <label className="remote-port">
                <span>Port</span>
                <input type="number" min={1024} max={65535} defaultValue={status?.port ?? 4780} key={status?.port} disabled={busy} onBlur={(event) => void changePort(Number(event.target.value))} />
              </label>
              {running ? (
                <button className="action-button action-button--secondary" disabled={busy} onClick={() => void stop()}>{busy ? <LoaderCircle size={14} className="remote-spin" /> : null}Stop server</button>
              ) : (
                <button className="action-button" disabled={!status || busy} onClick={() => void start()}>{busy ? <LoaderCircle size={14} className="remote-spin" /> : null}Start server</button>
              )}
              {running && tailscale?.running && !tailscale.serveActive && (
                <button className="action-button action-button--secondary" disabled={busy} onClick={() => void toggleHttps(true)}>Enable Tailscale HTTPS</button>
              )}
              {running && tailscale?.serveActive && (
                <button className="action-button action-button--secondary" disabled={busy} onClick={() => void toggleHttps(false)}>Disable Tailscale HTTPS</button>
              )}
              {url && (
                <button className="action-button action-button--secondary" onClick={() => { if (window.confirm("Reset the access link? Every device will need the new link.")) void remoteApi.resetLink().then(setStatus).catch((cause: unknown) => setError(String(cause))); }}>Reset link</button>
              )}
            </div>
            {error && <div className="remote-error">{error}</div>}
          </div>
        </section>

        <section className="remote-devices">
          <div className="remote-section-heading">
            <h2>Trusted devices</h2>
            {sessions.length > 0 && (
              <button className="remote-text-button" onClick={() => { void remoteApi.revokeAll().then(refresh).catch((cause: unknown) => setError(String(cause))); }}>Revoke all</button>
            )}
          </div>
          {sessions.length === 0 ? (
            <p className="remote-hint">No devices yet. Open the link on another device.</p>
          ) : (
            sessions.map((session) => (
              <div className="remote-device" key={session.id}>
                <div>
                  <strong>{session.label}</strong>
                  <span>Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
                </div>
                <button className="icon-button" title="Revoke session" aria-label="Revoke session" onClick={() => { void remoteApi.revoke(session.id).then(refresh).catch((cause: unknown) => setError(String(cause))); }}>
                  <Trash2 size={15} />
                </button>
              </div>
            ))
          )}
          {sessions.length > 0 && <p className="remote-hint">Revoking a device disconnects it within 25 seconds.</p>}
        </section>
      </div>
    </div>
  );
}
