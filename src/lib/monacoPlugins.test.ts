import { describe, expect, it } from "vitest";
import type * as Monaco from "monaco-editor";
import {
  diagnosticToMarker,
  encodeSemanticTokens,
  pluginDecorationClass,
  resolveSelectorTargets,
  toMonacoCompletionItem,
  toMonacoDocumentSymbols,
  toMonacoFoldingRanges,
  toMonacoHover,
  toMonacoLocations,
  toMonacoWorkspaceEdit,
} from "./monacoPlugins";

const text = "alpha\nbeta\ngamma";

// eslint-disable-next-line quality/no-chained-type-assertions -- Test double for Monaco's model interface.
const model = {
  getValueLength: () => text.length,
  getLineCount: () => 3,
  getLineContent: (lineNumber: number) => text.split("\n")[lineNumber - 1] ?? "",
  getPositionAt: (offset: number) => {
    const safe = Math.max(0, Math.min(offset, text.length));
    const before = text.slice(0, safe).split("\n");
    return { lineNumber: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
  },
  getFullModelRange: () => ({
    startLineNumber: 1,
    startColumn: 1,
    endLineNumber: 3,
    endColumn: 6,
  }),
  getLanguageId: () => "plugin:test",
  uri: { toString: () => "file:///workspace/a.ts" },
} as unknown as Monaco.editor.ITextModel;

// eslint-disable-next-line quality/no-chained-type-assertions -- Test double for the Monaco namespace.
const monaco = {
  Uri: {
    file: (path: string) => ({ toString: () => `file://${path}`, path }),
    parse: (value: string) => ({ toString: () => value, path: value }),
  },
} as unknown as typeof Monaco;

const languages = [
  {
    id: "plugin:test",
    aliases: ["testlang"],
    extensions: ["test"],
    filenames: ["*.test"],
  },
];

describe("resolveSelectorTargets", () => {
  it("resolves full id, suffix, alias, extension, wildcard and object selectors", () => {
    expect(resolveSelectorTargets("plugin:test", languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets("test", languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets("testlang", languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets(".test", languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets("*", languages, [{ id: "typescript" }])).toEqual([
      "plugin:test",
      "typescript",
    ]);
    expect(resolveSelectorTargets({ language: "testlang" }, languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets({ pattern: "**/*.test" }, languages, [])).toEqual(["plugin:test"]);
    expect(resolveSelectorTargets("missing", languages, [])).toEqual([]);
  });
});

describe("converters", () => {
  it("maps completion kinds, snippets and ranges", () => {
    const item = toMonacoCompletionItem(
      { label: "run", kind: "method", snippet: true, documentation: "Runs" },
      model,
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6 },
    );
    expect(item.kind).toBe(0);
    expect(item.insertTextRules).toBe(4);
    expect(item.documentation).toEqual({ value: "Runs" });
  });

  it("converts hover strings and objects", () => {
    expect(toMonacoHover("hello", model)?.contents).toEqual([{ value: "hello" }]);
    expect(toMonacoHover({ contents: ["a", { value: "b" }] }, model)?.contents).toEqual([
      { value: "a\n\nb" },
    ]);
    expect(toMonacoHover("", model)).toBeNull();
  });

  it("converts locations and workspace edits", () => {
    const locations = toMonacoLocations(
      [{ path: "a.ts", line: 1, column: 2 }],
      "workspace",
      monaco,
    );
    expect(locations).toHaveLength(1);
    expect(locations[0].range).toMatchObject({
      startLineNumber: 2,
      startColumn: 3,
    });
    const edit = toMonacoWorkspaceEdit(
      { changes: { "a.ts": [{ range: { from: 0, to: 5 }, text: "A" }] } },
      "workspace",
      monaco,
    );
    expect(edit.edits).toHaveLength(1);
  });

  it("converts document symbols and folding ranges", () => {
    const symbols = toMonacoDocumentSymbols(
      [{ name: "run", kind: "method", range: { from: 0, to: 5 } }],
      model,
    );
    expect(symbols[0]).toMatchObject({ name: "run", kind: 5 });
    const ranges = toMonacoFoldingRanges([{ from: 0, to: 10, kind: "region" }], model);
    expect(ranges[0]).toMatchObject({ start: 1, end: 2, kind: { value: "region" } });
  });

  it("sorts and encodes semantic tokens", () => {
    const result = encodeSemanticTokens(
      [
        { from: 6, to: 10, type: "variable" },
        { from: 0, to: 5, type: "keyword" },
        { from: 0, to: 5, type: "unknown" },
      ],
      model,
      {
        tokenTypes: ["keyword", "variable"],
        tokenModifiers: [],
      },
    );
    expect([...result.data]).toEqual([0, 0, 5, 0, 0, 1, 0, 4, 1, 0]);
  });

  it("maps diagnostics and decoration classes", () => {
    expect(diagnosticToMarker({ severity: "warning", message: "bad", from: 0, to: 2 }, model)).toMatchObject({
      severity: 4,
      message: "bad",
      startLineNumber: 1,
      startColumn: 1,
    });
    expect(pluginDecorationClass("plugin:decoration-1")).toBe(
      "arc-plugin-decoration-plugin-decoration-1",
    );
  });
});
