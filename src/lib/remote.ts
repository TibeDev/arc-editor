import { invoke } from "./transport";

export type RemoteSession = {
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

export type TailscaleInfo = {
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

export const REMOTE_CHANGED_EVENT = "arc:remote-changed";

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
