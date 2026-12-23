import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "./transport";
import type { PeerOverview } from "./agents/types";

type RemoteSession = {
  id: string;
  label: string;
  createdAt: number;
  lastSeenAt: number;
  scopes: string[];
};

export type RemoteRoute = {
  kind: "lan" | "tailscale";
  url: string;
  host: string;
  secure: boolean;
  label: string;
};

type TailscaleInfo = {
  installed: boolean;
  running: boolean;
  online: boolean;
  dnsName: string | null;
  hostName: string | null;
  ips: string[];
  serveActive: boolean;
};

export type RemoteStatus = {
  enabled: boolean;
  autoStart: boolean;
  running: boolean;
  port: number;
  environmentId: string;
  tailscaleEnabled: boolean;
  allowedHosts: string[];
  publicHost: string | null;
  addresses: string[];
  routes: RemoteRoute[];
  url: string | null;
  tailscaleUrl: string | null;
  tailscale: TailscaleInfo;
  firewall: string | null;
  firewallAllowed: boolean;
  lanEnabled: boolean;
  accessTokenExpiresAt: number | null;
  accessTokenTtlDays: number;
  sessions: RemoteSession[];
};

const REMOTE_CHANGED_EVENT = "arc:remote-changed";

export const remoteApi = {
  status: () => invoke<RemoteStatus>("remote_status"),
  start: () => invoke<RemoteStatus>("remote_start"),
  stop: () => invoke<RemoteStatus>("remote_stop"),
  configSet: (config: {
    enabled: boolean;
    port: number;
    allowedHosts: string[];
    publicHost: string | null;
  }) =>
    invoke<RemoteStatus>("remote_config_set", {
      enabled: config.enabled,
      port: config.port,
      allowedHosts: config.allowedHosts,
      publicHost: config.publicHost,
    }),
  resetLink: () => invoke<RemoteStatus>("remote_link_reset"),
  enableTailscaleHttps: () =>
    invoke<RemoteStatus>("remote_tailscale_enable_https"),
  disableTailscaleHttps: () =>
    invoke<RemoteStatus>("remote_tailscale_disable_https"),
  setTailscale: (enabled: boolean) =>
    invoke<RemoteStatus>("remote_tailscale_set", { enabled }),
  setLan: (enabled: boolean) =>
    invoke<RemoteStatus>("remote_lan_set", { enabled }),
  setAutoStart: (enabled: boolean) =>
    invoke<RemoteStatus>("remote_auto_start_set", { enabled }),
  allowFirewall: (port: number) =>
    invoke<string>("remote_firewall_allow", { port }),
  revoke: (id: string) => invoke<boolean>("remote_session_revoke", { id }),
  revokeAll: () => invoke<void>("remote_session_revoke_all"),
};

export const peerApi = {
  overview: () => invoke<PeerOverview>("peer_overview"),
  request: (environmentId: string) =>
    invoke<void>("peer_request", { environmentId }),
  approve: (environmentId: string) =>
    invoke<void>("peer_approve", { environmentId }),
  reject: (environmentId: string) =>
    invoke<void>("peer_reject", { environmentId }),
  join: (link: string) => invoke<void>("peer_join", { link }),
  disconnect: (environmentId: string) =>
    invoke<void>("peer_disconnect", { environmentId }),
  hide: (environmentId: string, hidden: boolean) =>
    invoke<void>("peer_hide", { environmentId, hidden }),
};

export function useRemoteStatus() {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    const load = () => {
      void remoteApi
        .status()
        .then((next) => {
          if (active.current) setStatus(next);
        })
        .catch((error_: unknown) => {
          if (active.current) setError(String(error_));
        });
    };
    load();
    window.addEventListener(REMOTE_CHANGED_EVENT, load);
    return () => {
      active.current = false;
      window.removeEventListener(REMOTE_CHANGED_EVENT, load);
    };
  }, []);

  const run = useCallback(async (op: () => Promise<RemoteStatus | void>) => {
    setBusy(true);
    setError("");
    try {
      const next = await op();
      if (next) setStatus(next);
      window.dispatchEvent(new Event(REMOTE_CHANGED_EVENT));
    } catch (error_) {
      setError(String(error_));
    } finally {
      setBusy(false);
    }
  }, []);

  return { status, busy, error, run };
}
