import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from './settings';
import { buildMonacoTheme, monacoThemeBase, monacoThemeId } from './monacoTheme';

const lightTheme = {
  id: 'test-light',
  name: 'Test Light',
  colors: { ...BUILTIN_THEMES[0].colors, editor: '#ffffff', text: '#111111' },
};
const darkTheme = {
  id: 'test-dark',
  name: 'Test Dark',
  colors: { ...BUILTIN_THEMES[0].colors, editor: '#101216', text: '#eeeeee' },
};

describe('monacoThemeBase', () => {
  it('picks the base from editor luminance', () => {
    expect(monacoThemeBase('#ffffff')).toBe('vs');
    expect(monacoThemeBase('#101216')).toBe('vs-dark');
    expect(monacoThemeBase('not-a-color')).toBe('vs-dark');
  });
});

describe('buildMonacoTheme', () => {
  it('uses the theme colors for the editor and gutter', () => {
    const data = buildMonacoTheme(darkTheme);
    expect(data.base).toBe('vs-dark');
    expect(data.inherit).toBe(true);
    expect(data.colors?.['editor.background']).toBe('#101216');
    expect(data.colors?.['editor.foreground']).toBe('#eeeeee');
    expect(data.colors?.['editorLineNumber.foreground']).toBe(darkTheme.colors.lineNumber);
  });

  it('maps token colors, including comments and invalid tokens', () => {
    const data = buildMonacoTheme(lightTheme);
    const tokens = new Map((data.rules ?? []).map((rule) => [rule.token, rule]));
    expect(tokens.get('keyword')?.foreground).toBe(lightTheme.colors.keyword);
    expect(tokens.get('string')?.foreground).toBe(lightTheme.colors.string);
    expect(tokens.get('comment')?.fontStyle).toBe('italic');
    expect(tokens.get('invalid')?.background).toBe(lightTheme.colors.invalidBackground);
  });

  it('chooses the light base for light editor colors', () => {
    expect(buildMonacoTheme(lightTheme).base).toBe('vs');
  });

  it('changes the id when colors change', () => {
    const first = monacoThemeId(lightTheme);
    const second = monacoThemeId({
      ...lightTheme,
      colors: { ...lightTheme.colors, text: '#222222' },
    });
    expect(first).not.toBe(second);
    expect(first.startsWith('arc-test-light-')).toBe(true);
  });
});
