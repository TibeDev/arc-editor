export type ToolbarGroup = {
  id: string;
  label: string;
  items: string[];
  icon?: string;
};

export type ToolbarLayout = {
  version: 1;
  groups: ToolbarGroup[];
  order: string[];
};

export const TOOLBAR_GROUPS_KEY = "arc.toolbar-groups";
export const TOOLBAR_ORDER_KEY = "arc.toolbar-order";
const GROUP_PREFIX = "group:";
const RETIRED_TOOLBAR_IDS = new Set(["agents"]);

export const toolbarGroupKey = (id: string) => `${GROUP_PREFIX}${id}`;
export const isToolbarGroupKey = (key: string) =>
  key.startsWith(GROUP_PREFIX);
export const toolbarGroupIdFromKey = (key: string) =>
  key.slice(GROUP_PREFIX.length);
export const newToolbarGroupId = () => `g:${crypto.randomUUID()}`;

function readIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ];
}

function parseJson(raw: string | null) {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return value;
  } catch {
    return null;
  }
}

function normalizeToolbarLayout(layout: ToolbarLayout): ToolbarLayout {
  const groups: ToolbarGroup[] = [];
  const groupedItems = new Set<string>();
  for (const group of layout.groups) {
    if (typeof group.id !== "string" || !group.id) continue;
    if (groups.some((entry) => entry.id === group.id)) continue;
    const items = group.items.filter(
      (id) =>
        typeof id === "string" &&
        id.length > 0 &&
        !isToolbarGroupKey(id) &&
        !RETIRED_TOOLBAR_IDS.has(id) &&
        !groupedItems.has(id),
    );
    if (items.length === 0) continue;
    for (const id of items) groupedItems.add(id);
    const normalized: ToolbarGroup = {
      id: group.id,
      label: group.label.trim() || "Group",
      items,
    };
    if (typeof group.icon === "string" && group.icon.trim()) {
      normalized.icon = group.icon.trim();
    }
    groups.push(normalized);
  }

  let order = [
    ...new Set(
      layout.order.filter(
        (key): key is string =>
          typeof key === "string" &&
          key.length > 0 &&
          !RETIRED_TOOLBAR_IDS.has(key) &&
          !groupedItems.has(key),
      ),
    ),
  ].filter(
    (key) =>
      !isToolbarGroupKey(key) ||
      groups.some((group) => toolbarGroupKey(group.id) === key),
  );

  const keptGroups: ToolbarGroup[] = [];
  for (const group of groups) {
    if (group.items.length > 1) {
      keptGroups.push(group);
      continue;
    }
    const key = toolbarGroupKey(group.id);
    const index = order.indexOf(key);
    order = order.filter((entry) => entry !== key);
    order.splice(index < 0 ? order.length : index, 0, ...group.items);
  }
  for (const group of keptGroups) {
    const key = toolbarGroupKey(group.id);
    if (!order.includes(key)) order.push(key);
  }

  return { version: 1, groups: keptGroups, order };
}

export function parseToolbarLayout(
  raw: string | null,
  legacyOrder: string | null = null,
): ToolbarLayout {
  const stored = parseJson(raw);
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    const record = stored as Record<string, unknown>;
    if (Array.isArray(record.groups)) {
      const groups: ToolbarGroup[] = [];
      for (const value of record.groups) {
        if (!value || typeof value !== "object") continue;
        const group = value as Record<string, unknown>;
        if (typeof group.id !== "string" || !group.id) continue;
        if (isToolbarGroupKey(group.id)) continue;
        const parsed: ToolbarGroup = {
          id: group.id,
          label:
            typeof group.label === "string" && group.label.trim()
              ? group.label
              : "Group",
          items: readIds(group.items),
        };
        if (typeof group.icon === "string" && group.icon.trim()) {
          parsed.icon = group.icon.trim();
        }
        groups.push(parsed);
      }
      return normalizeToolbarLayout({
        version: 1,
        groups,
        order: readIds(record.order),
      });
    }
  }
  return normalizeToolbarLayout({
    version: 1,
    groups: [],
    order: readIds(parseJson(legacyOrder)),
  });
}

function removeItemFromGroups(
  groups: ToolbarGroup[],
  itemId: string,
): ToolbarGroup[] {
  return groups.map((group) =>
    group.items.includes(itemId)
      ? { ...group, items: group.items.filter((id) => id !== itemId) }
      : group,
  );
}

