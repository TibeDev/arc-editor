import type * as Monaco from "monaco-editor";

const htmlTags = [
  'a',
  'abbr',
  'address',
  'area',
  'article',
  'aside',
  'audio',
  'b',
  'base',
  'bdi',
  'bdo',
  'blockquote',
  'body',
  'br',
  'button',
  'canvas',
  'caption',
  'cite',
  'code',
  'col',
  'colgroup',
  'data',
  'datalist',
  'dd',
  'del',
  'details',
  'dfn',
  'dialog',
  'div',
  'dl',
  'dt',
  'em',
  'embed',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hgroup',
  'hr',
  'html',
  'i',
  'iframe',
  'img',
  'input',
  'ins',
  'kbd',
  'label',
  'legend',
  'li',
  'link',
  'main',
  'map',
  'mark',
  'menu',
  'meta',
  'meter',
  'nav',
  'noscript',
  'object',
  'ol',
  'optgroup',
  'option',
  'output',
  'p',
  'picture',
  'pre',
  'progress',
  'q',
  'rp',
  'rt',
  'ruby',
  's',
  'samp',
  'script',
  'search',
  'section',
  'select',
  'slot',
  'small',
  'source',
  'span',
  'strong',
  'style',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'template',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'time',
  'title',
  'tr',
  'track',
  'u',
  'ul',
  'var',
  'video',
  'wbr',
];

const voidTags = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

const phpCompletions = [
  { label: 'echo', type: 'keyword', detail: 'Output text' },
  { label: 'function', type: 'keyword', detail: 'Declare a function' },
  { label: 'class', type: 'keyword', detail: 'Declare a class' },
  { label: 'public', type: 'keyword', detail: 'Public visibility' },
  { label: 'private', type: 'keyword', detail: 'Private visibility' },
  { label: 'protected', type: 'keyword', detail: 'Protected visibility' },
  { label: 'static', type: 'keyword', detail: 'Static declaration' },
  { label: 'new', type: 'keyword', detail: 'Create an object' },
  { label: 'return', type: 'keyword', detail: 'Return from a function' },
  { label: 'if', type: 'keyword', detail: 'Conditional statement' },
  { label: 'elseif', type: 'keyword', detail: 'Additional conditional branch' },
  { label: 'else', type: 'keyword', detail: 'Fallback conditional branch' },
  { label: 'foreach', type: 'keyword', detail: 'Iterate over an array' },
  { label: 'for', type: 'keyword', detail: 'For loop' },
  { label: 'while', type: 'keyword', detail: 'While loop' },
  { label: 'try', type: 'keyword', detail: 'Start exception handling' },
  { label: 'catch', type: 'keyword', detail: 'Handle an exception' },
  { label: 'throw', type: 'keyword', detail: 'Throw an exception' },
  { label: 'use', type: 'keyword', detail: 'Import a namespace or trait' },
  { label: 'namespace', type: 'keyword', detail: 'Declare a namespace' },
  { label: 'interface', type: 'keyword', detail: 'Declare an interface' },
  { label: 'trait', type: 'keyword', detail: 'Declare a trait' },
  { label: 'extends', type: 'keyword', detail: 'Extend a class' },
  { label: 'implements', type: 'keyword', detail: 'Implement an interface' },
  { label: 'include', type: 'keyword', detail: 'Include a PHP file' },
  { label: 'require', type: 'keyword', detail: 'Require a PHP file' },
  { label: 'count', type: 'function', detail: 'Count items in an array or Countable' },
  { label: 'array_map', type: 'function', detail: 'Apply a callback to array values' },
  { label: 'array_filter', type: 'function', detail: 'Filter array values using a callback' },
  { label: 'array_merge', type: 'function', detail: 'Merge one or more arrays' },
  { label: 'in_array', type: 'function', detail: 'Check whether a value exists in an array' },
  { label: 'isset', type: 'function', detail: 'Check whether a variable is set' },
  { label: 'empty', type: 'function', detail: 'Check whether a value is empty' },
  { label: 'strlen', type: 'function', detail: 'Get string length' },
  { label: 'str_replace', type: 'function', detail: 'Replace text in a string' },
  { label: 'explode', type: 'function', detail: 'Split a string into an array' },
  { label: 'implode', type: 'function', detail: 'Join array values into a string' },
  { label: 'trim', type: 'function', detail: 'Remove whitespace from a string' },
  { label: 'htmlspecialchars', type: 'function', detail: 'Escape HTML special characters' },
  { label: 'json_encode', type: 'function', detail: 'Encode a value as JSON' },
  { label: 'json_decode', type: 'function', detail: 'Decode a JSON string' },
  { label: 'preg_match', type: 'function', detail: 'Perform a regular-expression match' },
  { label: 'filter_var', type: 'function', detail: 'Filter a value' },
  { label: 'header', type: 'function', detail: 'Send an HTTP response header' },
  { label: 'http_response_code', type: 'function', detail: 'Get or set HTTP response code' },
  { label: 'password_hash', type: 'function', detail: 'Create a password hash' },
  { label: 'password_verify', type: 'function', detail: 'Verify a password against a hash' },
  { label: 'file_get_contents', type: 'function', detail: 'Read a file into a string' },
  { label: 'file_put_contents', type: 'function', detail: 'Write data to a file' },
  { label: 'var_dump', type: 'function', detail: 'Inspect a value' },
  { label: 'print_r', type: 'function', detail: 'Display structured information' },
  { label: 'DateTime', type: 'class', detail: 'Date and time representation' },
  { label: 'Exception', type: 'class', detail: 'Base exception class' },
  { label: '$this', type: 'variable', detail: 'Current object' },
  { label: '$_GET', type: 'variable', detail: 'Query-string values' },
  { label: '$_POST', type: 'variable', detail: 'Submitted form values' },
  { label: '$_REQUEST', type: 'variable', detail: 'Request values' },
  { label: '$_SERVER', type: 'variable', detail: 'Server and request information' },
  { label: '$_SESSION', type: 'variable', detail: 'Session values' },
  { label: '$_COOKIE', type: 'variable', detail: 'Cookie values' },
  { label: '$_FILES', type: 'variable', detail: 'Uploaded files' },
  { label: '$_ENV', type: 'variable', detail: 'Environment values' },
];

