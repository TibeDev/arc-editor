import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";

type AgentsSnapshot = {
  status: { running: boolean; instanceId: string } | null;
  threads: { id: string }[];
  models: { id: string }[];
};

const fake = vi.hoisted(() => {
  let state: AgentsSnapshot = {
    status: { running: false, instanceId: "p1" },
    threads: [{ id: "t1" }],
    models: [],
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (patch: Partial<AgentsSnapshot>) => {
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
  };
});

vi.mock("./store", () => ({ store: fake }));

import { useAgentsSelector, useAgentsStore } from "./useAgentsStore";

function Snapshot() {
  const state = useAgentsStore();
  return <span>{String(state.status?.running)}</span>;
}

describe("useAgentsSelector", () => {
  it("rerenders only the consumers whose slice changed", () => {
    let statusRenders = 0;
    let threadsRenders = 0;
    function Status() {
      const status = useAgentsSelector(
        (state) => state.status as { running: boolean } | null,
      );
      useEffect(() => {
        statusRenders += 1;
      }, [status]);
      return <span data-testid="status">{String(status?.running)}</span>;
    }
    function Threads() {
      const threads = useAgentsSelector(
        (state) => state.threads as { id: string }[],
      );
      useEffect(() => {
        threadsRenders += 1;
      }, [threads]);
      return <span data-testid="threads">{threads.length}</span>;
    }
    render(
      <>
        <Status />
        <Threads />
      </>,
    );
    expect(statusRenders).toBe(1);
    expect(threadsRenders).toBe(1);
    act(() => fake.set({ models: [{ id: "m1" }] }));
    expect(statusRenders).toBe(1);
    expect(threadsRenders).toBe(1);
    act(() => fake.set({ status: { running: true, instanceId: "p1" } }));
    expect(statusRenders).toBe(2);
    expect(threadsRenders).toBe(1);
    expect(screen.getByTestId("status").textContent).toBe("true");
    act(() => fake.set({ threads: [{ id: "t1" }, { id: "t2" }] }));
    expect(statusRenders).toBe(2);
    expect(threadsRenders).toBe(2);
    expect(screen.getByTestId("threads").textContent).toBe("2");
  });

  it("keeps the whole-snapshot hook for compatibility", () => {
    render(<Snapshot />);
    expect(screen.getByText("true")).toBeTruthy();
  });
});