export function toolbarGroupForItem(
  layout: ToolbarLayout,
  itemId: string,
): ToolbarGroup | undefined {
  return layout.groups.find((group) => group.items.includes(itemId));
}

export function groupToolbarItem(
  layout: ToolbarLayout,
  sourceId: string,
  targetKey: string,
  options: { groupId: string; label?: string },
): ToolbarLayout {
  if (sourceId === targetKey || isToolbarGroupKey(sourceId)) return layout;
  const groups = removeItemFromGroups(layout.groups, sourceId);
  const order = layout.order.filter((key) => key !== sourceId);

  const targetGroup = isToolbarGroupKey(targetKey)
    ? groups.find((group) => toolbarGroupKey(group.id) === targetKey)
    : groups.find((group) => group.items.includes(targetKey));
  if (targetGroup) {
    return normalizeToolbarLayout({
      ...layout,
      order,
      groups: groups.map((group) =>
        group.id === targetGroup.id
          ? { ...group, items: [...group.items, sourceId] }
          : group,
      ),
    });
  }

  const targetIndex = order.indexOf(targetKey);
  const insertAt =
    targetIndex < 0
      ? order.length
      : order
          .slice(0, targetIndex)
          .filter((key) => key !== sourceId).length;
  const nextOrder = [...order];
  nextOrder.splice(insertAt, 0, toolbarGroupKey(options.groupId));
  return normalizeToolbarLayout({
    ...layout,
    order: nextOrder,
    groups: [
      ...groups,
      {
        id: options.groupId,
        label: options.label ?? "Group",
        items: [targetKey, sourceId],
      },
    ],
  });
}

export function ungroupToolbarItem(
  layout: ToolbarLayout,
  itemId: string,
): ToolbarLayout {
  const group = toolbarGroupForItem(layout, itemId);
  if (!group) return layout;
  const key = toolbarGroupKey(group.id);
  const order = [...layout.order];
  const groupIndex = order.indexOf(key);
  order.splice(groupIndex < 0 ? order.length : groupIndex + 1, 0, itemId);
  return normalizeToolbarLayout({
    ...layout,
    order,
    groups: removeItemFromGroups(layout.groups, itemId),
  });
}

export function removeToolbarGroup(
  layout: ToolbarLayout,
  groupId: string,
): ToolbarLayout {
  const group = layout.groups.find((entry) => entry.id === groupId);
  if (!group) return layout;
  const key = toolbarGroupKey(groupId);
  const index = layout.order.indexOf(key);
  const order = layout.order.filter((entry) => entry !== key);
  order.splice(index < 0 ? order.length : index, 0, ...group.items);
  return normalizeToolbarLayout({
    ...layout,
    order,
    groups: layout.groups.filter((entry) => entry.id !== groupId),
  });
}

export function renameToolbarGroup(
  layout: ToolbarLayout,
  groupId: string,
  label: string,
): ToolbarLayout {
  const trimmed = label.trim();
  if (!trimmed) return layout;
  return {
    ...layout,
    groups: layout.groups.map((group) =>
      group.id === groupId ? { ...group, label: trimmed } : group,
    ),
  };
}

export function setToolbarGroupIcon(
  layout: ToolbarLayout,
  groupId: string,
  icon: string,
): ToolbarLayout {
  const trimmed = icon.trim();
  if (!trimmed) return layout;
  return {
    ...layout,
    groups: layout.groups.map((group) =>
      group.id === groupId ? { ...group, icon: trimmed } : group,
    ),
  };
}

export function moveToolbarEntry(
  layout: ToolbarLayout,
  sourceKey: string,
  targetKey: string,
  after: boolean,
): ToolbarLayout {
  if (sourceKey === targetKey) return layout;
  const order = [...layout.order];
  if (!order.includes(sourceKey)) order.push(sourceKey);
  if (!order.includes(targetKey)) order.push(targetKey);
  const from = order.indexOf(sourceKey);
  order.splice(from, 1);
  const targetIndex = order.indexOf(targetKey);
  order.splice(targetIndex + (after ? 1 : 0), 0, sourceKey);
  return normalizeToolbarLayout({ ...layout, order });
}
