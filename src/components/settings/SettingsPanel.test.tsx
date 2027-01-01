import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders, usePreferences } from "../../app/state/AppProviders";
import SettingsPanel from "./SettingsPanel";

const agentsMocks = vi.hoisted(() => ({
  listProviders: vi.fn(),
  models: vi.fn(),
  modelCache: vi.fn(),
  pushStatus: vi.fn(),
  testNotification: vi.fn(),
  testPush: vi.fn(),
  toolsStatus: vi.fn(),
  setToolEnabled: vi.fn(),
}));
const sttMocks = vi.hoisted(() => ({
  models: vi.fn(),
  status: vi.fn(),
  install: vi.fn(),
  remove: vi.fn(),
}));
const remoteMocks = vi.hoisted(() => ({
  run: vi.fn(async () => undefined),
  status: {
    enabled: true,
    autoStart: false,
    running: true,
    port: 4780,
    environmentId: "env-test",
    tailscaleEnabled: false,
    allowedHosts: [],
    publicHost: null,
    addresses: [],
    routes: [],
    url: "http://localhost:4780/#access=token",
    tailscaleUrl: null,
    tailscale: { installed: false, running: false, online: false, dnsName: null, hostName: null, ips: [], serveActive: false },
    firewall: null,
    firewallAllowed: true,
    lanEnabled: false,
    accessTokenExpiresAt: Date.now() + 60_000,
    accessTokenTtlDays: 1,
    sessions: [],
  },
  busy: false,
  error: "",
  overview: vi.fn(),
}));

vi.mock("../../lib/agents/api", () => ({ agentsApi: agentsMocks }));
vi.mock("../../lib/agents/types", () => ({}));
vi.mock("../../lib/sttCommands", () => ({ sttApi: sttMocks }));
vi.mock("../../lib/transport", () => ({
  listen: vi.fn(async () => () => undefined),
}));
vi.mock("../../lib/remote", () => ({
  remoteApi: {
    start: vi.fn(async () => remoteMocks.status),
    stop: vi.fn(async () => remoteMocks.status),
    status: vi.fn(async () => remoteMocks.status),
    configSet: vi.fn(async () => remoteMocks.status),
    resetLink: vi.fn(async () => remoteMocks.status),
    enableTailscaleHttps: vi.fn(async () => remoteMocks.status),
    disableTailscaleHttps: vi.fn(async () => remoteMocks.status),
    revokeAll: vi.fn(async () => undefined),
    revoke: vi.fn(async () => true),
    allowFirewall: vi.fn(async () => ""),
  },
  peerApi: {
    overview: remoteMocks.overview,
    request: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    join: vi.fn(),
    disconnect: vi.fn(),
    hide: vi.fn(),
  },
  useRemoteStatus: () => ({
    status: remoteMocks.status,
    busy: remoteMocks.busy,
    error: remoteMocks.error,
    run: remoteMocks.run,
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  isTauri: () => false,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => undefined),
}));
vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: vi.fn(async () => "/tmp"),
  homeDir: vi.fn(async () => "/tmp"),
  join: vi.fn(async (...parts: string[]) => parts.join("/")),
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: vi.fn(() => ({
    setZoom: vi.fn(async () => undefined),
    onDragDropEvent: vi.fn(async () => () => undefined),
  })),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: vi.fn(() => ({
    setDecorations: vi.fn(async () => undefined),
    onCloseRequested: vi.fn(async () => () => undefined),
  })),
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  exists: vi.fn(async () => false),
  mkdir: vi.fn(async () => undefined),
  readDir: vi.fn(async () => []),
  readFile: vi.fn(async () => new Uint8Array()),
  readTextFile: vi.fn(async () => "{}"),
  remove: vi.fn(async () => undefined),
  stat: vi.fn(async () => ({ size: 0, isFile: true })),
  writeTextFile: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(async () => null),
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  revealItemInDir: vi.fn(async () => undefined),
}));
vi.mock("../../lib/appThemes", () => ({
  deleteAppTheme: vi.fn(),
  loadAppThemes: vi.fn(async () => []),
  normalizeAppThemeDefinition: vi.fn(),
  saveAppTheme: vi.fn(),
  setAppThemeRegistry: vi.fn(),
  validateAppThemeCss: vi.fn(() => ({ ok: true })),
}));

function StoresProbe() {
  const lineNumbers = usePreferences((state) => state.settings.lineNumbers);
  return <span data-testid="line-numbers">{String(lineNumbers)}</span>;
}

function renderSettings(onClose = vi.fn()) {
  render(
    <AppProviders>
      <SettingsPanel onClose={onClose} />
      <StoresProbe />
    </AppProviders>,
  );
  return { onClose };
}

