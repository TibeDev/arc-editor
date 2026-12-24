import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createStore, useStoreSelector } from "./store";
import { Button } from "../../ui";

function setup() {
  return createStore({ count: 0, label: "a", other: 0 });
}

describe("createStore", () => {
  it("updates state and notifies subscribers", () => {
    const store = setup();
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.setState({ count: 1 });
    store.setState((state) => ({ count: state.count + 1 }));
    expect(store.getState()).toMatchObject({ count: 2, label: "a" });
    expect(calls).toBe(2);
    unsubscribe();
    store.setState({ count: 3 });
    expect(calls).toBe(2);
  });

  it("isolates rerenders by selector and cleans up on unmount", async () => {
    const store = setup();
    let labelRenders = 0;
    let countRenders = 0;
    function Label() {
      labelRenders += 1;
      return <span>{useStoreSelector(store, (state) => state.label)}</span>;
    }
    function Counter() {
      countRenders += 1;
      const count = useStoreSelector(store, (state) => state.count);
      return (
        <Button onClick={() => store.setState({ count: count + 1 })}>
          {count}
        </Button>
      );
    }
    const user = userEvent.setup();
    const view = render(
      <>
        <Label />
        <Counter />
      </>,
    );
    expect(labelRenders).toBe(1);
    expect(countRenders).toBe(1);
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "0" }));
    });
    expect(screen.getByRole("button", { name: "1" })).toBeTruthy();
    expect(labelRenders).toBe(1);
    expect(countRenders).toBe(2);
    store.setState({ other: 5 });
    expect(labelRenders).toBe(1);
    expect(countRenders).toBe(2);
    view.unmount();
    store.setState({ label: "b", count: 9 });
    expect(labelRenders).toBe(1);
    expect(countRenders).toBe(2);
  });

  it("supports custom equality checks", () => {
    const store = setup();
    let renders = 0;
    function Pair() {
      renders += 1;
      const pair = useStoreSelector(
        store,
        (state) => ({ count: state.count }),
        (left, right) => left.count === right.count,
      );
      return <span>{pair.count}</span>;
    }
    render(<Pair />);
    act(() => store.setState({ count: 1 }));
    expect(screen.getByText("1")).toBeTruthy();
    expect(renders).toBe(2);
    act(() => store.setState({ other: 2 }));
    expect(renders).toBe(2);
  });
});
