import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AgentComposer from "./AgentComposer";
import { AgentsHostProvider, browserAgentsHost } from "../../../host";
import type { AgentsHost, AgentsHostFiles } from "../../../host";
import type {
  AgentAttachment,
  AgentProviderInstance,
} from "../../../../../lib/agents/types";
import { MAX_IMAGE_BYTES } from "./agentComposerDom";

const agentsState = vi.hoisted(() => ({
  availability: {},
  modelsByProvider: {
    p1: [
      {
        providerID: "anthropic",
        modelID: "sonnet",
        name: "Sonnet",
        providerName: "Anthropic",
      },
    ],
  },
}));

vi.mock("../../../../../lib/agents/store", () => ({
  store: {
    subscribe: () => () => undefined,
    getSnapshot: () => agentsState,
    loadProviderModels: vi.fn(async () => undefined),
  },
  providerNeedsInstall: () => false,
  sourceOfId: () => undefined,
}));
vi.mock("../../../../../lib/transport", () => ({
  invoke: vi.fn(async () => ({ isRepo: false, branches: [] })),
}));

const provider: AgentProviderInstance = {
  id: "p1",
  driver: "opencode",
  label: "Provider One",
  kind: "protocol",
  createdAt: "now",
};

function renderComposer(onModelChange = vi.fn()) {
  const onSend = vi.fn<(text: string, attachments: AgentAttachment[]) => void>();
  const files: AgentsHostFiles = {
    saveImage: vi.fn(async () => "/tmp/image.png"),
    pickFiles: vi.fn(async () => ["/tmp/note.txt"]),
    reveal: vi.fn(),
    onDropPaths: vi.fn(() => () => undefined),
  };
  const host: AgentsHost = { ...browserAgentsHost, files };
  render(
    <AgentsHostProvider value={host}>
      <AgentComposer
        onSend={onSend}
        onStop={vi.fn()}
        busy={false}
        commands={[]}
        skills={[]}
        providers={[provider]}
        providerId="p1"
        onProviderChange={vi.fn()}
        projectPath="/tmp/project"
        modelKey=""
        onModelChange={onModelChange}
        permissionMode="smart"
        onPermissionModeChange={vi.fn()}
        providerRunning
      />
    </AgentsHostProvider>,
  );
  return { files, onModelChange, onSend };
}

function imageFile(name = "", type = "image/png") {
  return new File(["image-bytes"], name, { type });
}

