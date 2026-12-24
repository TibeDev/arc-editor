import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppProviders, useAppStores, useEditor, useShell } from "./AppProviders";
import { Button } from "../../ui";
import { createStore } from "./store";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => null),
  isTauri: () => false,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(async () => "0.1.6"),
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
vi.mock("../../lib/appThemes", () => ({
  deleteAppTheme: vi.fn(),
  loadAppThemes: vi.fn(async () => []),
  normalizeAppThemeDefinition: vi.fn(),
  saveAppTheme: vi.fn(),
  setAppThemeRegistry: vi.fn(),
  validateAppThemeCss: vi.fn(() => ({ ok: true })),
}));

function Harness() {
  const { editor, shell } = useAppStores();
  const message = useShell((state) => state.message);
  const activePath = useEditor((state) => state.groups[0].activePath);
  return (
    <div>
      <span data-testid="message">{message}</span>
      <Button
        onClick={() => {
          editor.showTab("internal:agents");
          shell.setMessage("opened");
        }}
      >
        Open agents
      </Button>
      <span data-testid="active">{activePath}</span>
    </div>
  );
}

describe("AppProviders", () => {
  it("creates fresh stores per mounted app", async () => {
    const user = userEvent.setup();
    const first = render(
      <AppProviders>
        <Harness />
      </AppProviders>,
    );
    await user.click(screen.getByRole("button", { name: "Open agents" }));
    await waitFor(() =>
      expect(screen.getByTestId("message").textContent).toBe("opened"),
    );
    first.unmount();
    render(
      <AppProviders>
        <Harness />
      </AppProviders>,
    );
    expect(screen.getByTestId("message").textContent).toBe("");
  });

  it("resolves a selector hook independently", () => {
    const store = createStore({ activePath: "" });
    expect(store.getState().activePath).toBe("");
  });
});
