import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Browser from "./Browser";
import type { PreviewTab } from "./Browser";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
  isTauri: () => false,
}));

function makeTab(): PreviewTab {
  return {
    key: "preview-1",
    activeId: "b1",
    tabs: [
      { id: "b1", url: "http://first.test", title: "First" },
      { id: "b2", url: "http://second.test", title: "Second" },
    ],
  };
}

function renderBrowser(tab = makeTab()) {
  const props = {
    tab,
    workspace: "/tmp/project",
    active: true,
    focused: true,
    onChange: vi.fn(),
    onAddTab: vi.fn(),
    onCloseTab: vi.fn(),
    onActivateTab: vi.fn(),
    onClosePanel: vi.fn(),
  };
  const view = render(<Browser {...props} />);
  return { props, view };
}

describe("Browser", () => {
  it("switches tabs and adds or closes tabs", async () => {
    const user = userEvent.setup();
    const { props } = renderBrowser();
    await user.click(screen.getByRole("tab", { name: /Second/ }));
    expect(props.onActivateTab).toHaveBeenCalledWith("b2");
    await user.click(screen.getByRole("button", { name: "New browser tab" }));
    expect(props.onAddTab).toHaveBeenCalled();
    await user.click(screen.getAllByRole("button", { name: "Close browser tab" })[0]);
    expect(props.onCloseTab).toHaveBeenCalledWith("b1");
  });

  it("syncs the URL draft when the active tab URL changes and navigates", async () => {
    const user = userEvent.setup();
    const { props, view } = renderBrowser();
    const input = screen.getByRole("textbox", { name: "Browser URL" });
    expect(input).toHaveProperty("value", "http://first.test");
    view.rerender(<Browser {...props} tab={{ ...props.tab, tabs: [{ id: "b1", url: "http://updated.test", title: "First" }, props.tab.tabs[1]] }} />);
    expect(screen.getByRole("textbox", { name: "Browser URL" })).toHaveProperty("value", "http://updated.test");
    await user.clear(screen.getByRole("textbox", { name: "Browser URL" }));
    await user.type(screen.getByRole("textbox", { name: "Browser URL" }), "localhost:3000{Enter}");
    expect(props.onChange).toHaveBeenCalledWith("b1", { url: "http://localhost:3000" });
    await user.clear(screen.getByRole("textbox", { name: "Browser URL" }));
    await user.type(screen.getByRole("textbox", { name: "Browser URL" }), "ftp://bad.test{Enter}");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Enter a valid http:// or https:// URL."),
    );
  });

  it("renders only the active tab iframe while active", () => {
    const { props, view } = renderBrowser();
    const frames = view.container.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0].getAttribute("src")).toBe("http://first.test");
    expect(screen.getByTitle("First")).toBe(frames[0]);
    view.rerender(<Browser {...props} active={false} />);
    expect(view.container.querySelector("iframe")).toBeNull();
  });

  it("closes the panel when the only browser tab is closed", async () => {
    const user = userEvent.setup();
    const tab = { ...makeTab(), tabs: [makeTab().tabs[0]] };
    const { props } = renderBrowser(tab);
    await user.click(screen.getByRole("button", { name: "Close browser tab" }));
    expect(props.onClosePanel).toHaveBeenCalled();
    expect(props.onCloseTab).not.toHaveBeenCalled();
  });
});
