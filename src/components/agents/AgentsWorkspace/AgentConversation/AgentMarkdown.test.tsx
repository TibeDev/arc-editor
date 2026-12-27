import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsHostProvider, browserAgentsHost } from "../../host";
import AgentMarkdown from "./AgentMarkdown";

const renderMermaid = vi.fn(async (..._args: unknown[]) => ({
  svg: '<svg data-testid="mermaid-diagram"></svg>',
}));
const initializeMermaid = vi.fn((..._args: unknown[]) => undefined);

vi.mock("mermaid", () => ({
  default: {
    initialize: (...args: unknown[]) => initializeMermaid(...args),
    render: (...args: unknown[]) => renderMermaid(...args),
  },
}));

function renderMarkdown(text: string) {
  return render(
    <AgentsHostProvider value={browserAgentsHost}>
      <AgentMarkdown text={text} />
    </AgentsHostProvider>,
  );
}

describe("AgentMarkdown", () => {
  beforeEach(() => {
    renderMermaid.mockClear();
    initializeMermaid.mockClear();
  });

  it("renders GFM, raw HTML, math, footnotes, diffs and typography", () => {
    const markdown = [
      "# Heading One",
      "## Heading Two",
      "### Heading Three",
      "#### Heading Four",
      "##### Heading Five",
      "###### Heading Six",
      "",
      "Normal **bold** *italic* ***both*** ~~gone~~ and `inline`.",
      "",
      "[Docs](https://example.com) [GitHub](https://github.com) [Footnote][^1] and <https://github.com/org/repo>.",
      "",
      "![Alt text](https://example.com/image.png)",
      "",
      '<img src="https://example.com/raw.png" alt="Raw image">',
      "",
      "H<sup>2</sup>O and x<sub>1</sub> <mark>marked</mark> <kbd>Ctrl</kbd><br>next line",
      "",
      "- one",
      "  - nested",
      "- [x] done",
      "- [ ] todo",
      "",
      "1. first",
      "   1. nested ordered",
      "",
      "> quote",
      "> > nested quote",
      "",
      "```ts",
      "const answer: number = 42; // comment",
      "```",
      "",
      "```diff",
      "+ added line",
      "- removed line",
      "```",
      "",
      "    indented code",
      "",
      "```mermaid",
      "graph TD",
      "  A[Start] --> B[End]",
      "```",
      "",
      "| Left | Center | Right |",
      "| :--- | :---: | ---: |",
      "| a | b | c |",
      "",
      "---",
      "",
      "Inline math $a^2 + b^2 = c^2$ and block math:",
      "",
      "$$",
      "\\sum_{i=1}^n i",
      "$$",
      "",
      "<details><summary>More</summary>Hidden details</details>",
      "",
      "Escaped \\*not italic\\* and :smile: and \"smart\" -- quotes...",
      "",
      "[^1]: Footnote body.",
    ].join("\n");
    const { container } = renderMarkdown(markdown);

    for (const level of [1, 2, 3, 4, 5, 6]) {
      expect(container.querySelector(`h${level}`)).not.toBeNull();
    }
    expect(screen.getByText(/Normal/).innerHTML).toContain("<strong>bold</strong>");
    expect(container.querySelector("em")).not.toBeNull();
    expect(container.querySelector("del")).not.toBeNull();
    expect(container.querySelector("code")).not.toBeNull();
    expect(screen.getByText("Docs").tagName).toBe("BUTTON");
    expect(screen.getByText("GitHub").tagName).toBe("A");
    expect(
      container.querySelector("a[href='https://github.com/org/repo']"),
    ).not.toBeNull();
    expect(container.querySelector("img.agents-markdown-image[alt='Alt text']")).not.toBeNull();
    expect(container.querySelector("img[alt='Raw image']")).not.toBeNull();
    const sups = Array.from(container.querySelectorAll("sup")).filter(
      (element) => !element.querySelector("a"),
    );
    expect(sups[0]?.textContent).toBe("2");
    expect(container.querySelector("sub")?.textContent).toBe("1");
    expect(container.querySelector("mark")?.textContent).toBe("marked");
    expect(container.querySelector("kbd")?.textContent).toBe("Ctrl");
    expect(container.querySelector("br")).not.toBeNull();
    expect(container.querySelector("ul ul")).not.toBeNull();
    expect(container.querySelectorAll("ol ol").length).toBeGreaterThan(0);
    const checkboxes = container.querySelectorAll<HTMLInputElement>(
      "input[type='checkbox']",
    );
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0].checked).toBe(true);
    expect(checkboxes[1].checked).toBe(false);
    expect(container.querySelectorAll("blockquote blockquote")).toHaveLength(1);
    expect(container.querySelector("pre > code.language-ts")).not.toBeNull();
    expect(container.querySelector(".hljs-keyword")).not.toBeNull();
    expect(container.querySelector(".hljs-comment")).not.toBeNull();
    expect(container.querySelector(".hljs-addition")?.textContent).toBe("+ added line");
    expect(container.querySelector(".hljs-deletion")?.textContent).toBe("- removed line");
    expect(container.querySelector("pre code.language-mermaid")).toBeNull();
    expect(container.querySelector(".agents-mermaid")).not.toBeNull();
    const headers = Array.from(container.querySelectorAll("th"));
    expect(
      headers.find((header) => header.textContent === "Center")?.getAttribute("style"),
    ).toContain("center");
    const cells = Array.from(container.querySelectorAll("td"));
    expect(
      cells.find((cell) => cell.textContent === "c")?.getAttribute("style"),
    ).toContain("right");
    expect(container.querySelector("hr")).not.toBeNull();
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(container.querySelector(".katex-display")).not.toBeNull();
    expect(container.querySelector("details")).not.toBeNull();
    expect(container.querySelector("details summary")?.textContent).toBe("More");
    expect(container.textContent).toContain("Escaped *not italic*");
    expect(container.textContent).toContain("😄");
    expect(container.textContent).toContain("“smart”");
    const footnoteSection = container.querySelector("section[data-footnotes]");
    expect(footnoteSection).not.toBeNull();
    expect(footnoteSection?.textContent).toContain("Footnote body.");
    const footnoteLink = container.querySelector<HTMLAnchorElement>(
      "a[data-footnote-ref]",
    );
    expect(footnoteLink?.getAttribute("href")?.startsWith("#agents-md-")).toBe(true);
    const footnoteTarget = container.querySelector(
      `${footnoteLink?.getAttribute("href")}`,
    );
    expect(footnoteTarget).not.toBeNull();
  });

  it("renders unsafe links and images as plain fallbacks", () => {
    const { container } = renderMarkdown(
      "[bad](javascript:alert(1)) ![bad](javascript:alert(1))",
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("[bad]");
  });

  it("copies fenced code blocks", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const { container } = renderMarkdown("```ts\nconst answer = 42;\n```");
    expect(container.querySelector(".agents-code-block")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("const answer = 42;");
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });
  });

  it("renders html render fences as visual cards without duplicate code blocks", () => {
    const { container } = renderMarkdown(
      [
        "Before",
        "```html render",
        "<section><strong>Chart</strong></section>",
        "```",
        "```html",
        "<p>plain code</p>",
        "```",
      ].join("\n"),
    );
    expect(container.querySelector(".agents-visual-card")).not.toBeNull();
    expect(container.querySelector(".agents-visual-card iframe")?.getAttribute("sandbox")).toBe(
      "allow-scripts allow-forms allow-modals allow-popups allow-downloads",
    );
    expect(container.querySelector(".agents-visual-card iframe")?.getAttribute("srcdoc")).toContain(
      "<strong>Chart</strong>",
    );
    expect(container.querySelectorAll(".agents-code-block")).toHaveLength(1);
    expect(container.querySelector(".agents-code-block")?.textContent).toContain(
      "<p>plain code</p>",
    );
  });

  it("renders multiple visual fences in order", () => {
    const { container } = renderMarkdown(
      [
        "```html render",
        "<div>one</div>",
        "```",
        "Middle",
        "```html render",
        "<div>two</div>",
        "```",
      ].join("\n"),
    );
    const cards = Array.from(container.querySelectorAll(".agents-visual-card iframe"));
    expect(cards).toHaveLength(2);
    expect(cards[0]?.getAttribute("srcdoc")).toContain("<div>one</div>");
    expect(cards[1]?.getAttribute("srcdoc")).toContain("<div>two</div>");
  });

  it("groups adjacent visual fences into one version dropdown card and keeps html code separate", () => {
    const { container } = renderMarkdown(
      [
        "```html render",
        "<div>one</div>",
        "```",
        "```html render",
        "<div>two</div>",
        "```",
        "```html",
        "<p>plain code</p>",
        "```",
      ].join("\n"),
    );
    expect(container.querySelectorAll(".agents-visual-card")).toHaveLength(1);
    expect(container.querySelectorAll(".agents-code-block")).toHaveLength(1);
    expect(container.querySelector(".agents-code-block")?.textContent).toContain("<p>plain code</p>");
    expect(container.querySelector(".agents-visual-card iframe")?.getAttribute("srcdoc")).toContain(
      "<div>two</div>",
    );
    fireEvent.click(screen.getByRole("button", { name: "Visual version" }));
    fireEvent.click(screen.getByText("Version 1"));
    expect(container.querySelector(".agents-visual-card iframe")?.getAttribute("srcdoc")).toContain(
      "<div>one</div>",
    );
  });

  it("keeps sanitization for raw HTML in markdown", () => {
    const { container } = renderMarkdown(
      '<script>window.__bad = 1</script><img src="javascript:alert(1)" alt="bad">',
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders mermaid diagrams with the current theme", async () => {
    const { container } = renderMarkdown(
      "```mermaid\ngraph LR\n  A --> B\n```",
    );
    await waitFor(
      () => expect(container.querySelector("[data-testid='mermaid-diagram']")).not.toBeNull(),
      { timeout: 1500 },
    );
    expect(initializeMermaid).toHaveBeenCalledWith(
      expect.objectContaining({
        securityLevel: "strict",
        theme: "base",
        startOnLoad: false,
      }),
    );
    expect(renderMermaid).toHaveBeenCalledWith(
      expect.stringContaining("agents-mermaid-"),
      "graph LR\n  A --> B\n",
    );
  });
});
