import { CompletionContext } from '@codemirror/autocomplete';
import { html } from '@codemirror/lang-html';
import { php, phpLanguage } from '@codemirror/lang-php';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { htmlTagCompletion, phpOpenTagCompletion } from './editorCompletion';

const completion = (doc: string, pos = doc.length, extensions = [html()]) => {
  const state = EditorState.create({ doc, extensions });
  return htmlTagCompletion(new CompletionContext(state, pos, false));
};

describe('htmlTagCompletion', () => {
  it('suggests a tag for a typed prefix', () => {
    const result = completion('di');
    expect(result?.from).toBe(0);
    expect(result?.options.map((option) => option.label)).toContain('div');
  });

  it('stays out of start tags', () => {
    expect(completion('<div')).toBeNull();
  });

  it('returns nothing for an unknown prefix', () => {
    expect(completion('zz')).toBeNull();
  });

  it('suggests tags in PHP templates', () => {
    const result = completion('<main>di', undefined, [php()]);
    expect(result?.options.map((option) => option.label)).toContain('div');
    expect(completion('di', undefined, [php()])?.options).toBeDefined();
  });

  it('stays out of PHP code', () => {
    expect(completion('<?php di', undefined, [php()])).toBeNull();
  });

  it('registers tag completion in PHP template text', () => {
    const state = EditorState.create({
      doc: 'di',
      extensions: [
        php(),
        phpLanguage.data.of({ autocomplete: () => null }),
        EditorState.languageData.of(() => [
          { autocomplete: htmlTagCompletion },
        ]),
      ],
    });

    expect(state.languageDataAt('autocomplete', 2)).toContain(
      htmlTagCompletion,
    );
  });
});

describe('phpOpenTagCompletion', () => {
  const openTag = (doc: string) => {
    const state = EditorState.create({ doc });
    return phpOpenTagCompletion(
      new CompletionContext(state, doc.length, false),
    );
  };

  it('replaces the whole typed opening tag', () => {
    const result = openTag('<?php');
    expect(result?.from).toBe(0);
    expect(result?.options[0].label).toBe('<?php');
    expect(typeof result?.options[0].apply).toBe('function');
  });

  it('matches a partial opening tag', () => {
    expect(openTag('<?p')?.from).toBe(0);
  });

  it('ignores an XML declaration', () => {
    expect(openTag('<?xml')).toBeNull();
  });
});
