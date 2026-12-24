import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentApprovalCard from "./AgentApprovalCard";
import AgentQuestionCard from "./AgentQuestionCard";
import type { AgentApproval, AgentQuestion } from "../../../../lib/agents/types";

vi.mock("../../../../lib/dialog", () => ({
  showArcDialog: vi.fn(async () => "always"),
}));

const approval: AgentApproval = {
  id: "approval-1",
  threadId: "thread-1",
  runId: "run-1",
  providerRequestId: "req-1",
  title: "Run command",
  detail: "npm test",
  createdAt: "2026-01-01T00:00:00Z",
};

const question: AgentQuestion = {
  id: "question-1",
  threadId: "thread-1",
  runId: "run-1",
  providerRequestId: "req-q",
  createdAt: "2026-01-01T00:00:00Z",
  status: "pending",
  questions: [
    {
      id: "q1",
      header: "Environment",
      question: "Which environment?",
      required: true,
      options: [
        { label: "Staging", value: "staging" },
        { label: "Production", value: "production" },
      ],
    },
  ],
};

describe("agent approval and question cards", () => {
  it("renders approval actions and reports a decision", async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();
    render(<AgentApprovalCard approval={approval} onRespond={onRespond} />);
    expect(screen.getByRole("article", { name: "Approval request" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Allow once" }));
    expect(onRespond).toHaveBeenCalledWith("once");
    await user.click(screen.getByRole("button", { name: "Deny" }));
    expect(onRespond).toHaveBeenCalledWith("reject");
  });

  it("validates and submits a question answer", async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn();
    render(
      <AgentQuestionCard
        question={question}
        onRespond={onRespond}
        onReject={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Submit|Answer/ }));
    expect(screen.getByText("Environment is required.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Staging/ }));
    await user.click(screen.getByRole("button", { name: /Submit|Answer/ }));
    expect(onRespond).toHaveBeenCalled();
  });

  it("shows a single question header once", () => {
    render(
      <AgentQuestionCard
        question={question}
        onRespond={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect(screen.getByText("Environment")).toBeTruthy();
    expect(screen.queryByText(/Questions? from agent/)).toBeNull();
    expect(screen.getAllByText("Environment")).toHaveLength(1);
  });
});