export type ArcCompletionKind = 'keyword' | 'function' | 'class' | 'variable';

export type ArcCompletionItem = {
  label: string;
  kind: ArcCompletionKind;
  detail?: string;
  insertText: string;
  insertAsSnippet?: boolean;
  range: { from: number; to: number };
};

export type DocumentTemplate = { text: string; cursorOffset: number };

export function htmlTagCompletionAllowed(beforeWord: string): boolean {
  const lastOpen = beforeWord.lastIndexOf('<');
  const lastClose = beforeWord.lastIndexOf('>');
  return lastOpen <= lastClose || !/\s/.test(beforeWord.slice(lastOpen + 1));
}

export function htmlTagCompletionItems(
  prefix: string,
  range: { from: number; to: number },
): ArcCompletionItem[] {
  const normalized = prefix.toLowerCase();
  return htmlTags.flatMap((tag): ArcCompletionItem[] => {
    if (!tag.startsWith(normalized)) return [];
    return [
      voidTags.has(tag)
        ? { label: tag, kind: 'keyword', insertText: tag, range }
        : {
            label: tag,
            kind: 'keyword',
            insertText: `<${tag}>$0</${tag}>`,
            insertAsSnippet: true,
            range,
          },
    ];
  });
}

export function phpOpenTagCompletionItem(range: { from: number; to: number }): ArcCompletionItem {
  return {
    label: '<?php',
    kind: 'keyword',
    detail: 'Open PHP block',
    insertText: '<?php $0 ?>',
    insertAsSnippet: true,
    range,
  };
}

function phpCloseTagCompletionItem(range: { from: number; to: number }): ArcCompletionItem {
  return { label: '?>', kind: 'keyword', detail: 'Close PHP block', insertText: '?>', range };
}

export function phpCompletionItems(range: { from: number; to: number }): ArcCompletionItem[] {
  return phpCompletions.map((item) => ({
    label: item.label,
    kind: item.type as ArcCompletionKind,
    detail: item.detail,
    insertText: item.label,
    range,
  }));
}

export function isInsidePhpBlock(value: string, offset: number): boolean {
  const before = value.slice(0, offset);
  const lastOpen = Math.max(before.lastIndexOf('<?php'), before.lastIndexOf('<?='));
  return lastOpen >= 0 && lastOpen > before.lastIndexOf('?>');
}

