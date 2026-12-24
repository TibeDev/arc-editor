import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, QrCode, RefreshCw, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { peerApi, remoteApi, useRemoteStatus } from "../../../lib/remote";
import type { RemoteRoute } from "../../../lib/remote";
import type { PeerOverview } from "../../../lib/agents/types";
import { errorMessage } from "../../../lib/errors";
import { showArcDialog } from "../../../lib/dialog";
import { MOTION_HOLD_MS } from "../../../lib/motion";
import { listen } from "../../../lib/transport";
import { Button, Dialog, IconButton, Input } from "../../../ui";
import {
  QR_SIZE,
  SettingRow,
  SettingsSection,
  SettingToggleRow,
} from "../common/shared";
import "./RemoteSettings.css";

let remoteStopped = false;

export default function RemoteSettings({ active }: { active: boolean }) {
  const { status, busy, error, run } = useRemoteStatus();
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState("");
  const [qrKind, setQrKind] = useState<RemoteRoute["kind"] | null>(null);
  const copyTimer = useRef<number | null>(null);
  const [overview, setOverview] = useState<PeerOverview | null>(null);
  const [peerBusy, setPeerBusy] = useState(false);
  const [peerError, setPeerError] = useState("");
  const [linkValue, setLinkValue] = useState("");
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [responded, setResponded] = useState<string | null>(null);

  const reloadPeers = useCallback(() => {
    void peerApi
      .overview()
      .then((next) => {
        setPeerError("");
        setOverview(next);
        setRequested((current) => {
          const connected = new Set(next.direct.map((peer) => peer.environmentId));
          const nextRequested = new Set([...current].filter((id) => !connected.has(id)));
          return nextRequested.size === current.size ? current : nextRequested;
        });
      })
      .catch((error_: unknown) => setPeerError(errorMessage(error_)));
  }, []);

  useEffect(() => {
    if (!active) return;
    reloadPeers();
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    for (const event of ["peer_discovery_changed", "pair_requested", "peer_changed"]) {
      void listen(event, () => {
        if (!cancelled) reloadPeers();
      }).then((unlisten) => {
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      });
    }
    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [active, reloadPeers]);

  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  const copy = async (url: string, label: string) => {
    setActionError("");
    try {
      await writeText(url);
      setCopied(label);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(""), MOTION_HOLD_MS);
    } catch (error_) {
      setActionError(errorMessage(error_));
    }
  };

  const start = useCallback(() => {
    remoteStopped = false;
    return run(async () => {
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
  }, [run]);

  const runAction = (op: Parameters<typeof run>[0]) => {
    setActionError("");
    return run(op);
  };

  const stop = () => {
    remoteStopped = true;
    return runAction(() => remoteApi.stop());
  };

  const toggleHttps = (enable: boolean) =>
    runAction(() =>
      enable
        ? remoteApi.enableTailscaleHttps()
        : remoteApi.disableTailscaleHttps(),
    );

  const running = status?.running ?? false;
  useEffect(() => {
    if (active && running) reloadPeers();
  }, [active, running, reloadPeers]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!active || !status || status.running || autoStarted.current || remoteStopped) return;
    autoStarted.current = true;
    void start();
  }, [active, status, start]);

  const url = status?.url ?? null;
  const sessions = status?.sessions ?? [];
  const routes = status?.routes ?? [];
  const tailscale = status?.tailscale;
  const token = url?.match(/#access=([^&]+)/)?.[1] ?? "";
  const routeLink = (route: RemoteRoute) =>
    token ? `${route.url}/#access=${token}` : route.url;
  const activeQrKind = qrKind ?? routes[0]?.kind ?? null;
  const qrRoute = routes.find((route) => route.kind === activeQrKind);
  const qrValue = qrRoute ? routeLink(qrRoute) : url;

  const resetLink = async () => {
    const choice = await showArcDialog({
      title: "Reset access link?",
      message: "Every paired phone or browser will need the new link to reconnect. Arc computers stay paired; manage them under Computers.",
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

  const runPeer = async (op: () => Promise<unknown>) => {
    setPeerBusy(true);
    setPeerError("");
    try {
      await op();
      reloadPeers();
    } catch (error_) {
      setPeerError(errorMessage(error_));
    } finally {
      setPeerBusy(false);
    }
  };

  const connectLink = async () => {
    const link = linkValue.trim();
    if (!link) {
      setPeerError("Paste a Remote link to connect another Arc computer.");
      return;
    }
    if (!status?.running) {
      await start();
      const next = await remoteApi.status();
      if (!next.running) return;
    }
    await runPeer(async () => {
      await peerApi.join(link);
      setLinkValue("");
    });
  };

  const confirmDisconnect = async (peer: { environmentId: string; name: string }) => {
    const choice = await showArcDialog({
      title: `Disconnect ${peer.name}?`,
      message:
        "This removes the Arc computer link on both sides when reachable. Browser sessions and access links are managed separately.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Disconnect", value: "disconnect", primary: true, danger: true },
      ],
    });
    if (choice === "disconnect") {
      await runPeer(() => peerApi.disconnect(peer.environmentId));
    }
  };

  const pendingRequest = overview?.pending[0];
  const directPeers = overview?.direct ?? [];
  const indirectPeers = overview?.indirect ?? [];
  const candidates = overview?.candidates ?? [];

  return <>
    <SettingsSection title="Share this computer">
      <div className="remote-share-body">
        <div className="remote-share-main">
          <div className="remote-share-info">
            <div className="remote-link-row">
              {routes.length > 0 ? (
                routes.map((route) => {
                  const copiedRoute = copied === route.label;
                  const link = routeLink(route);
                  return (
                    <div className="remote-route-card" key={route.kind}>
                      <div className="remote-route-head">
                        <span className="remote-route-label">{route.label}</span>
                        <span className="remote-route-kind">{route.secure ? "HTTPS" : "HTTP"}</span>
                      </div>
                      <div className="remote-route-row">
                        <code className="remote-route-link" title={link}>{copiedRoute ? "Copied" : link}</code>
                        <div className="remote-route-actions">
                          <IconButton
                            label={copiedRoute ? `${route.label} link copied` : `Copy ${route.label} link`}
                            className="remote-copy-toggle"
                            active={copiedRoute}
                            onClick={() => void copy(link, route.label)}
                          >
                            {copiedRoute ? <Check size={15} /> : <Copy size={15} />}
                          </IconButton>
                          <IconButton
                            label={`Show ${route.label} QR code`}
                            className="remote-qr-toggle"
                            active={activeQrKind === route.kind}
                            onClick={() => setQrKind(route.kind)}
                          >
                            <QrCode size={15} />
                          </IconButton>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : url ? (
                <div className="remote-route-card">
                  <div className="remote-route-head">
                    <span className="remote-route-label">Access link</span>
                  </div>
                  <div className="remote-route-row">
                    <code className="remote-route-link" title={url}>{copied === "Copied link" ? "Copied" : url}</code>
                    <div className="remote-route-actions">
                      <IconButton
                        label={copied === "Copied link" ? "Link copied" : "Copy link"}
                        className="remote-copy-toggle"
                        active={copied === "Copied link"}
                        onClick={() => void copy(url, "Copied link")}
                      >
                        {copied === "Copied link" ? <Check size={15} /> : <Copy size={15} />}
                      </IconButton>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="remote-route-empty">Start the server to create an access link.</div>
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
            {actionError || error ? <div className="remote-error" role="alert">{actionError || error}</div> : null}
          </div>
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
        </div>
        <div className="remote-share-footer">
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
        </div>
      </div>
    </SettingsSection>

    <SettingsSection title="Server">
      <SettingRow id="remotePort">
        <Input type="number" aria-label="Port" min={1024} max={65535} defaultValue={status?.port ?? 4780} key={status?.port} disabled={!status || busy} onBlur={(event) => {
          const port = Number(event.target.value);
          if (!status || !Number.isFinite(port) || port === status.port) return;
          void runAction(() => remoteApi.configSet({
            enabled: status.enabled,
            port,
            allowedHosts: status.allowedHosts,
            publicHost: status.publicHost,
          }));
        }} />
      </SettingRow>
      <SettingToggleRow
        id="remoteAutoStart"
        checked={status?.autoStart ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setAutoStart(enabled))}
      />
      <SettingToggleRow
        id="remoteLan"
        checked={status?.lanEnabled ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setLan(enabled))}
      />
      {status?.lanEnabled && (
        <p className="remote-card-note settings-note-warning">Home network access uses unencrypted HTTP. Anyone on the network who sees the link can control agents on this computer. Use Tailscale when you can.</p>
      )}
    </SettingsSection>

    <SettingsSection title="Tailscale">
      <SettingToggleRow
        id="remoteTailscale"
        checked={status?.tailscaleEnabled ?? false}
        disabled={!status || busy}
        onChange={(enabled) => void runAction(() => remoteApi.setTailscale(enabled))}
      />
    </SettingsSection>

    <SettingsSection
      title="Computers"
      description="Link another Arc computer to share chats and tools."
      action={<IconButton label="Refresh nearby computers" onClick={() => reloadPeers()}><RefreshCw size={15} /></IconButton>}
    >
      {peerError ? <p className="remote-card-note settings-note-error" role="alert">{peerError}</p> : null}
      {directPeers.map((peer) => (
        <div className="settings-row" key={peer.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{peer.name || "Arc computer"}</span>
            <span className="settings-row-description">{peer.connected ? "Connected" : "Offline — reconnecting"}</span>
          </div>
          <div className="settings-row-control">
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void confirmDisconnect(peer)}>Disconnect</Button>
          </div>
        </div>
      ))}
      {indirectPeers.map((peer) => (
        <div className="settings-row" key={peer.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{peer.name || "Arc computer"}</span>
            <span className="settings-row-description">{peer.hidden ? "Hidden on this computer" : "Shown in Agents"}</span>
          </div>
          <div className="settings-row-control">
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void runPeer(() => peerApi.hide(peer.environmentId, !peer.hidden))}>
              {peer.hidden ? "Unhide" : "Hide"}
            </Button>
          </div>
        </div>
      ))}
      {candidates.map((candidate) => (
        <div className="settings-row" key={candidate.environmentId}>
          <div className="settings-row-label">
            <span className="settings-row-title">{candidate.name || "Arc computer"}</span>
            <span className="settings-row-description">
              {candidate.source === "tailscale" ? "Tailscale" : "Home network"} · {candidate.address}:{candidate.port}
            </span>
          </div>
          <div className="settings-row-control">
            <Button
              variant="secondary"
              size="sm"
              disabled={peerBusy || requested.has(candidate.environmentId)}
              onClick={() => {
                setRequested((current) => new Set(current).add(candidate.environmentId));
                window.setTimeout(() => {
                  setRequested((current) => {
                    if (!current.has(candidate.environmentId)) return current;
                    const next = new Set(current);
                    next.delete(candidate.environmentId);
                    return next;
                  });
                }, 12000);
                void runPeer(() => peerApi.request(candidate.environmentId));
              }}
            >
              {requested.has(candidate.environmentId) ? "Request sent" : "Connect"}
            </Button>
          </div>
        </div>
      ))}
      {directPeers.length + indirectPeers.length + candidates.length === 0 ? (
        <p className="remote-card-note">{running ? "No other Arc computers found yet." : "Remote is stopped."}</p>
      ) : null}
      <div className="settings-row settings-row--wide">
        <div className="settings-row-label">
          <span className="settings-row-title">Connect another computer</span>
          <span className="settings-row-description">Paste a Remote access link from the other computer.</span>
        </div>
        <div className="settings-row-control">
          <div className="remote-connect-fields">
            <Input
              value={linkValue}
              placeholder="Paste a Remote access link"
              aria-label="Remote access link"
              onChange={(event) => setLinkValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void connectLink();
              }}
            />
            <Button variant="secondary" disabled={peerBusy || !linkValue.trim()} onClick={() => void connectLink()}>
              <Link2 size={15} /> Connect
            </Button>
          </div>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection
      title="Trusted devices"
      action={sessions.length > 0 ? <Button variant="ghost" size="sm" className="remote-text-button" onClick={() => void revokeAll()}>Revoke all</Button> : undefined}
    >
      {sessions.length === 0 ? (
        <p className="remote-card-note">
          {status && !status.lanEnabled && !status.tailscaleEnabled
            ? "No devices yet. Only this computer can reach the server. Turn on Tailscale or home network access above."
            : "No devices yet. Open the access link on another device."}
        </p>
      ) : (
        sessions.map((session) => (
          <div className="settings-row" key={session.id}>
            <div className="settings-row-label">
              <span className="settings-row-title">{session.label}</span>
              <span className="settings-row-description">Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
            </div>
            <div className="settings-row-control">
              <IconButton label={`Revoke ${session.label}`} disabled={busy} onClick={() => void revokeSession(session)}>
                <Trash2 size={15} />
              </IconButton>
            </div>
          </div>
        ))
      )}
      {sessions.length > 0 && <p className="remote-card-note">Revoking a device disconnects it within 25 seconds.</p>}
    </SettingsSection>

    {pendingRequest ? (
      <Dialog
        open
        size="sm"
        title={`Allow ${pendingRequest.name} to connect?`}
        description={`${pendingRequest.address}${pendingRequest.port ? `:${pendingRequest.port}` : ""} requested at ${new Date(pendingRequest.createdAt).toLocaleTimeString()}. Allowing creates a two-way Arc computer connection with chat access.`}
        onClose={() => undefined}
        closeOnBackdrop={false}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={peerBusy}
              onClick={() => {
                setResponded(pendingRequest.environmentId);
                void runPeer(() => peerApi.reject(pendingRequest.environmentId)).finally(() =>
                  setResponded(null),
                );
              }}
            >
              Reject
            </Button>
            <Button
              variant="primary"
              loading={peerBusy || responded === pendingRequest.environmentId}
              disabled={peerBusy}
              onClick={() => {
                setResponded(pendingRequest.environmentId);
                void runPeer(() => peerApi.approve(pendingRequest.environmentId)).finally(() =>
                  setResponded(null),
                );
              }}
            >
              Allow
            </Button>
          </>
        }
      >
        <p className="remote-hint">
          Over a home network this connection uses plain HTTP. Use Tailscale for
          encrypted traffic.
        </p>
      </Dialog>
    ) : null}
  </>;
}

