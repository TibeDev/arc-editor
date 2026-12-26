import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import StartupChooser from "./StartupChooser";

describe("StartupChooser", () => {
  it("offers Editor and Agents with no skip control", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(
      <StartupChooser
        pending={null}
        error=""
        onChoose={onChoose}
        onRetry={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Choose your starting screen" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Agents/ }));
    expect(onChoose).toHaveBeenCalledWith("agents");
    expect(screen.queryByRole("button", { name: /skip|close/i })).toBeNull();
  });

  it("disables choices while confirming and shows retry after an error", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(
      <StartupChooser
        pending="editor"
        error=""
        onChoose={vi.fn()}
        onRetry={onRetry}
      />,
    );
    const editorButton = screen.getByRole("button", { name: /Editor/ });
    expect(editorButton.hasAttribute("disabled")).toBe(true);
    rerender(
      <StartupChooser
        pending={null}
        error="Could not save your choice. Try again."
        onChoose={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not save your choice",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
