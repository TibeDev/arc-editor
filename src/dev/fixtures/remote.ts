import type { RemoteStatus } from "../../lib/remote";
import { minutesAgo } from "./time";

export const remoteStatus: RemoteStatus = {
  enabled: true,
  autoStart: false,
  running: true,
  port: 4318,
  environmentId: "preview-environment",
  tailscaleEnabled: true,
  allowedHosts: [],
  publicHost: null,
  addresses: ["127.0.0.1", "100.64.0.12"],
  routes: [
    {
      kind: "tailscale",
      url: "https://arc-preview.example.ts.net",
      host: "arc-preview.example.ts.net",
      secure: true,
      label: "Tailscale",
    },
  ],
  url: "http://127.0.0.1:4318",
  tailscaleUrl: "https://arc-preview.example.ts.net",
  tailscale: {
    installed: true,
    running: true,
    online: true,
    dnsName: "arc-preview.example.ts.net",
    hostName: "arc-preview",
    ips: ["100.64.0.12"],
    serveActive: true,
  },
  firewall: null,
  firewallAllowed: true,
  lanEnabled: false,
  accessTokenExpiresAt: Date.parse(minutesAgo(-60 * 24 * 6)),
  accessTokenTtlDays: 7,
  sessions: [
    {
      id: "session-phone",
      label: "Pixel 9",
      createdAt: Date.parse(minutesAgo(60 * 24)),
      lastSeenAt: Date.parse(minutesAgo(15)),
      scopes: ["agents:read", "agents:operate", "agents:admin"],
    },
  ],
};
