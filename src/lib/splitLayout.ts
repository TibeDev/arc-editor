export type GroupId = string;
export type SplitDirection = 'vertical' | 'horizontal';
export type SplitPlacement = { direction: SplitDirection; after: boolean };
export type LayoutNode =
  | { type: 'group'; groupId: GroupId }
  | {
      type: 'split';
      id: string;
      direction: SplitDirection;
      ratio: number;
      first: LayoutNode;
      second: LayoutNode;
    };

export const EDITOR_TAB_DRAG_TYPE = 'application/x-arc-editor-tab';
export const FILE_DRAG_TYPE = 'application/x-arc-file';
export const TREE_DIR_DRAG_TYPE = 'application/x-arc-tree-dir';
export const soleTabDragType = (groupId: GroupId) =>
  `application/x-arc-sole-tab-${groupId}`;

export function insertSplit(
  layout: LayoutNode,
  targetId: GroupId,
  newGroupId: GroupId,
  placement: SplitPlacement,
  splitId: string,
): LayoutNode {
  if (layout.type === 'group') {
    if (layout.groupId !== targetId) return layout;
    const newGroup: LayoutNode = { type: 'group', groupId: newGroupId };
    return {
      type: 'split',
      id: splitId,
      direction: placement.direction,
      ratio: 0.5,
      first: placement.after ? layout : newGroup,
      second: placement.after ? newGroup : layout,
    };
  }
  const first = insertSplit(
    layout.first,
    targetId,
    newGroupId,
    placement,
    splitId,
  );
  if (first !== layout.first) return { ...layout, first };
  const second = insertSplit(
    layout.second,
    targetId,
    newGroupId,
    placement,
    splitId,
  );
  return second !== layout.second ? { ...layout, second } : layout;
}

export function pruneLayout(
  layout: LayoutNode,
  groupIds: Set<GroupId>,
): LayoutNode | null {
  if (layout.type === 'group')
    return groupIds.has(layout.groupId) ? layout : null;
  const first = pruneLayout(layout.first, groupIds);
  const second = pruneLayout(layout.second, groupIds);
  if (!first) return second;
  if (!second) return first;
  return { ...layout, first, second };
}

export function collectGroupIds(layout: LayoutNode): GroupId[] {
  return layout.type === 'group'
    ? [layout.groupId]
    : [...collectGroupIds(layout.first), ...collectGroupIds(layout.second)];
}

export function collectSplitIds(layout: LayoutNode): string[] {
  return layout.type === 'group'
    ? []
    : [
        layout.id,
        ...collectSplitIds(layout.first),
        ...collectSplitIds(layout.second),
      ];
}

export function isLayoutNode(value: unknown): value is LayoutNode {
  if (!value || typeof value !== 'object') return false;
  const node = value as Record<string, unknown>;
  if (node.type === 'group')
    return typeof node.groupId === 'string' && node.groupId.length > 0;
  if (node.type !== 'split') return false;
  return (
    typeof node.id === 'string' &&
    node.id.length > 0 &&
    (node.direction === 'vertical' || node.direction === 'horizontal') &&
    typeof node.ratio === 'number' &&
    Number.isFinite(node.ratio) &&
    node.ratio > 0 &&
    node.ratio < 1 &&
    isLayoutNode(node.first) &&
    isLayoutNode(node.second)
  );
}

export function splitPlacementFor(
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  clientX: number,
  clientY: number,
  canSplit: boolean,
  isEditorTab: boolean,
): SplitPlacement | null {
  const x = (clientX - bounds.left) / bounds.width;
  const y = (clientY - bounds.top) / bounds.height;
  const nearSide =
    canSplit && (isEditorTab || x < 0.22 || x > 0.78 || y < 0.22 || y > 0.78);
  if (!nearSide) return null;
  const direction: SplitDirection =
    Math.min(x, 1 - x) < Math.min(y, 1 - y) ? 'vertical' : 'horizontal';
  return {
    direction,
    after: direction === 'vertical' ? x > 0.5 : y > 0.5,
  };
}

export function resizeLayout(
  layout: LayoutNode,
  splitId: string,
  ratio: number,
): LayoutNode {
  if (layout.type === 'group') return layout;
  if (layout.id === splitId) return { ...layout, ratio };
  return {
    ...layout,
    first: resizeLayout(layout.first, splitId, ratio),
    second: resizeLayout(layout.second, splitId, ratio),
  };
}
