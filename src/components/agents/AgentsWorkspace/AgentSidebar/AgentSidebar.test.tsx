import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentSidebar from "./AgentSidebar";
import type {
  AgentProject,
  AgentProviderInstance,
  AgentThreadSummary,
} from "../../../../lib/agents/types";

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
  label: "Provider",
  kind: "protocol",
  createdAt: "now",
};
const thread: AgentThreadSummary = {
  id: "thread-1",
  projectId: project.id,
  providerInstanceId: provider.id,
  title: "First chat",
  uiStatus: "idle",
  updatedAt: "now",
  hasMessages: true,
  subagents: [],
};

function renderSidebar(overrides: { activeProjectId?: string | null; activeThreadId?: string | null } = {}) {
  const props = {
    projects: [project],
    threads: [thread],
    providers: [provider],
    activeProjectId: overrides.activeProjectId ?? project.id,
    activeThreadId: overrides.activeThreadId ?? null,
    activeSubagentId: null,
    onOpenSubagent: vi.fn(),
    onAddProject: vi.fn(),
    onSelectProject: vi.fn(),
    onRemoveProject: vi.fn(),
    onOpenProjectInEditor: vi.fn(),
    onNewThread: vi.fn(),
    onOpenThread: vi.fn(),
    onDeleteThread: vi.fn(),
    onRenameThread: vi.fn(),
    onArchiveThread: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(<AgentSidebar {...props} />);
  return { props, view };
}

describe("AgentSidebar", () => {
  it("lists projects and opens a chat", async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar();
    expect(screen.getAllByRole("button", { name: /Project One/ }).length).toBeGreaterThan(0);
    await user.click(screen.getByText("First chat").closest("button")!);
    expect(props.onOpenThread).toHaveBeenCalledWith(thread.id);
  });

  it("collapses and expands the active project", async () => {
    const user = userEvent.setup();
    renderSidebar();
    expect(screen.getByText("First chat")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Project One" }));
    expect(screen.queryByText("First chat")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Project One" }));
    expect(screen.getByText("First chat")).toBeTruthy();
  });
});
