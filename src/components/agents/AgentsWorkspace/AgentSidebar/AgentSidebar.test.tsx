import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentSidebar from "./AgentSidebar";
import type {
  AgentFolder,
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
  sortOrder: 0,
  hasMessages: true,
  subagents: [],
};
const folder: AgentFolder = {
  id: "folder-1",
  projectId: project.id,
  name: "Docs",
  sortOrder: 0,
  createdAt: "now",
  updatedAt: "now",
};

function renderSidebar(
  overrides: {
    activeProjectId?: string | null;
    activeThreadId?: string | null;
    threads?: AgentThreadSummary[];
    folders?: AgentFolder[];
  } = {},
) {
  const props = {
    projects: [project],
    folders: overrides.folders ?? [],
    threads: overrides.threads ?? [thread],
    providers: [provider],
    activeProjectId:
      overrides.activeProjectId === undefined
        ? project.id
        : overrides.activeProjectId,
    activeThreadId: overrides.activeThreadId ?? null,
    activeSubagentId: null,
    onOpenSubagent: vi.fn(),
    onAddProject: vi.fn(),
    onRemoveProject: vi.fn(),
    onOpenProjectInEditor: vi.fn(),
    onNewThread: vi.fn(),
    onOpenThread: vi.fn(),
    onDeleteThread: vi.fn(),
    onRenameThread: vi.fn(),
    onArchiveThread: vi.fn(),
    onCreateFolder: vi.fn(async () => folder.id),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onApplyOrder: vi.fn(),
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

  it("expands a project without opening a chat", async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar({ activeProjectId: null });
    await user.click(screen.getByRole("button", { name: "Project One" }));
    expect(screen.getByText("First chat")).toBeTruthy();
    expect(props.onOpenThread).not.toHaveBeenCalled();
  });

  it("renders folder children and collapses them", async () => {
    const user = userEvent.setup();
    renderSidebar({
      folders: [folder],
      threads: [{ ...thread, folderId: folder.id }],
    });
    expect(screen.getByText("Docs")).toBeTruthy();
    expect(screen.getByText("First chat")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Collapse Docs" }));
    expect(screen.queryByText("First chat")).toBeNull();
    expect(screen.getByText("Docs")).toBeTruthy();
  });

  it("left-aligns chats outside folders", () => {
    const { view } = renderSidebar();
    expect(view.container.querySelector(".agents-thread-item .agents-thread-chevron-spacer")).toBeNull();
    expect(view.container.querySelector(".agents-thread-button-root")).toBeTruthy();
  });

  it("renames a folder from its actions menu", async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar({
      folders: [folder],
      threads: [{ ...thread, folderId: folder.id }],
    });
    await user.click(screen.getByRole("button", { name: "Docs actions" }));
    fireEvent.click(screen.getByText("Rename"));
    const input = screen.getByRole("textbox", { name: "Folder name" });
    await user.clear(input);
    await user.type(input, "New Docs{Enter}");
    expect(props.onRenameFolder).toHaveBeenCalledWith(folder.id, "New Docs");
  });

  it("moves a chat to the project root when dropped on the project row", () => {
    const { props } = renderSidebar({
      folders: [folder],
      threads: [{ ...thread, folderId: folder.id }],
    });
    const chat = screen.getByText("First chat").closest("button")!;
    const projectRow = screen.getByRole("button", { name: "Project One" }).closest(".agents-project-row")!;
    fireEvent.dragStart(chat, { dataTransfer: { setData: vi.fn() } });
    fireEvent.dragOver(projectRow);
    expect(projectRow.classList.contains("drop-into")).toBe(true);
    fireEvent.drop(projectRow);
    expect(props.onApplyOrder).toHaveBeenCalledWith(project.id, [
      { kind: "folder", id: folder.id },
      { kind: "thread", id: thread.id },
    ]);
  });

  it("pins working and waiting chats in their own sections", () => {
    renderSidebar({
      threads: [
        thread,
        { ...thread, id: "thread-working", title: "Busy chat", uiStatus: "working" },
        { ...thread, id: "thread-waiting", title: "Waiting chat", uiStatus: "needs-input" },
      ],
    });
    const working = screen.getByRole("region", { name: "Working chats" });
    expect(within(working).getByText("Busy chat")).toBeTruthy();
    expect(within(working).queryByText("First chat")).toBeNull();
    const waiting = screen.getByRole("region", { name: "Waiting chats" });
    expect(within(waiting).getByText("Waiting chat")).toBeTruthy();
    expect(screen.getAllByText("Busy chat")).toHaveLength(1);
    expect(screen.getAllByText("Waiting chat")).toHaveLength(1);
  });
});