function pasteClipboard(
  target: EventTarget,
  {
    files = [],
    text = "",
    uriList = "",
  }: { files?: File[]; text?: string; uriList?: string } = {},
) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  const clipboardData = {
    files,
    items: [],
    getData: (type: string) => {
      if (type === "text/plain") return text;
      if (type === "text/uri-list") return uriList;
      return "";
    },
  };
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function editor() {
  return screen.getByRole("textbox", { name: "Chat message" });
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AgentComposer", () => {
  it("attaches explicit workspace context chips and sends them", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const host: AgentsHost = {
      ...browserAgentsHost,
      workspaceFocus: async () => ({
        filePath: "/tmp/project/src/app.ts",
        line: 12,
        selectionStart: 4,
        selectionEnd: 20,
        selectionText: "const answer = 42;",
        gitRoot: "/tmp/project",
      }),
    };
    render(
      <AgentsHostProvider value={host}>
        <AgentComposer
          onSend={onSend}
          onStop={vi.fn()}
          busy={false}
          commands={[]}
          skills={[]}
          providers={[provider]}
          providerId="p1"
          onProviderChange={vi.fn()}
          projectPath="/tmp/project"
          modelKey=""
          onModelChange={vi.fn()}
          permissionMode="smart"
          onPermissionModeChange={vi.fn()}
          providerRunning
        />
      </AgentsHostProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Attach workspace context" }));
    expect(await screen.findByText(/selection: app\.ts/)).toBeTruthy();
    await user.type(editor(), "review this");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("review this", [], [
      {
        kind: "selection",
        label: "app.ts",
        path: "/tmp/project/src/app.ts",
        range: "4-20",
        text: "const answer = 42;",
      },
    ]);
    await waitFor(() => expect(document.querySelector(".agents-context-chip")).toBeNull());
  });

  it("attaches picked files in the chip strip and ignores duplicate paths", async () => {
    const user = userEvent.setup();
    const { files } = renderComposer();
    await user.click(screen.getByRole("button", { name: "Attach files" }));
    await waitFor(() => expect(files.pickFiles).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "Attach files" }));
    await waitFor(() => expect(files.pickFiles).toHaveBeenCalledTimes(2));
    expect(document.querySelectorAll(".agents-file-chip")).toHaveLength(1);
    const remove = screen.getAllByRole("button", { name: "Remove note.txt" });
    expect(remove).toHaveLength(1);
    await user.click(remove[0]);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Remove note.txt" }),
      ).toBeNull(),
    );
    expect(document.querySelector(".agents-composer-files")).toBeNull();
  });

  it("dedupes the same pasted file path", async () => {
    renderComposer();
    pasteClipboard(editor(), { uriList: "file:///tmp/a.txt" });
    pasteClipboard(editor(), { uriList: "file:///tmp/a.txt" });
    await screen.findByText("a.txt");
    expect(
      screen.getAllByRole("button", { name: "Remove a.txt" }),
    ).toHaveLength(1);
  });

  it("appends picked file paths on submit", async () => {
    const user = userEvent.setup();
    const { onSend } = renderComposer();
    await user.click(screen.getByRole("button", { name: "Attach files" }));
    await screen.findByText("note.txt");
    await user.type(editor(), "check this");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith(
      "check this\n\nAttached files:\n/tmp/note.txt",
      [],
    );
  });

  it("renders a pasted image thumbnail in the chip strip", async () => {
    const { files } = renderComposer();
    pasteClipboard(editor(), { files: [imageFile()] });
    expect(await screen.findByText(/^pasted-image-\d+\.png$/)).toBeTruthy();
    await waitFor(() =>
      expect(
        document.querySelector<HTMLImageElement>(
          ".agents-composer-files img.agents-file-chip-thumb",
        )?.getAttribute("src"),
      ).toMatch(/^data:image\/png;base64,/),
    );
    expect(files.saveImage).not.toHaveBeenCalled();
  });

  it("allows only one copy of a pasted image", async () => {
    renderComposer();
    const file = imageFile("same.png");
    pasteClipboard(editor(), { files: [file] });
    pasteClipboard(editor(), { files: [file] });
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Remove same.png" }),
      ).toHaveLength(1),
    );
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    expect(
      screen.getAllByRole("button", { name: "Remove same.png" }),
    ).toHaveLength(1);
  });

  it("attaches copied images once when paths are also present", async () => {
    renderComposer();
    const file = imageFile("copied.png");
    Object.defineProperty(file, "path", { value: "/tmp/copied.png" });
    pasteClipboard(editor(), {
      files: [file],
      uriList: "file:///tmp/copied.png",
    });
    await screen.findByText("copied.png");
    expect(
      screen.getAllByRole("button", { name: "Remove copied.png" }),
    ).toHaveLength(1);
    expect(
      document.querySelector(".agents-file-chip img.agents-file-chip-thumb"),
    ).not.toBeNull();
  });

  it("submits text with image attachments and clears the chip strip", async () => {
    const user = userEvent.setup();
    const { onSend } = renderComposer();
    pasteClipboard(editor(), { files: [imageFile()] });
    await screen.findByText(/^pasted-image-\d+\.png$/);
    await user.type(editor(), "describe this");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledTimes(1);
    const [text, attachments] = onSend.mock.calls[0];
    expect(text).toBe("describe this");
    expect(attachments).toEqual([
      {
        name: expect.stringMatching(/^pasted-image-\d+\.png$/),
        mime: "image/png",
        dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
      },
    ]);
    expect(document.querySelector(".agents-composer-files")).toBeNull();
  });

  it("allows submitting an image-only message", async () => {
    const user = userEvent.setup();
    const { onSend } = renderComposer();
    pasteClipboard(editor(), { files: [imageFile("only.png")] });
    await screen.findByText("only.png");
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
    await waitFor(() => expect(send.disabled).toBe(false));
    await user.click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("", [
      {
        name: "only.png",
        mime: "image/png",
        dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
      },
    ]);
    expect(document.querySelector(".agents-composer-files")).toBeNull();
  });

  it("shows a dismissible error for oversized images and adds no attachment", async () => {
    const user = userEvent.setup();
    renderComposer();
    const oversized = imageFile("huge.png");
    Object.defineProperty(oversized, "size", { value: MAX_IMAGE_BYTES + 1 });
    pasteClipboard(editor(), { files: [oversized] });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("huge.png");
    expect(alert.textContent).toContain("too large");
    expect(document.querySelector(".agents-file-chip")).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Dismiss attachment error" }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an error when reading a pasted image fails and adds no attachment", async () => {
    vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(
      function (this: FileReader) {
        this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>);
      },
    );
    renderComposer();
    pasteClipboard(editor(), { files: [imageFile("broken.png")] });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("broken.png");
    expect(document.querySelector(".agents-file-chip")).toBeNull();
  });

  it("does not prevent default plain text paste", () => {
    renderComposer();
    const event = pasteClipboard(editor(), { text: "hello\nworld" });
    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelector(".agents-file-chip")).toBeNull();
  });

  it("attaches images pasted outside the editor without stealing focus", async () => {
    renderComposer();
    const attach = screen.getByRole("button", { name: "Attach files" });
    attach.focus();
    pasteClipboard(document.body, { files: [imageFile("outside.png")] });
    await screen.findByText("outside.png");
    expect(document.activeElement).toBe(attach);
  });

  it("opens the model picker and reports a model selection", async () => {
    const user = userEvent.setup();
    const { onModelChange } = renderComposer();
    await user.click(screen.getByRole("button", { name: /Select model/ }));
    const model = await screen.findByText("Sonnet");
    await user.click(model.closest("button")!);
    expect(onModelChange).toHaveBeenCalledWith({
      providerId: "p1",
      modelKey: "anthropic/sonnet",
    });
  });
});
