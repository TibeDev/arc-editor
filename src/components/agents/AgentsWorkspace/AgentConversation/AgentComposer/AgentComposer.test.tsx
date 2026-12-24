import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgentComposer from "./AgentComposer";
import { AgentsHostProvider, browserAgentsHost } from "../../../host";
import type { AgentsHost, AgentsHostFiles } from "../../../host";
import type { AgentProviderInstance } from "../../../../../lib/agents/types";

const agentsState = vi.hoisted(() => ({
  availability: {},
  modelsByProvider: {
    p1: [
      {
        providerID: "anthropic",
        modelID: "sonnet",
        name: "Sonnet",
        providerName: "Anthropic",
      },
    ],
  },
}));

vi.mock("../../../../../lib/agents/store", () => ({
  store: {
    subscribe: () => () => undefined,
    getSnapshot: () => agentsState,
    loadProviderModels: vi.fn(async () => undefined),
  },
  providerNeedsInstall: () => false,
  sourceOfId: () => undefined,
}));
vi.mock("../../../../../lib/transport", () => ({
  invoke: vi.fn(async () => ({ isRepo: false, branches: [] })),
}));

const provider: AgentProviderInstance = {
  id: "p1",
  driver: "opencode",
  label: "Provider One",
  kind: "protocol",
  createdAt: "now",
};

function renderComposer(onModelChange = vi.fn()) {
  const files: AgentsHostFiles = {
    saveImage: vi.fn(async () => "/tmp/image.png"),
    pickFiles: vi.fn(async () => ["/tmp/note.txt"]),
    reveal: vi.fn(),
    onDropPaths: vi.fn(() => () => undefined),
  };
  const host: AgentsHost = { ...browserAgentsHost, files };
  render(
    <AgentsHostProvider value={host}>
      <AgentComposer
        onSend={vi.fn()}
        onStop={vi.fn()}
        busy={false}
        commands={[]}
        skills={[]}
        providers={[provider]}
        providerId="p1"
        onProviderChange={vi.fn()}
        projectPath="/tmp/project"
        modelKey=""
        onModelChange={onModelChange}
        permissionMode="smart"
        onPermissionModeChange={vi.fn()}
        providerRunning
      />
    </AgentsHostProvider>,
  );
  return { files, onModelChange };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AgentComposer", () => {
  it("attaches picked files and removes them", async () => {
    const user = userEvent.setup();
    const { files } = renderComposer();
    await user.click(screen.getByRole("button", { name: "Attach files" }));
    await waitFor(() => expect(files.pickFiles).toHaveBeenCalled());
    expect(await screen.findAllByText("note.txt")).toBeTruthy();
    const remove = screen.getAllByRole("button", { name: "Remove note.txt" });
    await user.click(remove[0]);
    await waitFor(() => expect(screen.queryAllByText("note.txt")).toHaveLength(0));
  });

  it("opens the model picker and reports a model selection", async () => {
    const user = userEvent.setup();
    const { onModelChange } = renderComposer();
    await user.click(screen.getByRole("button", { name: /Select model/ }));
    const model = await screen.findByText("Sonnet");
    await user.click(model.closest("button")!);
    expect(onModelChange).toHaveBeenCalledWith({
      providerId: "p1",
      modelKey: "anthropic/sonnet",
    });
  });
});