const providers = [
  { id: "p1", label: "Provider One", driver: "opencode", kind: "agent" },
];

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  vi.clearAllMocks();
  agentsMocks.listProviders.mockResolvedValue(providers);
  agentsMocks.modelCache.mockResolvedValue({});
  agentsMocks.models.mockResolvedValue([]);
  agentsMocks.pushStatus.mockResolvedValue({ webSubscriptions: 0 });
  agentsMocks.testNotification.mockResolvedValue(undefined);
  agentsMocks.testPush.mockResolvedValue(undefined);
  agentsMocks.toolsStatus.mockResolvedValue([]);
  agentsMocks.setToolEnabled.mockResolvedValue([]);
  sttMocks.models.mockResolvedValue([
    { id: "zipformer-en-live", label: "Zipformer", size: 1024, installed: false, pros: "Fast", cons: "English" },
  ]);
  sttMocks.status.mockResolvedValue({ installing: null });
  sttMocks.install.mockResolvedValue(undefined);
  sttMocks.remove.mockResolvedValue(undefined);
  remoteMocks.overview.mockResolvedValue({ direct: [], indirect: [], candidates: [], pending: [] });
  remoteMocks.run.mockResolvedValue(undefined);
});

describe("SettingsPanel", () => {
  it("navigates categories, updates a toggle, and closes", async () => {
    const user = userEvent.setup();
    const { onClose } = renderSettings();
    expect(screen.getByRole("region", { name: "Appearance" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Editor" }));
    expect(screen.getByRole("region", { name: "Editor" })).toBeTruthy();
    expect(localStorage.getItem("arc.settings.category")).toBe("editor");
    await user.click(screen.getByRole("checkbox", { name: /Line numbers/ }));
    expect(screen.getByTestId("line-numbers").textContent).toBe("false");
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("finds a setting with search and jumps to its category", async () => {
    const user = userEvent.setup();
    renderSettings();
    const search = screen.getByRole("combobox", { name: "Search settings" });
    await user.type(search, "word wrap");
    const matches = await screen.findAllByText("Word wrap");
    await user.click(matches[0]);
    expect(localStorage.getItem("arc.settings.category")).toBe("editor");
    expect(screen.getByRole("region", { name: "Editor" })).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector('[data-setting-id="wordWrap"]')?.getAttribute("data-setting-highlighted")).toBe("true"),
    );
  });

  it("renders speech download state transitions and errors", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole("button", { name: "Speech" }));
    const download = await screen.findByRole("button", { name: "Download model" });
    sttMocks.install.mockRejectedValueOnce(new Error("network down"));
    await user.click(download);
    expect(await screen.findByText(/Couldn't download the model/)).toBeTruthy();
    sttMocks.models.mockResolvedValue([
      { id: "zipformer-en-live", label: "Zipformer", size: 1024, installed: true, pros: "Fast", cons: "English" },
    ]);
    sttMocks.install.mockImplementationOnce(async (_id: string, onEvent: (event: { kind: "progress"; downloaded: number; total: number }) => void) => {
      onEvent({ kind: "progress", downloaded: 50, total: 100 });
    });
    await user.click(screen.getByRole("button", { name: "Download model" }));
    expect(await screen.findByText("Installed. Works offline.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove model" })).toBeTruthy();
  });

  it("shows agent provider loading, model error, retry, and empty states", async () => {
    const user = userEvent.setup();
    let resolveProviders: ((value: typeof providers) => void) | null = null;
    agentsMocks.listProviders.mockImplementationOnce(
      () => new Promise((resolve) => { resolveProviders = resolve; }),
    );
    agentsMocks.models.mockRejectedValueOnce(new Error("models offline"));
    renderSettings();
    await user.click(screen.getByRole("button", { name: "Agents" }));
    expect(screen.getByText("Loading providers…")).toBeTruthy();
    await act(async () => resolveProviders?.(providers));
    expect(await screen.findByRole("tab", { name: /Provider One/ })).toBeTruthy();
    expect(await screen.findByText(/models offline/)).toBeTruthy();
    agentsMocks.models.mockResolvedValueOnce([]);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No models loaded")).toBeTruthy();
  });

  it("shows remote peer and push-test errors and retries", async () => {
    const user = userEvent.setup();
    remoteMocks.overview.mockRejectedValueOnce(new Error("peer offline"));
    agentsMocks.testPush.mockRejectedValueOnce(new Error("push failed"));
    renderSettings();
    await user.click(screen.getByRole("button", { name: "Remote" }));
    expect(await screen.findByText("peer offline")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Refresh nearby computers" }));
    await waitFor(() => expect(screen.queryByText("peer offline")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    await user.click((await screen.findAllByRole("button", { name: "Send test" }))[1]);
    expect(await screen.findByText("push failed")).toBeTruthy();
    agentsMocks.testPush.mockResolvedValueOnce(undefined);
    await user.click(screen.getAllByRole("button", { name: "Send test" })[1]);
    await waitFor(() => expect(screen.queryByText("push failed")).toBeNull());
  });
});
