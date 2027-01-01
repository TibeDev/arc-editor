import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentConversation from "./AgentConversation";
import { AgentsHostProvider, browserAgentsHost } from "../../host";
import { store } from "../../../../lib/agents/store";
import type {
  AgentProject,
  AgentProviderInstance,
  AgentThreadDetail,
} from "../../../../lib/agents/types";

const emptyAgentsSnapshot = { availability: {}, modelsByProvider: {} };
vi.mock("../../../../lib/agents/store", () => ({
  store: {
    subscribe: () => () => undefined,
    getSnapshot: () => emptyAgentsSnapshot,
    ensureModels: vi.fn(async () => undefined),
    takeComposerSeed: vi.fn(() => null),
    setThreadProvider: vi.fn(async () => undefined),
    setThreadModel: vi.fn(async () => undefined),
    setThreadPermissionMode: vi.fn(async () => undefined),
    send: vi.fn(async () => undefined),
    interrupt: vi.fn(async () => undefined),
    respondApproval: vi.fn(async () => undefined),
    respondQuestion: vi.fn(async () => undefined),
    rejectQuestion: vi.fn(async () => undefined),
    setThreadPolicy: vi.fn(async () => undefined),
    freshSession: vi.fn(async () => undefined),
  },
  providerNeedsInstall: () => false,
  sourceOfId: () => undefined,
}));
vi.mock("../../../../lib/transport", () => ({
  invoke: vi.fn(async () => ({ isRepo: false, branches: [] })),
}));

const project: AgentProject = {
  id: "project-1",
  path: "/tmp/project",
  name: "Project One",
  trusted: true,
  createdAt: "now",
  updatedAt: "now",
};
const provider: AgentProviderInstance = {
  id: "p1",
  driver: "opencode",
  label: "Provider One",
  kind: "protocol",
  createdAt: "now",
};

function detailFor(id: string, title: string, withItems: boolean): AgentThreadDetail {
  return {
    thread: {
      id,
      projectId: project.id,
      providerInstanceId: provider.id,
      title,
      permissionMode: "smart",
      handoffPending: false,
      uiStatus: "idle",
      sortOrder: 0,
      createdAt: "now",
      updatedAt: "now",
    },
    runs: [],
    items: withItems
      ? [
          {
            id: `${id}-item`,
            runId: "run-1",
            kind: "user",
            text: "Hello",
            createdAt: "now",
          },
        ]
      : [],
    approvals: [],
    questions: [],
    subagents: [],
  };
}

function conversationProps(detail: AgentThreadDetail) {
  return {
    detail,
    subagentDetail: null,
    onCloseSubagent: vi.fn(),
    project,
    projectName: project.name,
    projectPath: project.path,
    projects: [project],
    computers: [],
    onSwitchProject: vi.fn(),
    openInEditor: "arc" as const,
    onOpenInEditorChange: vi.fn(),
    onOpenInEditor: vi.fn(),
    editors: ["arc" as const, "vscode" as const],
    providers: [provider],
    status: { running: true, instanceId: provider.id, driver: "opencode", activeRuns: 0 },
    modelsByProvider: {},
    catalogs: {},
    editorWorkspace: project.path,
    dirtyPaths: [],
    confirmDirtyFiles: false,
    onSaveAllDirty: async () => true,
  };
}

function renderConversation(detail: AgentThreadDetail) {
  const props = conversationProps(detail);
  const view = render(
    <AgentsHostProvider value={browserAgentsHost}>
      <AgentConversation {...props} />
    </AgentsHostProvider>,
  );
  return { view, props };
}

describe("AgentConversation", () => {
  it("shows the start composer for a new chat and switches thread content", async () => {
    const { view } = renderConversation(detailFor("thread-1", "New chat", false));
    expect(screen.getByRole("textbox", { name: "Chat message" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Project One" })).toBeTruthy();
    view.rerender(
      <AgentsHostProvider value={browserAgentsHost}>
        <AgentConversation {...conversationProps(detailFor("thread-2", "Second chat", true))} />
      </AgentsHostProvider>,
    );
    expect(await screen.findByText("Second chat")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Chat message" })).toBeTruthy();
    const stage = view.container.querySelector<HTMLElement>(
      ".agents-conversation-stage",
    );
    const dock = view.container.querySelector<HTMLElement>(
      ".agents-conversation-dock",
    );
    expect(stage).not.toBeNull();
    expect(dock).not.toBeNull();
    expect(stage?.style.getPropertyValue("--agents-dock-height")).toMatch(/px$/);
  });

  it("enables the right and bottom panel buttons independently", async () => {
    const user = userEvent.setup();
    const onTogglePanel = vi.fn();
    render(
      <AgentsHostProvider value={browserAgentsHost}>
        <AgentConversation
          {...conversationProps(detailFor("thread-panels", "Panels", true))}
          openPanels={{ horizontal: true, vertical: true }}
          onTogglePanel={onTogglePanel}
        />
      </AgentsHostProvider>,
    );
    const right = screen.getByRole("button", { name: "Split panel right" });
    const below = screen.getByRole("button", { name: "Split panel below" });
    expect(right.getAttribute("aria-pressed")).toBe("true");
    expect(below.getAttribute("aria-pressed")).toBe("true");
    await user.click(right);
    expect(onTogglePanel).toHaveBeenCalledWith("horizontal");
    await user.click(below);
    expect(onTogglePanel).toHaveBeenCalledWith("vertical");
  });

  it("opens fresh-session controls and starts a manual fresh session", async () => {
    const user = userEvent.setup();
    const detail = detailFor("thread-fresh", "Fresh chat", true);
    detail.thread.freshCount = 2;
    renderConversation(detail);
    await user.click(screen.getByRole("button", { name: "Fresh (2)" }));
    expect(await screen.findByText("Fresh sessions in this chat: 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Continue in fresh session" }));
    expect(store.freshSession).toHaveBeenCalledWith("thread-fresh");
  });

  it("opens the token report from the composer context meter", async () => {
    const user = userEvent.setup();
    const detail = detailFor("thread-usage", "Usage chat", true);
    detail.thread.contextUsage = { used: 18400, size: 200000 };
    detail.usage = [];
    detail.usageEvents = [];
    renderConversation(detail);
    await user.click(screen.getByRole("button", { name: "Open token report" }));
    expect(screen.getByLabelText("Token report")).toBeTruthy();
  });

  it("renders user attachment images", () => {
    const detail = detailFor("thread-attachment", "Attached", false);
    detail.items = [
      {
        id: "item-attachment",
        runId: "run-1",
        kind: "user",
        text: "Look",
        attachments: [
          {
            name: "screenshot.png",
            mime: "image/png",
            dataUrl: "data:image/png;base64,AAAA",
          },
          { name: " ", mime: "image/png", dataUrl: "data:image/png;base64,BBBB" },
        ],
        createdAt: "now",
      },
    ];
    renderConversation(detail);
    expect(screen.getByAltText("screenshot.png")).toBeTruthy();
    expect(screen.getByAltText("Attached image")).toBeTruthy();
    expect(screen.queryByText(/data:image/)).toBeNull();
  });
});
