import { act, render, screen } from "@testing-library/react";
import { Button } from "../../../ui";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useAsyncResource } from "./useAsyncResource";

const sameLoad = async () => "same";

function Resource({ name, load }: { name: string; load: () => Promise<string> }) {
  const { state, retry } = useAsyncResource(name, load);
  if (state.status === "idle") return <span>idle</span>;
  if (state.status === "loading") return <span>loading</span>;
  if (state.status === "error") {
    return (
      <div>
        <span role="alert">{state.error}</span>
        <Button onClick={retry}>
          Retry
        </Button>
      </div>
    );
  }
  return <span>{state.data}</span>;
}

describe("useAsyncResource", () => {
  it("transitions through loading and success", async () => {
    render(<Resource name="ok" load={async () => "ready"} />);
    expect(screen.getByText("loading")).toBeTruthy();
    expect(await screen.findByText("ready")).toBeTruthy();
  });

  it("shows errors and retries", async () => {
    let calls = 0;
    const user = userEvent.setup();
    render(
      <Resource
        name="retry"
        load={async () => {
          calls += 1;
          if (calls === 1) throw new Error("offline");
          return "loaded";
        }}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Error: offline",
    );
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("loaded")).toBeTruthy();
  });

  it("shows loading immediately when the key changes", async () => {
    const view = render(<Resource name="one" load={sameLoad} />);
    expect(await screen.findByText("same")).toBeTruthy();
    view.rerender(<Resource name="two" load={sameLoad} />);
    expect(screen.getByText("loading")).toBeTruthy();
    await act(async () => undefined);
    expect(await screen.findByText("same")).toBeTruthy();
  });
});
