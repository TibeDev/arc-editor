import { useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { LoaderCircle, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { remoteApi, type RemoteStatus } from "../lib/remote";
import "../styles/controls.css";
import "./RemotePanel.css";

export default function RemotePanel() {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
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

  const running = status?.running ?? false;
  const url = status?.url ?? null;
  const sessions = status?.sessions ?? [];

  return (
    <div className="remote-panel">
      <div className="remote-content">
        <section className="remote-share">
          {url ? (
            <div className="remote-qr">
              <QRCodeSVG value={url} size={112} bgColor="#ffffff" fgColor="#000000" />
            </div>
          ) : (
            <div className="remote-qr remote-qr-placeholder" aria-hidden>
              <QRCodeSVG value="arc-remote-placeholder" size={112} bgColor="#ffffff" fgColor="#000000" />
            </div>
          )}
          <div className="remote-share-info">
            <div className="remote-link-row">
              {url ? (
                <button className="remote-link" title="Copy link" onClick={() => void copy(url, "Copied link")}>{copied === "Copied link" ? copied : url}</button>
              ) : (
                <div className="remote-link remote-link-empty">Start the server to create an access link.</div>
              )}
            </div>
            {status?.tailscaleUrl && (
              <div className="remote-link-row">
                <button className="remote-link" title="Copy Tailscale link" onClick={() => void copy(status.tailscaleUrl!, "Copied Tailscale link")}>{copied === "Copied Tailscale link" ? copied : status.tailscaleUrl}</button>
              </div>
            )}
            {url && <p className="remote-hint">Only share this link with trusted devices. It grants full access to Arc.</p>}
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
