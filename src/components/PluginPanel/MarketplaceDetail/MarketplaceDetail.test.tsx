import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MarketplaceDetail from "./MarketplaceDetail";
import type { MarketplaceEntry, ThemeColors } from "../../../lib/marketplace";

const marketplaceMocks = vi.hoisted(() => ({
  fetchThemeColors: vi.fn(),
  fetchMarketplaceReadme: vi.fn(),
}));

vi.mock("../../../lib/marketplace", () => ({
  THEME_COLOR_KEYS: ["background", "accent", "keyword"],
  fetchThemeColors: marketplaceMocks.fetchThemeColors,
  fetchMarketplaceReadme: marketplaceMocks.fetchMarketplaceReadme,
  resolveMarketplaceUrl: (url: string) => url,
  safeGithubRepositoryUrl: () => "https://github.com/example/repo",
}));

const colors: ThemeColors = {
  background: "#000000",
  accent: "#112233",
  keyword: "#445566",
  string: "#778899",
  function: "#aabbcc",
  text: "#ffffff",
  editor: "#111111",
  sidebar: "#222222",
  border: "#333333",
  number: "#444444",
  type: "#555555",
  comment: "#666666",
};

const themeEntry: MarketplaceEntry = {
  id: "theme-one",
  name: "Theme One",
  type: "theme",
  description: "A theme",
  version: "1.0.0",
  tags: ["dark"],
  repository: "https://github.com/example/theme",
  source: { kind: "github", repository: "example/theme", ref: "main" },
  files: [],
};

const pluginEntry: MarketplaceEntry = {
  ...themeEntry,
  id: "plugin-one",
  name: "Plugin One",
  type: "plugin",
};

beforeEach(() => {
  vi.clearAllMocks();
  marketplaceMocks.fetchThemeColors.mockResolvedValue(colors);
  marketplaceMocks.fetchMarketplaceReadme.mockResolvedValue({
    text: "# Readme title",
    rawBase: "https://raw.example/",
    treeBase: "https://tree.example/",
  });
});

describe("MarketplaceDetail", () => {
  it("loads and renders a theme preview", async () => {
    let resolveColors!: (value: ThemeColors) => void;
    const colorsPromise = new Promise<ThemeColors>((resolve) => {
      resolveColors = resolve;
    });
    marketplaceMocks.fetchThemeColors.mockImplementationOnce(() => colorsPromise);
    render(
      <MarketplaceDetail
        entry={themeEntry}
        installState="install"
        installBusy={false}
        onInstall={vi.fn()}
        onBack={vi.fn()}
        onOpenUrl={vi.fn()}
      />,
    );
    expect(screen.getByRole("status", { name: "Loading theme preview" })).toBeTruthy();
    resolveColors(colors);
    expect(await screen.findByRole("region", { name: "Palette" })).toBeTruthy();
    expect(screen.getByText("Theme One")).toBeTruthy();
  });

  it("shows theme errors and retries", async () => {
    const user = userEvent.setup();
    marketplaceMocks.fetchThemeColors.mockRejectedValueOnce(new Error("offline"));
    render(
      <MarketplaceDetail
        entry={themeEntry}
        installState="install"
        installBusy={false}
        onInstall={vi.fn()}
        onBack={vi.fn()}
        onOpenUrl={vi.fn()}
      />,
    );
    expect(await screen.findByText("Couldn't load theme preview")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Palette" })).toBeTruthy();
    expect(marketplaceMocks.fetchThemeColors).toHaveBeenCalledTimes(2);
  });

  it("renders plugin readme, install state, and retries readme errors", async () => {
    const user = userEvent.setup();
    marketplaceMocks.fetchMarketplaceReadme.mockRejectedValueOnce(new Error("offline"));
    const onInstall = vi.fn();
    const { rerender } = render(
      <MarketplaceDetail
        entry={pluginEntry}
        installState="update"
        installBusy={false}
        onInstall={onInstall}
        onBack={vi.fn()}
        onOpenUrl={vi.fn()}
      />,
    );
    expect(await screen.findByText("Couldn't load README")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(marketplaceMocks.fetchMarketplaceReadme).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("region", { name: "Readme" })).toBeTruthy();
    expect(await screen.findByText("Readme title")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Update Plugin One" }));
    expect(onInstall).toHaveBeenCalled();
    rerender(
      <MarketplaceDetail
        entry={pluginEntry}
        installState="installed"
        installBusy={false}
        onInstall={onInstall}
        onBack={vi.fn()}
        onOpenUrl={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Plugin One is installed" })).toHaveProperty("disabled", true);
  });
});
