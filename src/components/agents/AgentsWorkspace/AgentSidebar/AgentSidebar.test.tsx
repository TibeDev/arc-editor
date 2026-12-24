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

  it("animates a chat moving into and out of Working", () => {
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const threadItem = this.closest<HTMLElement>(".agents-thread-item");
        if (threadItem?.dataset.threadId === thread.id) {
          const top = threadItem.closest(".agents-active-working") ? 500 : 100;
          return {
            x: 0,
            y: top,
            top,
            left: 0,
            bottom: top + 32,
            right: 200,
            width: 200,
            height: 32,
            toJSON: () => ({}),
          };
        }
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        };
      });
    try {
      const { view, props } = renderSidebar();
      view.rerender(
        <AgentSidebar
          {...props}
          threads={[{ ...thread, uiStatus: "working" }]}
        />,
      );
      const workingItem = view.container.querySelector<HTMLElement>(
        `.agents-active-working .agents-thread-item[data-thread-id="${thread.id}"]`,
      );
      const intoWorkingGhost = document.body.querySelector<HTMLElement>(
        ".agents-thread-move-ghost",
      );
      expect(workingItem?.style.visibility).toBe("hidden");
      expect(intoWorkingGhost?.style.top).toBe("500px");
      expect(
        intoWorkingGhost?.style.getPropertyValue("--agents-thread-move-y"),
      ).toBe("-400px");
      fireEvent.animationEnd(intoWorkingGhost!);
      expect(document.body.querySelector(".agents-thread-move-ghost")).toBeNull();
      expect(workingItem?.style.visibility).toBe("");

      view.rerender(<AgentSidebar {...props} threads={[thread]} />);
      const backGhost = document.body.querySelector<HTMLElement>(
        ".agents-thread-move-ghost",
      );
      expect(backGhost?.style.top).toBe("100px");
      expect(backGhost?.style.getPropertyValue("--agents-thread-move-y")).toBe(
        "400px",
      );
      view.unmount();
      expect(document.body.querySelector(".agents-thread-move-ghost")).toBeNull();
    } finally {
      rectSpy.mockRestore();
    }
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
