import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AgentsSidePanel from "./AgentsSidePanel";

vi.mock("../../components/Browser/Browser", () => ({
  default: () => <div>Preview content</div>,
}));
vi.mock("../../components/GithubPanel/GithubPanel", () => ({
  default: () => <div>Git content</div>,
}));
vi.mock("../../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace", () => ({
  DesktopIssuesPanel: () => <div>Issues content</div>,
}));
vi.mock("../EditorArea/EditorPane/TabPanels", () => ({
  PluginTab: () => <div>Plugins content</div>,
}));
vi.mock("./AgentsPanelTerminal", () => ({
  default: () => <div>Terminal content</div>,
}));

describe("AgentsSidePanel", () => {
  it("opens tabs from the chooser, adds tabs, switches, and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AgentsSidePanel workspace="/tmp/project" onClose={onClose} onStartChat={vi.fn()} />);

    await user.click(await screen.findByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Preview content")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open tab" }));
    fireEvent.click(screen.getByText("Git"));
    expect(await screen.findByText("Git content")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open tab" }));
    fireEvent.click(screen.getByText("Issues"));
    expect(await screen.findByText("Issues content")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open tab" }));
    fireEvent.click(screen.getByText("Plugins"));
    expect(await screen.findByText("Plugins content")).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(await screen.findByText("Preview content")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close Plugins" }));

    await user.click(screen.getByRole("button", { name: "Close Issues" }));
    expect(screen.queryByRole("tab", { name: "Issues" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Close Git" }));
    await user.click(screen.getByRole("button", { name: "Close Preview" }));
    expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("opens the terminal tab initially", async () => {
    const user = userEvent.setup();
    const onCloseTerminal = vi.fn();
    render(
      <AgentsSidePanel
        workspace="/tmp/project"
        onClose={vi.fn()}
        onStartChat={vi.fn()}
        initialTab="terminal"
        onCloseTerminal={onCloseTerminal}
      />,
    );

    expect(await screen.findByText("Terminal content")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Terminal" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close Terminal" }));
    expect(onCloseTerminal).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Terminal" })).toBeTruthy();
  });
});
