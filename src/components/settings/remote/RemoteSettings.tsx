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
  SETTINGS_ROW_CLASSES,
  SETTINGS_ROW_CONTROL_CLASSES,
  SETTINGS_ROW_CONTROL_WIDE_CLASSES,
  SETTINGS_ROW_DESCRIPTION_CLASSES,
  SETTINGS_ROW_LABEL_CLASSES,
  SETTINGS_ROW_TITLE_CLASSES,
  SETTINGS_ROW_WIDE_CLASSES,
  SettingRow,
  SettingsSection,
  SettingToggleRow,
} from "../common/shared";

let remoteStopped = false;

const REMOTE_ROW_BORDER_CLASSES = "[.remote-card-note+&]:border-t [.remote-card-note+&]:border-[color-mix(in_srgb,var(--app-border)_32%,transparent)]";
const REMOTE_ROW_CLASSES = [SETTINGS_ROW_CLASSES, REMOTE_ROW_BORDER_CLASSES].join(" ");
const REMOTE_ROW_WIDE_CLASSES = [SETTINGS_ROW_WIDE_CLASSES, REMOTE_ROW_BORDER_CLASSES].join(" ");
const REMOTE_NOTE_BASE_CLASSES = "remote-card-note m-0 px-xl pb-lg text-md leading-normal first:pt-xl";
const REMOTE_NOTE_CLASSES = [REMOTE_NOTE_BASE_CLASSES, "text-app-muted"].join(" ");
const REMOTE_NOTE_WARNING_CLASSES = ["remote-card-note settings-note-warning", "m-0 px-xl pb-lg text-md leading-normal first:pt-xl", "text-app-warning"].join(" ");
const REMOTE_NOTE_ERROR_CLASSES = ["remote-card-note settings-note-error", "m-0 px-xl pb-lg text-md leading-normal first:pt-xl", "text-app-error"].join(" ");
const REMOTE_QR_CLASSES = "remote-qr overflow-hidden border border-[color-mix(in_srgb,var(--app-border)_38%,transparent)] rounded-md bg-app-raised leading-[calc(0*var(--leading-normal))] [&_svg]:block max-560:justify-self-center";
const REMOTE_QR_PLACEHOLDER_CLASSES = [REMOTE_QR_CLASSES, "remote-qr-placeholder [&_svg]:blur-[calc(var(--space-xs))] [&_svg]:opacity-40"].join(" ");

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
      <div className="remote-share-body min-w-0 flex flex-col">
        <div className="remote-share-main min-w-0 grid grid-cols-[minmax(calc(0*var(--space-xs)),1fr)_auto] items-start gap-xl p-xl max-560:grid-cols-1">
          <div className="remote-share-info min-w-0 flex flex-col gap-sm">
            <div className="remote-link-row min-w-0 flex flex-col gap-sm">
              {routes.length > 0 ? (
                routes.map((route) => {
                  const copiedRoute = copied === route.label;
                  const link = routeLink(route);
                  return (
                    <div className="remote-route-card min-w-0 overflow-hidden border border-[color-mix(in_srgb,var(--app-border)_38%,transparent)] rounded-md bg-app-canvas" key={route.kind}>
                      <div className="remote-route-head flex items-center justify-between gap-sm px-lg py-sm border-b border-[color-mix(in_srgb,var(--app-border)_32%,transparent)] bg-app-raised">
                        <span className="remote-route-label min-w-0 overflow-hidden text-app-text text-md font-medium text-ellipsis whitespace-nowrap">{route.label}</span>
                        <span className="remote-route-kind text-app-muted font-code text-xs">{route.secure ? "HTTPS" : "HTTP"}</span>
                      </div>
                      <div className="remote-route-row min-w-0 flex items-center gap-sm pl-lg pr-xs">
                        <code className="remote-route-link min-w-0 flex-1 overflow-hidden text-app-text font-code text-md leading-[calc(var(--control-height-lg))] text-ellipsis whitespace-nowrap" title={link}>{copiedRoute ? "Copied" : link}</code>
                        <div className="remote-route-actions flex-none flex items-center gap-0.5 [&_.is-active]:text-app-accent!">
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
                <div className="remote-route-card min-w-0 overflow-hidden border border-[color-mix(in_srgb,var(--app-border)_38%,transparent)] rounded-md bg-app-canvas">
                  <div className="remote-route-head flex items-center justify-between gap-sm px-lg py-sm border-b border-[color-mix(in_srgb,var(--app-border)_32%,transparent)] bg-app-raised">
                    <span className="remote-route-label min-w-0 overflow-hidden text-app-text text-md font-medium text-ellipsis whitespace-nowrap">Access link</span>
                  </div>
                  <div className="remote-route-row min-w-0 flex items-center gap-sm pl-lg pr-xs">
                    <code className="remote-route-link min-w-0 flex-1 overflow-hidden text-app-text font-code text-md leading-[calc(var(--control-height-lg))] text-ellipsis whitespace-nowrap" title={url}>{copied === "Copied link" ? "Copied" : url}</code>
                    <div className="remote-route-actions flex-none flex items-center gap-0.5 [&_.is-active]:text-app-accent!">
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
                <div className="remote-route-empty p-lg border border-[color-mix(in_srgb,var(--app-border)_38%,transparent)] rounded-md bg-app-canvas text-app-muted text-md leading-normal">Start the server to create an access link.</div>
              )}
            </div>
            {url && status?.accessTokenExpiresAt ? (
              <p className="remote-hint m-0 text-app-muted text-sm leading-normal">
                {/* eslint-disable-next-line react/purity -- Pairing link expiry is checked at render time. */}
                {status.accessTokenExpiresAt > Date.now()
                  ? `New devices can pair with this link until ${new Date(status.accessTokenExpiresAt).toLocaleString()}.`
                  : "This link has expired for new devices. Reset it to pair another device."}
              </p>
            ) : null}
            {actionError || error ? <div className="remote-error px-lg py-sm rounded-sm bg-[color-mix(in_srgb,var(--app-error)_16%,var(--app-raised))] text-[color-mix(in_srgb,var(--app-error)_55%,var(--app-text))] text-md leading-normal wrap-anywhere" role="alert">{actionError || error}</div> : null}
          </div>
          {qrValue ? (
            <div className={REMOTE_QR_CLASSES}>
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
            <div className={REMOTE_QR_PLACEHOLDER_CLASSES} aria-hidden>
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
        <div className="remote-share-footer flex justify-end px-xl py-lg border-t border-[color-mix(in_srgb,var(--app-border)_32%,transparent)] max-560:justify-start">
          <div className="remote-actions flex flex-wrap items-center gap-sm">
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
        <p className={REMOTE_NOTE_WARNING_CLASSES}>Home network access uses unencrypted HTTP. Anyone on the network who sees the link can control agents on this computer. Use Tailscale when you can.</p>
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
      {peerError ? <p className={REMOTE_NOTE_ERROR_CLASSES} role="alert">{peerError}</p> : null}
      {directPeers.map((peer) => (
        <div className={REMOTE_ROW_CLASSES} key={peer.environmentId}>
          <div className={SETTINGS_ROW_LABEL_CLASSES}>
            <span className={SETTINGS_ROW_TITLE_CLASSES}>{peer.name || "Arc computer"}</span>
            <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>{peer.connected ? "Connected" : "Offline — reconnecting"}</span>
          </div>
          <div className={SETTINGS_ROW_CONTROL_CLASSES}>
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void confirmDisconnect(peer)}>Disconnect</Button>
          </div>
        </div>
      ))}
      {indirectPeers.map((peer) => (
        <div className={REMOTE_ROW_CLASSES} key={peer.environmentId}>
          <div className={SETTINGS_ROW_LABEL_CLASSES}>
            <span className={SETTINGS_ROW_TITLE_CLASSES}>{peer.name || "Arc computer"}</span>
            <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>{peer.hidden ? "Hidden on this computer" : "Shown in Agents"}</span>
          </div>
          <div className={SETTINGS_ROW_CONTROL_CLASSES}>
            <Button variant="secondary" size="sm" disabled={peerBusy} onClick={() => void runPeer(() => peerApi.hide(peer.environmentId, !peer.hidden))}>
              {peer.hidden ? "Unhide" : "Hide"}
            </Button>
          </div>
        </div>
      ))}
      {candidates.map((candidate) => (
        <div className={REMOTE_ROW_CLASSES} key={candidate.environmentId}>
          <div className={SETTINGS_ROW_LABEL_CLASSES}>
            <span className={SETTINGS_ROW_TITLE_CLASSES}>{candidate.name || "Arc computer"}</span>
            <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>
              {candidate.source === "tailscale" ? "Tailscale" : "Home network"} · {candidate.address}:{candidate.port}
            </span>
          </div>
          <div className={SETTINGS_ROW_CONTROL_CLASSES}>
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
        <p className={REMOTE_NOTE_CLASSES}>{running ? "No other Arc computers found yet." : "Remote is stopped."}</p>
      ) : null}
      <div className={[REMOTE_ROW_WIDE_CLASSES, "settings-row--wide"].join(" ")}>
        <div className={SETTINGS_ROW_LABEL_CLASSES}>
          <span className={SETTINGS_ROW_TITLE_CLASSES}>Connect another computer</span>
          <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>Paste a Remote access link from the other computer.</span>
        </div>
        <div className={SETTINGS_ROW_CONTROL_WIDE_CLASSES}>
          <div className="remote-connect-fields min-w-0 flex flex-wrap items-center gap-sm [&_.ui-input]:flex-[1_1_calc(6*var(--space-3xl)_+_var(--control-height-sm))] [&_.ui-input]:min-w-0">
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
      action={sessions.length > 0 ? <Button variant="ghost" size="sm" className="remote-text-button text-app-secondary enabled:hover:text-app-text" onClick={() => void revokeAll()}>Revoke all</Button> : undefined}
    >
      {sessions.length === 0 ? (
        <p className={REMOTE_NOTE_CLASSES}>
          {status && !status.lanEnabled && !status.tailscaleEnabled
            ? "No devices yet. Only this computer can reach the server. Turn on Tailscale or home network access above."
            : "No devices yet. Open the access link on another device."}
        </p>
      ) : (
        sessions.map((session) => (
          <div className={REMOTE_ROW_CLASSES} key={session.id}>
            <div className={SETTINGS_ROW_LABEL_CLASSES}>
              <span className={SETTINGS_ROW_TITLE_CLASSES}>{session.label}</span>
              <span className={SETTINGS_ROW_DESCRIPTION_CLASSES}>Last seen {new Date(session.lastSeenAt).toLocaleString()}</span>
            </div>
            <div className={SETTINGS_ROW_CONTROL_CLASSES}>
              <IconButton label={`Revoke ${session.label}`} disabled={busy} onClick={() => void revokeSession(session)}>
                <Trash2 size={15} />
              </IconButton>
            </div>
          </div>
        ))
      )}
      {sessions.length > 0 && <p className={REMOTE_NOTE_CLASSES}>Revoking a device disconnects it within 25 seconds.</p>}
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
        <p className="remote-hint m-0 text-app-muted text-sm leading-normal">
          Over a home network this connection uses plain HTTP. Use Tailscale for
          encrypted traffic.
        </p>
      </Dialog>
    ) : null}
  </>;
}