export function shouldExpandDocumentTemplate(value: string, languageId: string): boolean {
  return (languageId === 'html' || languageId === 'php') && /^\s*!\s*$/.test(value);
}

export function documentTemplateFor(languageId: string): DocumentTemplate | null {
  if (!shouldExpandDocumentTemplate('!', languageId)) return null;
  const phpBlock = languageId === 'php' ? '<?php\n\n?>\n' : '';
  const text = `${phpBlock}<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>Document</title>\n</head>\n<body>\n\n</body>\n</html>`;
  const cursorOffset =
    languageId === 'php' ? '<?php\n'.length : text.indexOf('<body>\n') + '<body>\n'.length;
  return { text, cursorOffset };
}

function toMonacoItem(
  monaco: typeof Monaco,
  item: ArcCompletionItem,
  range: Monaco.IRange,
): Monaco.languages.CompletionItem {
  const kind = {
    keyword: monaco.languages.CompletionItemKind.Keyword,
    function: monaco.languages.CompletionItemKind.Function,
    class: monaco.languages.CompletionItemKind.Class,
    variable: monaco.languages.CompletionItemKind.Variable,
  }[item.kind];
  return {
    label: item.label,
    kind,
    detail: item.detail,
    insertText: item.insertText,
    range,
    insertTextRules: item.insertAsSnippet
      ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
      : undefined,
  };
}

function offsetRange(model: Monaco.editor.ITextModel, from: number, to: number): Monaco.IRange {
  const start = model.getPositionAt(from);
  const end = model.getPositionAt(to);
  return {
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}

function completionRange(model: Monaco.editor.ITextModel, from: number, to: number): Monaco.IRange {
  return offsetRange(model, from, to);
}

let completionsRegistered = false;

export function registerMonacoCompletions(monaco: typeof Monaco): Monaco.IDisposable {
  if (completionsRegistered) return { dispose() {} };
  completionsRegistered = true;
  const provider: Monaco.languages.CompletionItemProvider = {
    provideCompletionItems(model, position) {
      const value = model.getValue();
      const offset = model.getOffsetAt(position);
      const lineStart = value.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
      const linePrefix = value.slice(lineStart, offset);
      const languageId = model.getLanguageId();

      if (languageId === 'php') {
        const opening = /<\?(?:p(?:h(?:p)?)?)?$/i.exec(linePrefix);
        if (opening) {
          const from = offset - opening[0].length;
          const range = completionRange(model, from, offset);
          const item = phpOpenTagCompletionItem({ from, to: offset });
          return { suggestions: [toMonacoItem(monaco, item, range)] };
        }
        if (isInsidePhpBlock(value, offset)) {
          if (linePrefix.trimEnd() === '?') {
            const range = completionRange(model, offset - 1, offset);
            const item = phpCloseTagCompletionItem({ from: offset - 1, to: offset });
            return { suggestions: [toMonacoItem(monaco, item, range)] };
          }
          const word = /[$A-Za-z_][\w$]*$/.exec(linePrefix);
          if (!word) return { suggestions: [] };
          const from = offset - word[0].length;
          const range = completionRange(model, from, offset);
          return {
            suggestions: phpCompletionItems({ from, to: offset }).map((item) =>
              toMonacoItem(monaco, item, range),
            ),
          };
        }
      }

      const word = /[a-zA-Z][\w-]*$/.exec(linePrefix);
      if (!word) return { suggestions: [] };
      const beforeWord = linePrefix.slice(0, linePrefix.length - word[0].length);
      if (beforeWord.endsWith('<') || !htmlTagCompletionAllowed(beforeWord))
        return { suggestions: [] };
      const from = offset - word[0].length;
      const range = completionRange(model, from, offset);
      return {
        suggestions: htmlTagCompletionItems(word[0], { from, to: offset }).map((item) =>
          toMonacoItem(monaco, item, range),
        ),
      };
    },
  };
  const html = monaco.languages.registerCompletionItemProvider('html', provider);
  const php = monaco.languages.registerCompletionItemProvider('php', provider);
  return {
    dispose() {
      html.dispose();
      php.dispose();
    },
  };
}
