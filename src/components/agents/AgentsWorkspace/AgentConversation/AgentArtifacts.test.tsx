import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { AgentsHostProvider } from "../../host";
import type { AgentsHost } from "../../host";
import AgentTranscript from "./AgentTranscript";
import AgentVisualCard from "./AgentVisualCard";
import { AGENT_VISUAL_KIT_JS, initAgentVisualKit } from "./agentVisualKit";
import type { AgentItem } from "../../../../lib/agents/types";

function testHost(overrides: Partial<AgentsHost> = {}): AgentsHost {
  return {
    openExternalUrl: vi.fn(),
    cloneProject: vi.fn(async () => null),
    ...overrides,
  };
}

function wrap(host: AgentsHost, node: ReactNode) {
  return render(<AgentsHostProvider value={host}>{node}</AgentsHostProvider>);
}

function findIframe(title: string): HTMLIFrameElement {
  return document.querySelector<HTMLIFrameElement>(`iframe[title="${title}"]`)!;
}

describe("AgentTranscript visual items", () => {
  it("renders visual items in transcript order without activity grouping", () => {
    const items: AgentItem[] = [
      { id: "u", runId: "r", kind: "user", text: "Show it", createdAt: "1" },
      {
        id: "a",
        runId: "r",
        kind: "assistant",
        text: "Here is the chart.",
        createdAt: "2",
      },
      {
        id: "v",
        runId: "r",
        kind: "visual",
        name: "Chart",
        text: "<p>Chart</p>",
        createdAt: "3",
      },
    ];
    const { container } = wrap(
      testHost(),
      <AgentTranscript items={items} />,
    );
    expect(container.querySelectorAll(".agents-visual-card")).toHaveLength(1);
    expect(
      container.querySelectorAll(".agents-activity-group .agents-visual-card"),
    ).toHaveLength(0);
    expect(findIframe("Chart").getAttribute("srcdoc")).toContain("<p>Chart</p>");
  });

  it("groups consecutive visual versions into one card with a version dropdown", () => {
    const items: AgentItem[] = [
      { id: "v1", runId: "r", kind: "visual", name: "Draft A", text: "<p>One</p>", createdAt: "1" },
      { id: "v2", runId: "r", kind: "visual", name: "Draft B", text: "<p>Two</p>", createdAt: "2" },
      { id: "v3", runId: "r", kind: "visual", name: "Draft C", text: "<p>Three</p>", createdAt: "3" },
    ];
    const { container } = wrap(
      testHost(),
      <AgentTranscript items={items} />,
    );
    expect(container.querySelectorAll(".agents-visual-card")).toHaveLength(1);
    expect(findIframe("Draft C").getAttribute("srcdoc")).toContain("<p>Three</p>");
    fireEvent.click(screen.getByRole("button", { name: "Visual version" }));
    fireEvent.click(screen.getByText("Version 1 · Draft A"));
    expect(findIframe("Draft A").getAttribute("srcdoc")).toContain("<p>One</p>");
  });
});

describe("AgentVisualCard", () => {
  it("renders the visual seamlessly, injects the kit and resizes to fit content", async () => {
    wrap(
      testHost(),
      <AgentVisualCard
        title="Chart"
        html="<html><body><h1>Chart</h1></body></html>"
      />,
    );
    const inline = findIframe("Chart");
    expect(inline.getAttribute("sandbox")).toBe(
      "allow-scripts allow-forms allow-modals allow-popups allow-downloads",
    );
    expect(inline.getAttribute("srcdoc")).toContain("<h1>Chart</h1>");
    const srcdoc = inline.getAttribute("srcdoc") ?? "";
    expect(srcdoc).toContain("data-arc-visual-theme");
    expect(srcdoc).toContain("data-arc-visual-kit");
    expect(srcdoc).toContain("data-arc-visual-kit-script");
    expect(srcdoc).toContain(".arc-card");
    expect(srcdoc).toContain("--app-canvas");
    expect(srcdoc).toContain("--app-text");
    expect(inline.getAttribute("scrolling")).toBe("no");
    expect(srcdoc).toContain("overflow:hidden");
    expect(screen.queryByRole("button", { name: "Fullscreen visual" })).toBeNull();
    expect(document.querySelector(".agents-visual-card header")).toBeNull();
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: inline.contentWindow,
          data: { type: "arc-visual-height", height: 512 },
        }),
      );
    });
    expect(
      document.querySelector<HTMLElement>(".agents-visual-body")?.style.height,
    ).toBe("512px");
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: inline.contentWindow,
          data: { type: "arc-visual-height", height: 7000 },
        }),
      );
    });
    expect(
      document.querySelector<HTMLElement>(".agents-visual-body")?.style.height,
    ).toBe("7000px");
  });
  it("renders line graphs and arc gauges from data attributes", () => {
    const host = document.createElement("div");
    host.innerHTML =
      '<div class="arc-graph" data-arc-graph="12,18,15,24" data-arc-labels="Mon,Tue,Wed,Thu" data-arc-area data-tone="success"></div>' +
      '<div class="arc-gauge" data-arc-gauge="72" data-arc-unit="%" data-arc-label="Coverage"></div>';
    document.body.append(host);
    try {
      expect(AGENT_VISUAL_KIT_JS).toContain("arc-gauge");
      initAgentVisualKit();
      const graph = host.querySelector<HTMLElement>(".arc-graph");
      expect(graph?.getAttribute("data-arc-rendered")).toBe("true");
      expect(graph?.querySelector("svg")?.getAttribute("role")).toBe("img");
      expect(graph?.querySelector(".arc-graph-line")).not.toBeNull();
      expect(graph?.querySelector(".arc-graph-area")).not.toBeNull();
      expect(graph?.textContent).toContain("24");
      expect(graph?.textContent).toContain("Thu");
      const gauge = host.querySelector<HTMLElement>(".arc-gauge");
      expect(gauge?.querySelector(".arc-gauge-value")).not.toBeNull();
      expect(gauge?.querySelector(".arc-gauge-number")?.textContent).toBe("72%");
      expect(gauge?.textContent).toContain("Coverage");
    } finally {
      host.remove();
    }
  });
});
