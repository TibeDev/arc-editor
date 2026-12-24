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

export const peerOverview = {
  localEnvironmentId: "local-preview",
  localName: "Studio desktop",
  direct: [
    {
      environmentId: "env-peer",
      name: "Travel laptop",
      routes: ["http://100.64.0.21:4780"],
      port: 4780,
      connected: true,
      lastSeenAt: Date.parse(minutesAgo(1)),
    },
    {
      environmentId: "env-offline",
      name: "Old tower",
      routes: ["http://192.168.1.44:4780"],
      port: 4780,
      connected: false,
      lastSeenAt: Date.parse(minutesAgo(600)),
    },
  ],
  indirect: [
    {
      environmentId: "env-indirect",
      name: "Build server",
      hidden: false,
      hops: 2,
    },
    {
      environmentId: "env-hidden",
      name: "Hidden lab",
      hidden: true,
      hops: 2,
    },
  ],
  candidates: [
    {
      environmentId: "env-nearby",
      name: "Design desktop",
      address: "192.168.1.30",
      port: 4780,
      url: "http://192.168.1.30:4780",
      source: "lan",
      lastSeenAt: Date.parse(minutesAgo(0.1)),
    },
    {
      environmentId: "env-tailnet",
      name: "Office mini",
      address: "office-mini.tailnet.ts.net",
      port: 4780,
      url: "https://office-mini.tailnet.ts.net",
      source: "tailscale",
      lastSeenAt: Date.parse(minutesAgo(0.2)),
    },
  ],
  pending: [
    {
      environmentId: "env-new",
      name: "Studio laptop",
      address: "192.168.1.55",
      port: 4780,
      routes: ["http://192.168.1.55:4780"],
      createdAt: Date.parse(minutesAgo(0.5)),
    },
  ],
};
