import { describe, expect, it } from 'vitest';
import { collectGroupIds, collectSplitIds, insertSplit, isLayoutNode, pruneLayout, resizeLayout, splitPlacementFor } from './splitLayout';
import type { LayoutNode } from './splitLayout';

const group = (groupId: string): LayoutNode => ({ type: 'group', groupId });
const bounds = { left: 0, top: 0, width: 100, height: 100 };

describe('insertSplit', () => {
  it('wraps the target group in a split', () => {
    const layout = group('a');
    const next = insertSplit(layout, 'a', 'b', { direction: 'vertical', after: true }, 'split-1');
    expect(next).toEqual({
      type: 'split',
      id: 'split-1',
      direction: 'vertical',
      ratio: 0.5,
      first: group('a'),
      second: group('b'),
    });
  });

  it('puts the new group first when placement is before', () => {
    const next = insertSplit(group('a'), 'a', 'b', { direction: 'horizontal', after: false }, 's');
    expect(next).toMatchObject({ first: group('b'), second: group('a') });
  });

  it('leaves a non-target group untouched', () => {
    const layout = group('a');
    expect(insertSplit(layout, 'b', 'c', { direction: 'vertical', after: true }, 's')).toBe(layout);
  });

  it('replaces only the matching branch in a nested layout', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 'outer',
      direction: 'vertical',
      ratio: 0.5,
      first: group('a'),
      second: group('b'),
    };
    const next = insertSplit(layout, 'b', 'c', { direction: 'horizontal', after: false }, 'inner');
    expect(next).toMatchObject({
      id: 'outer',
      first: group('a'),
      second: {
        type: 'split',
        first: group('c'),
        second: group('b'),
      },
    });
  });
});

describe('pruneLayout', () => {
  it('drops a group outside the kept set', () => {
    expect(pruneLayout(group('a'), new Set())).toBeNull();
    expect(pruneLayout(group('a'), new Set(['a']))).toEqual(group('a'));
  });

  it('collapses a split when one side is gone', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's',
      direction: 'vertical',
      ratio: 0.4,
      first: group('a'),
      second: group('b'),
    };
    expect(pruneLayout(layout, new Set(['a']))).toEqual(group('a'));
    expect(pruneLayout(layout, new Set(['b']))).toEqual(group('b'));
    expect(pruneLayout(layout, new Set())).toBeNull();
  });

  it('keeps a split when both sides survive', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's',
      direction: 'horizontal',
      ratio: 0.4,
      first: group('a'),
      second: group('b'),
    };
    expect(pruneLayout(layout, new Set(['a', 'b']))).toEqual(layout);
  });
});

describe('collectGroupIds', () => {
  it('walks first then second', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's',
      direction: 'vertical',
      ratio: 0.5,
      first: group('a'),
      second: {
        type: 'split',
        id: 't',
        direction: 'horizontal',
        ratio: 0.5,
        first: group('b'),
        second: group('c'),
      },
    };
    expect(collectGroupIds(layout)).toEqual(['a', 'b', 'c']);
  });
});

describe('collectSplitIds', () => {
  it('walks split nodes first then second', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's',
      direction: 'vertical',
      ratio: 0.5,
      first: group('a'),
      second: {
        type: 'split',
        id: 't',
        direction: 'horizontal',
        ratio: 0.5,
        first: group('b'),
        second: group('c'),
      },
    };
    expect(collectSplitIds(layout)).toEqual(['s', 't']);
  });
});

describe('isLayoutNode', () => {
  it('rejects malformed layouts', () => {
    expect(isLayoutNode(group('a'))).toBe(true);
    expect(isLayoutNode(null)).toBe(false);
    expect(isLayoutNode({ type: 'group', groupId: '' })).toBe(false);
    expect(
      isLayoutNode({
        type: 'split',
        id: 's',
        direction: 'vertical',
        ratio: 1.5,
        first: group('a'),
        second: group('b'),
      }),
    ).toBe(false);
  });
});

describe('resizeLayout', () => {
  it('sets the ratio on the matching split only', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 's',
      direction: 'vertical',
      ratio: 0.5,
      first: group('a'),
      second: group('b'),
    };
    expect(resizeLayout(layout, 's', 0.7)).toMatchObject({ ratio: 0.7 });
    expect(resizeLayout(layout, 'other', 0.7)).toEqual(layout);
    expect(resizeLayout(group('a'), 's', 0.7)).toEqual(group('a'));
  });
});

describe('splitPlacementFor', () => {
  it('ignores the middle of the pane for a file drag', () => {
    expect(splitPlacementFor(bounds, 50, 50, true, false)).toBeNull();
  });

  it('allows a split from the middle for an editor tab', () => {
    expect(splitPlacementFor(bounds, 50, 50, true, true)).toEqual({
      direction: 'horizontal',
      after: false,
    });
  });

  it('picks the nearest edge and direction', () => {
    expect(splitPlacementFor(bounds, 10, 50, true, false)).toEqual({
      direction: 'vertical',
      after: false,
    });
    expect(splitPlacementFor(bounds, 90, 50, true, false)).toEqual({
      direction: 'vertical',
      after: true,
    });
    expect(splitPlacementFor(bounds, 50, 10, true, false)).toEqual({
      direction: 'horizontal',
      after: false,
    });
    expect(splitPlacementFor(bounds, 50, 90, true, false)).toEqual({
      direction: 'horizontal',
      after: true,
    });
  });

  it('never splits when the target cannot split', () => {
    expect(splitPlacementFor(bounds, 90, 50, false, true)).toBeNull();
  });
});
