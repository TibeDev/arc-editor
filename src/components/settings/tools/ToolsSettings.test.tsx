import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ToolsSettings from "./ToolsSettings";
import { DEFAULT_SETTINGS } from "../../../lib/settings";

const api = vi.hoisted(() => ({
  toolsStatus: vi.fn(),
  setToolEnabled: vi.fn(),
  installTool: vi.fn(),
  updateTool: vi.fn(),
  rollbackTool: vi.fn(),
  uninstallTool: vi.fn(),
}));
vi.mock("../../../lib/agents/api", () => ({ agentsApi: api }));

const statuses = [
  {
    id: "ripgrep",
    name: "ripgrep",
    version: "16.0.0",
    summary: "Search.",
    repo: "BurntSushi/ripgrep",
    homepage: "https://github.com/BurntSushi/ripgrep",
    license: "MIT",
    licenseUrl: "https://github.com/BurntSushi/ripgrep/LICENSE",
    status: "system" as const,
    source: "system" as const,
    supported: true,
    platform: "linux-x86_64",
    installedVersion: "16.0.0",
    managedVersion: null,
    managedCurrent: null,
    managedPrevious: null,
    binaryPath: "/usr/bin/rg",
    systemBinaryPath: "/usr/bin/rg",
    enabled: true,
    updateAvailable: false,
    error: null,
  },
  {
    id: "sift",
    name: "Sift",
    version: "0.4.0",
    summary: "Compact.",
    repo: "ctxrs/sift",
    homepage: "https://github.com/ctxrs/sift",
    license: "MIT",
    licenseUrl: "https://github.com/ctxrs/sift/LICENSE",
    status: "not-installed" as const,
    source: "none" as const,
    supported: true,
    platform: "linux-x86_64",
    installedVersion: null,
    managedVersion: null,
    managedCurrent: null,
    managedPrevious: null,
    binaryPath: null,
    systemBinaryPath: null,
    enabled: false,
    updateAvailable: false,
    error: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.toolsStatus.mockResolvedValue(statuses);
  api.setToolEnabled.mockResolvedValue(statuses);
  api.installTool.mockResolvedValue({ ...statuses[1], status: "arc-managed" });
});

describe("ToolsSettings", () => {
  it("shows managed actions on desktop and toggles through the host API", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <ToolsSettings
        settings={{ ...DEFAULT_SETTINGS, agentTools: ["ripgrep"] }}
        onChange={onChange}
        manage
      />,
    );
    await screen.findByText("ripgrep");
    expect(screen.getAllByRole("button", { name: "Install" }).length).toBe(2);
    await user.click(screen.getByLabelText("Enable Sift for agents"));
    await waitFor(() => expect(api.setToolEnabled).toHaveBeenCalledWith("sift", true));
    expect(onChange).toHaveBeenCalledWith({ agentTools: ["ripgrep", "sift"] });
    expect(screen.getByText("Output wrapper hook")).toBeTruthy();
  });

  it("hides install actions on remote and mobile hosts", async () => {
    render(
      <ToolsSettings
        settings={DEFAULT_SETTINGS}
        onChange={vi.fn()}
        manage={false}
      />,
    );
    await screen.findByText("ripgrep");
    expect(screen.queryAllByRole("button", { name: "Install" })).toHaveLength(0);
    expect(screen.getByText(/available on desktop Arc/)).toBeTruthy();
  });
});
