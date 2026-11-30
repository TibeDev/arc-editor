import { describe, expect, it } from 'vitest';
import { languageIdForPath } from './monaco';

describe('languageIdForPath', () => {
  it.each([
    ['index.html', 'html'],
    ['index.htm', 'html'],
    ['icon.svg', 'html'],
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
    expect(languageIdForPath('App.TSX')).toBe('typescript');
  });
});
