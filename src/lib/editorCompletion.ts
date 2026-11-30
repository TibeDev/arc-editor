import {
  snippetCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';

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

export function htmlTagCompletion(
  context: CompletionContext,
): CompletionResult | null {
  const node = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (!['Document', 'Element', 'Text'].includes(node.name)) return null;
  const word = context.matchBefore(/[a-zA-Z][\w-]*/);
  if (!word) return null;
  const prefix = word.text.toLowerCase();
  const options = htmlTags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) =>
      voidTags.has(tag)
        ? { label: tag, type: 'keyword', apply: tag }
        : snippetCompletion(`<${tag}>\${}</${tag}>`, {
            label: tag,
            type: 'keyword',
          }),
    );
  if (!options.length) return null;
  return {
    from: word.from,
    options,
    validFor: /^[\w-]*$/,
  };
}

export function phpOpenTagCompletion(
  context: CompletionContext,
): CompletionResult | null {
  const opening = context.matchBefore(/<\?(?:p(?:h(?:p)?)?)?/i);
  if (!opening) return null;
  return {
    from: opening.from,
    options: [
      snippetCompletion('<?php ${}?>', {
        label: '<?php',
        type: 'keyword',
        detail: 'Open PHP block',
      }),
    ],
    validFor: /^<\?[a-zA-Z]*$/i,
  };
}
