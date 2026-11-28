import { invoke } from "./transport";

export type RemoteSession = {
  id: string;
  label: string;
  createdAt: number;
  lastSeenAt: number;
  scopes: string[];
};

export type RemoteStatus = {
  enabled: boolean;
  running: boolean;
  port: number;
  allowedHosts: string[];
  publicHost: string | null;
  addresses: string[];
  url: string | null;
  tailscaleUrl: string | null;
  firewall: string | null;
  firewallAllowed: boolean;
  sessions: RemoteSession[];
};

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
  allowFirewall: (port: number) =>
    invoke<string>("remote_firewall_allow", { port }),
  revoke: (id: string) => invoke<boolean>("remote_session_revoke", { id }),
  revokeAll: () => invoke<void>("remote_session_revoke_all"),
};
