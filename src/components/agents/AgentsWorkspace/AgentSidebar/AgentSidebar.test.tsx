import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentSidebar from "./AgentSidebar";
import type {
  AgentApproval,
  AgentFolder,
  AgentProject,
  AgentProviderInstance,
  AgentQuestion,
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
  pendingApprovals: [],
  pendingQuestions: [],
};
const folder: AgentFolder = {
  id: "folder-1",
  projectId: project.id,
  name: "Docs",
  sortOrder: 0,
  createdAt: "now",
  updatedAt: "now",
};

function approval(id: string, threadId: string, title: string): AgentApproval {
  return {
    id,
    threadId,
    runId: "run-1",
    providerRequestId: `request-${id}`,
    title,
    detail: "npm test",
    createdAt: "1",
  };
}

function renderSidebar(
  overrides: {
    activeProjectId?: string | null;
    activeThreadId?: string | null;
    threads?: AgentThreadSummary[];
    folders?: AgentFolder[];
    projects?: AgentProject[];
  } = {},
) {
  const props = {
    projects: overrides.projects ?? [project],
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
    onCloseThread: vi.fn(),
    onMoveThread: vi.fn(),
    onCreateFolder: vi.fn(async () => folder.id),
    onRenameFolder: vi.fn(),
    onDeleteFolder: vi.fn(),
    onApplyOrder: vi.fn(),
    onRespondApproval: vi.fn(),
    onRespondQuestion: vi.fn(),
    onRejectQuestion: vi.fn(),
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
    expect(document.querySelector(".agents-drag-item-floating")).toBeTruthy();
    fireEvent.drop(projectRow);
    expect(props.onApplyOrder).toHaveBeenCalledWith(project.id, [
      { kind: "folder", id: folder.id },
      { kind: "thread", id: thread.id },
    ]);
  });

  it("keeps waiting chats in their project and pins only working chats", () => {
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
    expect(within(working).queryByText("Waiting chat")).toBeNull();
    expect(screen.queryByRole("region", { name: "Waiting chats" })).toBeNull();
    expect(screen.getAllByText("Waiting chat")).toHaveLength(1);
    expect(screen.getAllByText("Busy chat")).toHaveLength(1);
  });

  it("groups archived chats in one list across projects", async () => {
    const user = userEvent.setup();
    const secondProject: AgentProject = {
      ...project,
      id: "project-2",
      name: "Project Two",
      path: "/tmp/project-two",
    };
    renderSidebar({
      projects: [project, secondProject],
      threads: [
        { ...thread, id: "archived-1", title: "Old one", archivedAt: "now" },
        {
          ...thread,
          id: "archived-2",
          projectId: secondProject.id,
          title: "Old two",
          archivedAt: "now",
        },
      ],
    });
    expect(screen.getAllByRole("button", { name: /Archived \(2\)/ })).toHaveLength(1);
    expect(screen.queryByText("Old one")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Archived (2)" }));
    expect(screen.getByText("Old one")).toBeTruthy();
    expect(screen.getByText("Old two")).toBeTruthy();
  });

  it("groups closed chats and drags chats into closed and archived", async () => {
    const user = userEvent.setup();
    const secondProject: AgentProject = {
      ...project,
      id: "project-2",
      name: "Project Two",
      path: "/tmp/project-two",
    };
    const closedThread: AgentThreadSummary = {
      ...thread,
      id: "closed-1",
      title: "Finished chat",
      closedAt: "now",
    };
    const { props } = renderSidebar({
      projects: [project, secondProject],
      threads: [
        thread,
        closedThread,
        {
          ...thread,
          id: "other-project",
          projectId: secondProject.id,
          title: "Other project chat",
        },
      ],
    });
    expect(screen.getByRole("region", { name: "Closed chats" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Closed (1)" })).toBeTruthy();
    const chat = screen.getByText("First chat").closest("button")!;
    const closedSection = screen.getByRole("region", { name: "Closed chats" });
    fireEvent.dragStart(chat, { dataTransfer: { setData: vi.fn() } });
    expect(document.querySelector(".agents-drag-item-floating")).toBeTruthy();
    fireEvent.dragOver(closedSection);
    expect(document.querySelector(".agents-drag-item-floating")).toBeTruthy();
    expect(closedSection.parentElement?.classList.contains("drop-into")).toBe(true);
    fireEvent.dragOver(closedSection);
    fireEvent.drop(closedSection);
    expect(props.onCloseThread).toHaveBeenCalledWith(thread.id, true);

    fireEvent.dragStart(chat, { dataTransfer: { setData: vi.fn() } });
    const archivedSection = screen.getByRole("region", { name: "Archived chats" });
    fireEvent.dragOver(archivedSection);
    fireEvent.drop(archivedSection);
    expect(props.onArchiveThread).toHaveBeenCalledWith(thread.id, true);

    await user.click(screen.getByRole("button", { name: "Project Two" }));
    const otherChat = screen.getByText("Other project chat").closest("button")!;
    fireEvent.dragStart(otherChat, { dataTransfer: { setData: vi.fn() } });
    const projectRow = screen
      .getByRole("button", { name: "Project One" })
      .closest(".agents-project-row")!;
    fireEvent.dragOver(projectRow);
    fireEvent.drop(projectRow);
    expect(props.onMoveThread).toHaveBeenCalledWith(
      "other-project",
      project.id,
      undefined,
    );
  });

  it("clears an archived list through the confirmation dialog", async () => {
    const user = userEvent.setup();
    const archived: AgentThreadSummary = {
      ...thread,
      id: "archived-1",
      title: "Old chat",
      archivedAt: "now",
    };
    const { props } = renderSidebar({ threads: [archived] });
    await user.click(screen.getByRole("button", { name: "Archived (1)" }));
    await user.click(screen.getByRole("button", { name: "Clear archived chats" }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(props.onDeleteThread).toHaveBeenCalledWith(archived.id);
  });

  it("auto-expands the active pending approval and responds once", async () => {
    const user = userEvent.setup();
    const approval: AgentApproval = {
      id: "approval-1",
      threadId: thread.id,
      runId: "run-1",
      providerRequestId: "request-1",
      title: "Run command?",
      detail: "npm test -- src/components/agents",
      createdAt: "1",
    };
    const { props } = renderSidebar({
      activeThreadId: thread.id,
      threads: [{ ...thread, pendingApprovals: [approval] }],
    });
    expect(screen.getByRole("article", { name: "Approval request" })).toBeTruthy();
    expect(screen.getByText("Run command?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Allow once" }));
    expect(props.onRespondApproval).toHaveBeenCalledWith("approval-1", "once");
  });

  it("answers and rejects a pending question inline", async () => {
    const user = userEvent.setup();
    const question: AgentQuestion = {
      id: "question-1",
      threadId: thread.id,
      runId: "run-1",
      providerRequestId: "request-2",
      status: "pending",
      createdAt: "2",
      questions: [
        {
          id: "environment",
          header: "Environment",
          question: "Which environment?",
          kind: "select",
          required: true,
          options: [{ label: "Staging" }, { label: "Production" }],
        },
      ],
    };
    const { props } = renderSidebar({
      activeThreadId: thread.id,
      threads: [{ ...thread, pendingQuestions: [question] }],
    });
    await user.click(screen.getByRole("button", { name: /Staging/ }));
    await user.click(screen.getByRole("button", { name: "Answer" }));
    expect(props.onRespondQuestion).toHaveBeenCalledWith("question-1", {
      environment: "Staging",
    });
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(props.onRejectQuestion).toHaveBeenCalledWith("question-1");
  });

  it("auto-expands pending prompts when the active chat changes", () => {
    const threads: AgentThreadSummary[] = [
      {
        ...thread,
        pendingApprovals: [approval("approval-1", thread.id, "Approve First")],
      },
      {
        ...thread,
        id: "thread-2",
        title: "Second chat",
        pendingApprovals: [approval("approval-2", "thread-2", "Approve Second")],
      },
    ];
    const { view, props } = renderSidebar({
      activeThreadId: "thread-2",
      threads,
    });
    expect(screen.getByText("Approve Second")).toBeTruthy();
    expect(screen.queryByText("Approve First")).toBeNull();
    view.rerender(
      <AgentSidebar {...props} activeThreadId={thread.id} threads={threads} />,
    );
    expect(screen.getByText("Approve First")).toBeTruthy();
    expect(screen.queryByText("Approve Second")).toBeNull();
  });

  it("moves a chat into Working without repositioning animation", () => {
    const { view, props } = renderSidebar();
    view.rerender(
      <AgentSidebar
        {...props}
        threads={[{ ...thread, uiStatus: "working" }]}
      />,
    );
    const working = screen.getByRole("region", { name: "Working chats" });
    expect(within(working).getByText("First chat")).toBeTruthy();
    expect(view.container.querySelector(".agents-thread-item-moving")).toBeNull();
    expect(document.body.querySelector(".agents-thread-move-ghost")).toBeNull();

    view.rerender(<AgentSidebar {...props} threads={[thread]} />);
    expect(screen.queryByRole("region", { name: "Working chats" })).toBeNull();
    expect(screen.getByText("First chat")).toBeTruthy();
    expect(document.body.querySelector(".agents-thread-move-ghost")).toBeNull();
  });

  it("toggles one inline prompt at a time for inactive pending rows", async () => {
    const user = userEvent.setup();
    const { props } = renderSidebar({
      threads: [
        thread,
        {
          ...thread,
          id: "thread-2",
          title: "Second chat",
          pendingApprovals: [approval("approval-2", "thread-2", "Approve Second")],
        },
        {
          ...thread,
          id: "thread-3",
          title: "Third chat",
          pendingApprovals: [approval("approval-3", "thread-3", "Approve Third")],
        },
      ],
    });
    expect(screen.queryByRole("article", { name: "Approval request" })).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Show pending prompts for Second chat" }),
    );
    expect(screen.getByText("Approve Second")).toBeTruthy();
    expect(props.onOpenThread).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Show pending prompts for Third chat" }),
    );
    expect(screen.getByText("Approve Third")).toBeTruthy();
    expect(screen.queryByText("Approve Second")).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Hide pending prompts for Third chat" }),
    );
    expect(screen.queryByRole("article", { name: "Approval request" })).toBeNull();
  });
});
