import { describe, expect, it } from 'vitest';
import {
  documentTemplateFor,
  htmlTagCompletionAllowed,
  htmlTagCompletionItems,
  isInsidePhpBlock,
  phpCompletionItems,
  phpOpenTagCompletionItem,
  shouldExpandDocumentTemplate,
} from './editorCompletion';

const range = { from: 0, to: 2 };

describe('htmlTagCompletionItems', () => {
  it('suggests a tag for a typed prefix', () => {
    const labels = htmlTagCompletionItems('di', range).map((item) => item.label);
    expect(labels).toContain('div');
  });

  it('inserts a snippet with a closing tag for containers', () => {
    const div = htmlTagCompletionItems('di', range).find((item) => item.label === 'div');
    expect(div?.insertText).toBe('<div>$0</div>');
    expect(div?.insertAsSnippet).toBe(true);
  });

  it('inserts void tags without a closing tag', () => {
    const br = htmlTagCompletionItems('br', range).find((item) => item.label === 'br');
    expect(br?.insertText).toBe('br');
    expect(br?.insertAsSnippet).toBeUndefined();
  });

  it('returns nothing for an unknown prefix', () => {
    expect(htmlTagCompletionItems('zz', range)).toEqual([]);
  });
});

describe('htmlTagCompletionAllowed', () => {
  it('allows tag suggestions while typing text and after <', () => {
    expect(htmlTagCompletionAllowed('')).toBe(true);
    expect(htmlTagCompletionAllowed('<')).toBe(true);
    expect(htmlTagCompletionAllowed('<p>hel')).toBe(true);
  });

  it('suppresses tag suggestions inside an open tag', () => {
    expect(htmlTagCompletionAllowed('<div ')).toBe(false);
    expect(htmlTagCompletionAllowed('<div class="x" ')).toBe(false);
  });
});

describe('php completions', () => {
  it('builds the opening tag snippet', () => {
    const item = phpOpenTagCompletionItem(range);
    expect(item.label).toBe('<?php');
    expect(item.insertText).toBe('<?php $0 ?>');
    expect(item.insertAsSnippet).toBe(true);
  });

  it('exposes built-ins with kinds', () => {
    const items = phpCompletionItems(range);
    expect(items.find((item) => item.label === 'strlen')?.kind).toBe('function');
    expect(items.find((item) => item.label === '$this')?.kind).toBe('variable');
  });

  it('detects PHP code blocks', () => {
    expect(isInsidePhpBlock('<?php echo', 10)).toBe(true);
    expect(isInsidePhpBlock('<?php echo ?>', 14)).toBe(false);
    expect(isInsidePhpBlock('<div>', 5)).toBe(false);
  });
});

describe('document template', () => {
  it('expands only for html and php documents containing !', () => {
    expect(shouldExpandDocumentTemplate('!', 'html')).toBe(true);
    expect(shouldExpandDocumentTemplate(' ! ', 'php')).toBe(true);
    expect(shouldExpandDocumentTemplate('!', 'css')).toBe(false);
    expect(shouldExpandDocumentTemplate('!x', 'html')).toBe(false);
  });

  it('builds the HTML5 template with the cursor in the body', () => {
    const template = documentTemplateFor('html');
    expect(template?.text.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(template?.text.slice(template.cursorOffset).startsWith('\n</body>')).toBe(true);
  });

  it('builds the PHP template with the cursor inside the PHP block', () => {
    const template = documentTemplateFor('php');
    expect(template?.text.startsWith('<?php\n\n?>\n<!DOCTYPE html>')).toBe(true);
    expect(template?.cursorOffset).toBe('<?php\n'.length);
    expect(documentTemplateFor('css')).toBeNull();
  });
});
