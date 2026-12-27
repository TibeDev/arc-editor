import type { ReactNode } from "react";
import { Fragment, useEffect } from "react";
import type { PluginStatusItem } from "../../lib/pluginRuntime";
import { useAppStores, useEditor, usePreferences } from "../state/AppProviders";
import { SplitContainer } from "./SplitContainer";
import { EditorPane } from "./EditorPane/EditorPane";
import type { LayoutNode } from "../../lib/splitLayout";
import { toolbarDropTarget } from "../helpers";
import { perfMark } from "../../lib/perf";

export function EditorArea({
  pluginStatusItems,
  runPluginStatusItem,
  toolbarDrag,
  setToolbarDrag,
  orderedToolbarItems,
  dropToolbar,
}: {
  pluginStatusItems: PluginStatusItem[];
  runPluginStatusItem: (item: PluginStatusItem) => Promise<void>;
  toolbarDrag: {
    sourceId: string;
    targetId: string;
    after: boolean;
    group: boolean;
  } | null;
  setToolbarDrag: (
    update:
      | {
          sourceId: string;
          targetId: string;
          after: boolean;
          group: boolean;
        }
      | null
      | ((
          current: {
            sourceId: string;
            targetId: string;
            after: boolean;
            group: boolean;
          } | null,
        ) => {
          sourceId: string;
          targetId: string;
          after: boolean;
          group: boolean;
        } | null),
  ) => void;
  orderedToolbarItems: { key: string; node: ReactNode }[];
  dropToolbar: (
    sourceId: string,
    targetId: string,
    after: boolean,
    group: boolean,
  ) => void;
}) {
  const { editor } = useAppStores();
  useEffect(() => {
    perfMark("editor_first_render");
  }, []);
  const layout = useEditor((state) => state.layout);
  const smoothness = usePreferences((state) => state.settings.resizeSmoothness);
  const renderLayout = (node: LayoutNode): ReactNode => {
    if (node.type === "split") {
      return (
        <SplitContainer
          key={node.id}
          node={node}
          onResize={editor.resizeSplit}
          smoothness={smoothness}
          first={renderLayout(node.first)}
          second={renderLayout(node.second)}
        />
      );
    }
    return <EditorPane key={node.groupId} groupId={node.groupId} />;
  };
  return (
    <section className="editor-root min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden">
      <div className="editor-content min-w-0 min-h-0 flex-1 flex overflow-hidden">{renderLayout(layout)}</div>
      {pluginStatusItems.length > 0 && (
        <div className="plugin-status-bar">
          {pluginStatusItems
            .filter((item) => item.position !== "right")
            .map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => void runPluginStatusItem(item)}
              >
                {item.text}
              </button>
            ))}
          <span />
          {pluginStatusItems
            .filter((item) => item.position === "right")
            .map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => void runPluginStatusItem(item)}
              >
                {item.text}
              </button>
            ))}
        </div>
      )}
      <div
        className="editor-footer min-w-0 h-[28px] flex-none flex items-center gap-0.5 px-sm border-t border-app-border bg-app-surface"
        onDragOver={(event) => {
          if (!toolbarDrag) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const { targetId, after, group } = toolbarDropTarget(
            event.currentTarget,
            event.clientX,
            event.clientY,
          );
          setToolbarDrag((current) =>
            current &&
            (current.targetId !== targetId ||
              current.after !== after ||
              current.group !== group)
              ? { ...current, targetId, after, group }
              : current,
          );
        }}
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
            return;
          }
          setToolbarDrag((current) =>
            current ? { ...current, targetId: "" } : current,
          );
        }}
        onDrop={(event) => {
          event.preventDefault();
          const sourceId =
            event.dataTransfer.getData("text/plain") || toolbarDrag?.sourceId;
          const { targetId, after, group } = toolbarDropTarget(
            event.currentTarget,
            event.clientX,
            event.clientY,
          );
          if (sourceId && targetId) {
            dropToolbar(sourceId, targetId, after, group);
          }
          setToolbarDrag(null);
        }}
      >
        {orderedToolbarItems.map((item) => (
          <Fragment key={item.key}>{item.node}</Fragment>
        ))}
      </div>
    </section>
  );
}
