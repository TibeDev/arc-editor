import { useCallback, useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { CircleCheck, Laptop, Link2, QrCode, RefreshCw, Trash2, Wifi } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { peerApi, remoteApi, useRemoteStatus } from '../lib/remote';
import type { RemoteRoute } from '../lib/remote';
import type { PeerOverview } from "../lib/agents/types";
import { errorMessage } from "../lib/errors";
import { showArcDialog } from "../lib/dialog";
import { listen } from "../lib/transport";
import { Button, Dialog, IconButton, Input } from "../ui";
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
  }, [reloadPeers]);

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
  useEffect(() => {
    if (running) reloadPeers();
  }, [running, reloadPeers]);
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
      const choice = await showArcDialog({
        title: "Turn on Remote Development?",
        message:
          "Other Arc computers need this computer's Remote server on so they can reach it back.",
        buttons: [
          { label: "Cancel", value: "cancel" },
          { label: "Turn on and connect", value: "start", primary: true },
        ],
      });
      if (choice !== "start") return;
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

        <section className="remote-computers">
          <div className="remote-section-heading">
            <h2>Computers</h2>
            <IconButton label="Refresh nearby computers" title="Refresh" onClick={() => reloadPeers()}>
              <RefreshCw size={15} />
            </IconButton>
          </div>
          {!running ? (
            <div className="remote-computers-off">
              <p className="remote-hint">
                Sharing chats between Arc computers uses Remote Development. Turn
                the server on to connect this computer with other Arc computers.
              </p>
              <Button
                variant="primary"
                loading={busy}
                disabled={!status || busy}
                onClick={() => void start()}
              >
                Start server
              </Button>
            </div>
          ) : null}
          {peerError ? <div className="remote-error" role="alert">{peerError}</div> : null}
          <div className="remote-subsection">
            <h3><Laptop size={15} /> Connect with link</h3>
            <div className="remote-connect-row">
              <Input
                value={linkValue}
                placeholder="Paste a Remote access link"
                aria-label="Remote access link"
                onChange={(event) => setLinkValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void connectLink();
                }}
              />
              <Button
                variant="secondary"
                disabled={peerBusy || !linkValue.trim()}
                onClick={() => void connectLink()}
              >
                <Link2 size={15} /> Connect
              </Button>
            </div>
            <p className="remote-hint">
              Possessing a valid Remote link pairs both Arc computers right away.
              Home network links use plain HTTP; Tailscale is recommended.
            </p>
          </div>
          {running ? (
            <div className="remote-subsection">
              <h3><Wifi size={15} /> Nearby and tailnet computers</h3>
              {candidates.length === 0 ? (
                <p className="remote-hint">
                  No other Arc computers found yet. Keep Remote Development on and
                  home network or Tailscale enabled on both computers.
                </p>
              ) : (
                candidates.map((candidate) => (
                  <div className="remote-device" key={candidate.environmentId}>
                    <div>
                      <strong>{candidate.name}</strong>
                      <span>
                        {candidate.source === "tailscale" ? "Tailscale" : "Home network"} · {candidate.address}:{candidate.port}
                      </span>
                    </div>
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
                ))
              )}
            </div>
          ) : null}
          {directPeers.length > 0 ? (
            <div className="remote-subsection">
              <h3><CircleCheck size={15} /> Paired Arc computers</h3>
              {directPeers.map((peer) => (
                <div className="remote-device" key={peer.environmentId}>
                  <div>
                    <strong>{peer.name}</strong>
                    <span>{peer.connected ? "Connected" : "Offline — reconnecting"}</span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={peerBusy}
                    onClick={() => void confirmDisconnect(peer)}
                  >
                    Disconnect
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
          {indirectPeers.length > 0 ? (
            <div className="remote-subsection">
              <h3>Reachable through another computer</h3>
              {indirectPeers.map((peer) => (
                <div className="remote-device" key={peer.environmentId}>
                  <div>
                    <strong>{peer.name}</strong>
                    <span>{peer.hidden ? "Hidden on this computer" : "Shown in Agents"}</span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={peerBusy}
                    onClick={() => void runPeer(() => peerApi.hide(peer.environmentId, !peer.hidden))}
                  >
                    {peer.hidden ? "Unhide" : "Hide"}
                  </Button>
                </div>
              ))}
              <p className="remote-hint">
                Hiding is only local to this computer. Hidden computers remain
                reachable for routing to other Arc computers.
              </p>
            </div>
          ) : null}
          <p className="remote-hint">
            Only the computer that owns a chat sends its notifications and Web Push
            alerts. Chat data stays on the owning computer.
          </p>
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
    </div>
  );
}
