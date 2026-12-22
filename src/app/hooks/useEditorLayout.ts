import type * as Monaco from "monaco-editor";
import { useRef, useState } from "react";
import {
  insertSplit,
  pruneLayout,
  resizeLayout,
} from "../../lib/splitLayout";
import type {
  GroupId,
  LayoutNode,
  SplitPlacement,
} from "../../lib/splitLayout";
import type { EditorGroup } from "../types";

export function useEditorLayout({
  setSettingsOpen,
  setThemeMakerOpen,
  setMessage,
}: {
  setSettingsOpen: (open: boolean) => void;
  setThemeMakerOpen: (open: boolean) => void;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [groups, setGroups] = useState<EditorGroup[]>([
    { id: "group-1", activePath: "", tabs: [] },
  ]);
  const [layout, setLayout] = useState<LayoutNode>({
    type: "group",
    groupId: "group-1",
  });
  const [activeGroupId, setActiveGroupId] = useState<GroupId>("group-1");
  const editorViews = useRef(
    new Map<string, Map<GroupId, Monaco.editor.IStandaloneCodeEditor>>(),
  );
  const groupCounter = useRef(1);
  const splitCounter = useRef(0);

  const normalizeGroups = (
    nextGroups: EditorGroup[],
    preferredId?: GroupId,
  ) => {
    const populated = nextGroups.filter((group) => group.tabs.length > 0);
    const emptyFallback = nextGroups.find(
      (group) => group.id === preferredId,
    ) ??
      nextGroups.find((group) => group.id === activeGroupId) ??
      nextGroups[0] ?? {
        id: `group-${++groupCounter.current}`,
        activePath: "",
        tabs: [],
      };
    const kept = populated.length ? populated : [emptyFallback];
    const keptIds = new Set(kept.map((group) => group.id));
    setGroups(kept);
    setLayout(
      (current) =>
        pruneLayout(current, keptIds) ?? { type: "group", groupId: kept[0].id },
    );
    setActiveGroupId(
      preferredId && keptIds.has(preferredId)
        ? preferredId
        : keptIds.has(activeGroupId)
          ? activeGroupId
          : kept[0].id,
    );
  };

  const createSplitGroup = (
    targetId: GroupId,
    placement: SplitPlacement,
    ratio = 0.5,
  ) => {
    const newGroupId = `group-${++groupCounter.current}`;
    const splitId = `split-${++splitCounter.current}`;
    setGroups((current) =>
      current.some((group) => group.id === newGroupId)
        ? current
        : [...current, { id: newGroupId, activePath: "", tabs: [] }],
    );
    setLayout((current) =>
      insertSplit(current, targetId, newGroupId, placement, splitId, ratio),
    );
    setActiveGroupId(newGroupId);
    return newGroupId;
  };

  const setActiveTab = (groupId: GroupId, path: string) => {
    setGroups((current) =>
      current.map((group) =>
        group.id === groupId ? { ...group, activePath: path } : group,
      ),
    );
    setActiveGroupId(groupId);
  };

  const showTab = (key: string, groupId = activeGroupId) => {
    setGroups((current) =>
      current.map((group) =>
        group.id === groupId
          ? {
              ...group,
              activePath: key,
              tabs: group.tabs.includes(key)
                ? group.tabs
                : [...group.tabs, key],
            }
          : group,
      ),
    );
    setActiveGroupId(groupId);
    setSettingsOpen(false);
    setThemeMakerOpen(false);
    setMessage("");
  };

  const resizeSplit = (splitId: string, ratio: number) => {
    setLayout((current) => resizeLayout(current, splitId, ratio));
  };

  return {
    groups,
    setGroups,
    layout,
    setLayout,
    activeGroupId,
    setActiveGroupId,
    editorViews,
    normalizeGroups,
    createSplitGroup,
    setActiveTab,
    showTab,
    resizeSplit,
    groupCounter,
    splitCounter,
  };
}
