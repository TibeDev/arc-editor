import { describe, expect, it } from 'vitest';
import { cleanModelsToEvict, languageIdForPath } from './monaco';

describe('languageIdForPath', () => {
  it.each([
    ['index.html', 'html'],
    ['index.htm', 'html'],
    ['icon.svg', 'html'],
    ['feed.xml', 'xml'],
    ['style.xsl', 'xml'],
    ['page.xhtml', 'xml'],
    ['style.css', 'css'],
    ['style.scss', 'scss'],
    ['app.js', 'javascript'],
    ['app.mjs', 'javascript'],
    ['app.cjs', 'javascript'],
    ['app.jsx', 'javascript'],
    ['app.ts', 'typescript'],
    ['app.mts', 'typescript'],
    ['app.cts', 'typescript'],
    ['app.tsx', 'typescript'],
    ['data.json', 'json'],
    ['tsconfig.jsonc', 'json'],
    ['README.md', 'markdown'],
    ['page.mdx', 'markdown'],
    ['index.php', 'php'],
  ])('maps %s to %s', (path, language) => {
    expect(languageIdForPath(path)).toBe(language);
  });

  it('falls back to plaintext for unknown or missing extensions', () => {
    expect(languageIdForPath('Dockerfile')).toBe('plaintext');
    expect(languageIdForPath('notes.txt')).toBe('plaintext');
    expect(languageIdForPath('dir.with.dots/file')).toBe('plaintext');
  });

  it('is case-insensitive', () => {
    expect(languageIdForPath('INDEX.HTML')).toBe('html');
    expect(languageIdForPath('FEED.XML')).toBe('xml');
    expect(languageIdForPath('App.TSX')).toBe('typescript');
  });
});

describe('cleanModelsToEvict', () => {
  it('evicts least-recently-used clean models over the limit', () => {
    expect(cleanModelsToEvict(['a', 'b', 'c', 'd'], new Set(), 2)).toEqual([
      'a',
      'b',
    ]);
    expect(cleanModelsToEvict(['a', 'b'], new Set(), 2)).toEqual([]);
  });

  it('never evicts pinned models', () => {
    expect(
      cleanModelsToEvict(['a', 'b', 'c', 'd'], new Set(['a', 'c']), 1),
    ).toEqual(['b']);
  });

  it('clamps a negative limit to zero', () => {
    expect(cleanModelsToEvict(['a', 'b'], new Set(['a']), -2)).toEqual(['b']);
  });
});
