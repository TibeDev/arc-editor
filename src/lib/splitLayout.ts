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

export type DragDataWriter = {
  setData(type: string, value: string): void;
  effectAllowed: string;
};

export type DragDataReader = {
  getData(type: string): string;
};

export function writeEditorTabDrag(
  dataTransfer: DragDataWriter,
  key: string,
  options: { groupId?: GroupId; soleTab?: boolean } = {},
): void {
  dataTransfer.setData(EDITOR_TAB_DRAG_TYPE, key);
  if (options.groupId && options.soleTab)
    dataTransfer.setData(soleTabDragType(options.groupId), key);
  dataTransfer.effectAllowed = 'move';
}

export function isPaneDropEvent(dataTransfer: {
  readonly types: ArrayLike<string>;
}): boolean {
  const types = new Set(Array.from(dataTransfer.types));
  if (types.has(TREE_DIR_DRAG_TYPE)) return false;
  return types.has(EDITOR_TAB_DRAG_TYPE) || types.has(FILE_DRAG_TYPE);
}

export function readPaneDropPath(dataTransfer: DragDataReader): string {
  return (
    dataTransfer.getData(EDITOR_TAB_DRAG_TYPE) ||
    dataTransfer.getData(FILE_DRAG_TYPE)
  );
}

export function insertSplit(
  layout: LayoutNode,
  targetId: GroupId,
  newGroupId: GroupId,
  placement: SplitPlacement,
  splitId: string,
  ratio = 0.5,
): LayoutNode {
  if (layout.type === 'group') {
    if (layout.groupId !== targetId) return layout;
    const newGroup: LayoutNode = { type: 'group', groupId: newGroupId };
    return {
      type: 'split',
      id: splitId,
      direction: placement.direction,
      ratio,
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
    ratio,
  );
  if (first !== layout.first) return { ...layout, first };
  const second = insertSplit(
    layout.second,
    targetId,
    newGroupId,
    placement,
    splitId,
    ratio,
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

const EDGE_ENTER = 0.22;
const EDGE_EXIT = 0.3;
const DIRECTION_BIAS = 0.04;

export type DropPlacementKey = 'center' | 'left' | 'right' | 'top' | 'bottom';

export function dropPlacementKey(
  placement: SplitPlacement | null,
): DropPlacementKey {
  if (!placement) return 'center';
  if (placement.direction === 'vertical')
    return placement.after ? 'right' : 'left';
  return placement.after ? 'bottom' : 'top';
}

function placementForEdge(
  edge: Exclude<DropPlacementKey, 'center'>,
): SplitPlacement {
  if (edge === 'left') return { direction: 'vertical', after: false };
  if (edge === 'right') return { direction: 'vertical', after: true };
  if (edge === 'top') return { direction: 'horizontal', after: false };
  return { direction: 'horizontal', after: true };
}

export function splitPlacementFor(
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  clientX: number,
  clientY: number,
  canSplit: boolean,
  previous: SplitPlacement | null = null,
): SplitPlacement | null {
  if (!canSplit || bounds.width <= 0 || bounds.height <= 0) return null;
  const x = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
  const y = Math.min(1, Math.max(0, (clientY - bounds.top) / bounds.height));
  const distances: Record<Exclude<DropPlacementKey, 'center'>, number> = {
    left: x,
    right: 1 - x,
    top: y,
    bottom: 1 - y,
  };
  const threshold = previous ? EDGE_EXIT : EDGE_ENTER;
  const previousEdge = dropPlacementKey(previous);
  const biased = { ...distances };
  if (previousEdge !== 'center') biased[previousEdge] -= DIRECTION_BIAS;
  const edge = (Object.keys(biased) as Exclude<DropPlacementKey, 'center'>[])
    .sort((a, b) => biased[a] - biased[b])[0];
  if (distances[edge] > threshold) return null;
  return placementForEdge(edge);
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
