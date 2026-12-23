import { describe, expect, it } from 'vitest';
import {
  collectGroupIds,
  collectSplitIds,
  dropPlacementKey,
  EDITOR_TAB_DRAG_TYPE,
  FILE_DRAG_TYPE,
  insertSplit,
  isLayoutNode,
  isPaneDropEvent,
  pruneLayout,
  readPaneDropPath,
  resizeLayout,
  soleTabDragType,
  splitPlacementFor,
  TREE_DIR_DRAG_TYPE,
  writeEditorTabDrag,
} from './splitLayout';
import type { LayoutNode, SplitPlacement } from './splitLayout';

const group = (groupId: string): LayoutNode => ({ type: 'group', groupId });
const bounds = { left: 0, top: 0, width: 100, height: 100 };

function fakeTransfer() {
  const data = new Map<string, string>();
  const types: string[] = [];
  return {
    data,
    types,
    effectAllowed: 'none',
    setData(type: string, value: string) {
      data.set(type, value);
      if (!types.includes(type)) types.push(type);
    },
    getData(type: string) {
      return data.get(type) ?? '';
    },
  };
}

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

  it('preserves the requested ratio when inserting into a nested layout', () => {
    const layout: LayoutNode = {
      type: 'split',
      id: 'outer',
      direction: 'vertical',
      ratio: 0.3,
      first: {
        type: 'split',
        id: 'middle',
        direction: 'horizontal',
        ratio: 0.4,
        first: group('a'),
        second: group('b'),
      },
      second: group('c'),
    };
    const next = insertSplit(
      layout,
      'b',
      'd',
      { direction: 'vertical', after: true },
      'inner',
      0.68,
    );
    expect(next).toMatchObject({
      id: 'outer',
      ratio: 0.3,
      first: {
        id: 'middle',
        ratio: 0.4,
        second: {
          type: 'split',
          id: 'inner',
          ratio: 0.68,
          first: group('b'),
          second: group('d'),
        },
      },
    });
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
  it('leaves the middle as a center target', () => {
    expect(splitPlacementFor(bounds, 50, 50, true)).toBeNull();
  });

  it('picks the nearest edge and direction', () => {
    expect(splitPlacementFor(bounds, 10, 50, true)).toEqual({
      direction: 'vertical',
      after: false,
    });
    expect(splitPlacementFor(bounds, 90, 50, true)).toEqual({
      direction: 'vertical',
      after: true,
    });
    expect(splitPlacementFor(bounds, 50, 10, true)).toEqual({
      direction: 'horizontal',
      after: false,
    });
    expect(splitPlacementFor(bounds, 50, 90, true)).toEqual({
      direction: 'horizontal',
      after: true,
    });
  });

  it('uses hysteresis to keep an edge target near its boundary', () => {
    const left: SplitPlacement = { direction: 'vertical', after: false };
    expect(splitPlacementFor(bounds, 26, 50, true)).toBeNull();
    expect(splitPlacementFor(bounds, 26, 50, true, left)).toEqual(left);
    expect(splitPlacementFor(bounds, 34, 50, true, left)).toBeNull();
    expect(splitPlacementFor(bounds, 34, 50, true, null)).toBeNull();
  });

  it('keeps the previous edge when the direction is ambiguous', () => {
    const left: SplitPlacement = { direction: 'vertical', after: false };
    expect(splitPlacementFor(bounds, 24, 22, true, left)).toEqual(left);
  });

  it('never splits when the target cannot split', () => {
    expect(splitPlacementFor(bounds, 90, 50, false)).toBeNull();
  });

  it('maps placements to overlay keys', () => {
    expect(dropPlacementKey(null)).toBe('center');
    expect(dropPlacementKey({ direction: 'vertical', after: false })).toBe('left');
    expect(dropPlacementKey({ direction: 'vertical', after: true })).toBe('right');
    expect(dropPlacementKey({ direction: 'horizontal', after: false })).toBe('top');
    expect(dropPlacementKey({ direction: 'horizontal', after: true })).toBe('bottom');
  });
});

describe('drag payload helpers', () => {
  it('accepts tab and file drags and rejects tree directory drags', () => {
    expect(isPaneDropEvent({ types: [EDITOR_TAB_DRAG_TYPE] })).toBe(true);
    expect(isPaneDropEvent({ types: [FILE_DRAG_TYPE] })).toBe(true);
    expect(isPaneDropEvent({ types: [TREE_DIR_DRAG_TYPE, FILE_DRAG_TYPE] })).toBe(false);
    expect(isPaneDropEvent({ types: ['text/plain'] })).toBe(false);
  });

  it('writes and reads editor tab payloads with a sole-tab marker', () => {
    const transfer = fakeTransfer();
    writeEditorTabDrag(transfer, 'internal:github', { groupId: 'group-1', soleTab: true });
    expect(readPaneDropPath(transfer)).toBe('internal:github');
    expect(transfer.getData(soleTabDragType('group-1'))).toBe('internal:github');
    expect(transfer.effectAllowed).toBe('move');
    expect(isPaneDropEvent(transfer)).toBe(true);
  });

  it('writes a file payload without a sole-tab marker', () => {
    const transfer = fakeTransfer();
    writeEditorTabDrag(transfer, 'src/app.ts', { groupId: 'group-1', soleTab: false });
    expect(readPaneDropPath(transfer)).toBe('src/app.ts');
    expect(transfer.getData(soleTabDragType('group-1'))).toBe('');
  });
});
