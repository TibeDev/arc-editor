import type * as Monaco from "monaco-editor";
import { extensionOf } from "../../../lib/files";
import { resolveEditorFont } from "../../../lib/settings";
import type { AppSettings } from "../../../lib/settings";

export const editorOptionsFor = (
  settings: AppSettings,
  name: string,
): Monaco.editor.IEditorOptions => ({
  fontFamily: resolveEditorFont(settings),
  fontSize: settings.fontSize,
  lineHeight: Math.round(settings.fontSize * settings.lineHeight),
  lineNumbers: settings.lineNumbers ? "on" : "off",
  wordWrap: settings.wordWrap ? "on" : "off",
  autoClosingBrackets: settings.autoCloseBrackets ? "languageDefined" : "never",
  autoClosingQuotes: settings.autoCloseBrackets ? "languageDefined" : "never",
  matchBrackets: settings.bracketMatching ? "always" : "never",
  autoIndent: settings.autoIndent ? "full" : "none",
  renderLineHighlight: settings.activeLine ? "line" : "none",
  guides: {
    indentation: settings.indentGuides,
    bracketPairs: settings.indentGuides,
  },
  quickSuggestions: settings.autocomplete
    ? { other: true, comments: false, strings: false }
    : false,
  suggestOnTriggerCharacters: settings.autocomplete,
  parameterHints: { enabled: settings.autocomplete },
  colorDecorators: ["css", "scss"].includes(extensionOf(name)),
  cursorSmoothCaretAnimation: settings.smoothCaretAnimation ? "on" : "off",
});
