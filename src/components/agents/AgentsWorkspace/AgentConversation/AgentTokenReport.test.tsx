import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AgentTokenReport from "./AgentTokenReport";
import { threadDetail } from "../../../../dev/fixtures/agents";

describe("AgentTokenReport", () => {
  it("renders totals, per-turn rows, reported cost, and events", () => {
    const detail = threadDetail("thread-main");
    render(<AgentTokenReport detail={detail} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Token report")).toBeTruthy();
    expect(screen.getByText("33.5k")).toBeTruthy();
    expect(screen.getByText("$0.06")).toBeTruthy();
    expect(screen.getByText(/Fresh session/)).toBeTruthy();
    expect(screen.getByText(/Compacted/)).toBeTruthy();
    expect(screen.getAllByText(/in 14\.5k|in 12\.4k/).length).toBeGreaterThan(0);
  });

  it("marks missing cost and fields as not reported", () => {
    const detail = threadDetail("thread-main");
    render(
      <AgentTokenReport
        detail={{
          ...detail,
          usage: [
            {
              id: "u1",
              threadId: "thread-main",
              runId: "run",
              stepId: "step",
              timestamp: "now",
              provider: "codex",
              inputTokens: 1200,
              totalTokens: 1200,
              costSource: "not_reported",
            },
          ],
          usageSummary: {
            inputTokens: 1200,
            totalTokens: 1200,
            costReported: false,
            providerSteps: 1,
            compactions: 0,
            freshSessions: 0,
          },
          usageEvents: [],
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/Not reported/).length).toBeGreaterThan(0);
    expect(screen.getByText(/not reported \/ not reported/)).toBeTruthy();
  });

  it("shows empty state when no usage exists", () => {
    const detail = { ...threadDetail("thread-styles"), usage: [], usageSummary: undefined, usageEvents: [] };
    render(<AgentTokenReport detail={detail} onClose={vi.fn()} />);
    expect(screen.getByText(/No usage reported yet/)).toBeTruthy();
  });
});
