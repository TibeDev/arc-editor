import { describe, expect, it } from "vitest";
import { pathsFromTransfer, tokenBeforeCaret, tokenLeftOfText } from "./agentComposerDom";

describe("agent composer DOM helpers", () => {
  it("parses arc paths and uri lists from a transfer", () => {
    const paths = pathsFromTransfer({
      getData: (type: string) => {
        if (type === "application/x-arc-file") return "/tmp/arc.txt";
        if (type === "text/uri-list") return "file:///tmp/a.txt\r\nfile:///tmp/b.txt";
        return "";
      },
      files: [],
    });
    expect(paths).toEqual(["/tmp/arc.txt", "/tmp/a.txt", "/tmp/b.txt"]);
  });

  it("finds a file token before the caret or left of text", () => {
    document.body.innerHTML =
      '<div id="editor"><span data-file-id="f1"></span>hello</div>';
    const editor = document.getElementById("editor")!;
    const token = editor.querySelector<HTMLElement>("[data-file-id]")!;
    const range = document.createRange();
    range.setStart(editor.childNodes[1], 0);
    range.collapse(true);
    expect(tokenBeforeCaret(range)).toBe(token);
    expect(tokenLeftOfText(range)).toEqual({
      node: editor.childNodes[1],
      token,
    });
    range.setStart(editor.childNodes[1], 2);
    range.collapse(true);
    expect(tokenBeforeCaret(range)).toBeNull();
  });
});
