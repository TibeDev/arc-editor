import { lazy, Suspense, useRef, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { Button, IconButton, useAnchoredPopover } from "../../ui";
import type { IssueChatSeed } from "../../lib/agents/types";
import type { PreviewBrowserTab, PreviewTab } from "../../components/Browser/types";
import { GITHUB_TAB_KEY, ISSUES_TAB_KEY, PLUGIN_TAB_KEY, PREVIEW_PREFIX, TERMINAL_PREFIX } from "../constants";
import { tabLabel } from "../tabs";
import { EditorTabStrip } from "../EditorArea/EditorPane/EditorTabStrip";
import type { EditorTabItem } from "../EditorArea/EditorPane/EditorTabStrip";
import { TabIcon } from "../EditorArea/EditorPane/TabIcon";
import useMenuKeyboard from "../../components/agents/common/useMenuKeyboard";

const Browser = lazy(() => import("../../components/Browser/Browser"));
const GithubPanel = lazy(() => import("../../components/GithubPanel/GithubPanel"));
const IssuesPanel = lazy(() =>
  import("../../components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace").then((module) => ({
    default: module.DesktopIssuesPanel,
  })),
);
const PluginsPanel = lazy(() =>
  import("../EditorArea/EditorPane/TabPanels").then((module) => ({
    default: module.PluginTab,
  })),
);
const AgentsPanelTerminal = lazy(() => import("./AgentsPanelTerminal"));

const PANEL_PREVIEW_KEY = `${PREVIEW_PREFIX}agents-side-panel`;
const PANEL_TERMINAL_KEY = `${TERMINAL_PREFIX}agents-side-panel`;

const PANEL_TABS = [
  { id: "preview", key: PANEL_PREVIEW_KEY },
  { id: "git", key: GITHUB_TAB_KEY },
  { id: "issues", key: ISSUES_TAB_KEY },
  { id: "plugins", key: PLUGIN_TAB_KEY },
  { id: "terminal", key: PANEL_TERMINAL_KEY },
] as const;

type PanelTabId = (typeof PANEL_TABS)[number]["id"];

let previewTabCounter = 0;
const createBrowserTab = (url = ""): PreviewBrowserTab => ({
  id: `agents-panel-preview-${Date.now()}-${++previewTabCounter}`,
  url,
  title: "",
});
const createPreviewState = (): PreviewTab => {
  const tab = createBrowserTab();
  return { key: PANEL_PREVIEW_KEY, tabs: [tab], activeId: tab.id };
};

export default function AgentsSidePanel({
  workspace,
  onClose,
  onStartChat,
  initialTab,
  onCloseTerminal,
}: {
  workspace: string;
  onClose: () => void;
  onStartChat: (seed: IssueChatSeed) => void;
  initialTab?: "terminal";
  onCloseTerminal?: () => void;
}) {
  const [tabs, setTabs] = useState<string[]>(() =>
    initialTab === "terminal" ? [PANEL_TERMINAL_KEY] : [],
  );
  const [activeKey, setActiveKey] = useState<string | null>(() =>
    initialTab === "terminal" ? PANEL_TERMINAL_KEY : null,
  );
  const [preview, setPreview] = useState<PreviewTab | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const menuRootRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const menu = useMenuKeyboard({
    open: addOpen,
    onClose: () => setAddOpen(false),
    rootRef: menuRootRef,
    triggerRef: addButtonRef,
  });
  useAnchoredPopover({
    active: addOpen,
    popoverRef: menu.menuRef,
    anchorRef: addButtonRef,
    placement: "bottom-end",
    offset: 4,
  });

  const updatePreviewTab = (
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => {
    setPreview((current) =>
      current
        ? {
            ...current,
            tabs: current.tabs.map((item) =>
              item.id === tabId ? { ...item, ...patch } : item,
            ),
          }
        : current,
    );
  };
  const addPreviewTab = (url = "") => {
    const next = createBrowserTab(url);
    setPreview((current) =>
      current
        ? { ...current, tabs: [...current.tabs, next], activeId: next.id }
        : current,
    );
  };
  const closePreviewTab = (tabId: string) => {
    setPreview((current) => {
      if (!current || current.tabs.length <= 1) return current;
      const index = current.tabs.findIndex((item) => item.id === tabId);
      const nextTabs = current.tabs.filter((item) => item.id !== tabId);
      const activeId =
        current.activeId === tabId
          ? (nextTabs[Math.max(0, index - 1)] ?? nextTabs[0]).id
          : current.activeId;
      return { ...current, tabs: nextTabs, activeId };
    });
  };
  const activatePreviewTab = (tabId: string) => {
    setPreview((current) => (current ? { ...current, activeId: tabId } : current));
  };

  const openPanelTab = (id: PanelTabId) => {
    const key = PANEL_TABS.find((item) => item.id === id)?.key;
    if (!key) return;
    if (id === "preview" && !preview) setPreview(createPreviewState());
    setTabs((current) => (current.includes(key) ? current : [...current, key]));
    setActiveKey(key);
    setAddOpen(false);
  };

  const closePanelTab = (key: string) => {
    const index = tabs.indexOf(key);
    if (index === -1) return;
    const next = tabs.filter((item) => item !== key);
    setTabs(next);
    if (activeKey === key) {
      setActiveKey(next[Math.max(0, index - 1)] ?? null);
    }
    if (key === PANEL_PREVIEW_KEY) setPreview(null);
    if (key === PANEL_TERMINAL_KEY) onCloseTerminal?.();
  };

  const activePreviewBrowserTab = preview
    ? (preview.tabs.find((entry) => entry.id === preview.activeId) ?? preview.tabs[0])
    : undefined;
  const stripItems: EditorTabItem[] = tabs.map((key) => ({
    key,
    label: tabLabel({
      key,
      previewTitle:
        key === PANEL_PREVIEW_KEY
          ? activePreviewBrowserTab?.title || activePreviewBrowserTab?.url
          : undefined,
    }),
    active: key === activeKey,
  }));
  const activeTab = PANEL_TABS.find((item) => item.key === activeKey);

  return (
    <section
      className="agents-side-panel relative flex-1 min-w-0 min-h-0 flex flex-col bg-app-canvas overflow-hidden"
      aria-label="Agents panel"
    >
      {tabs.length > 0 ? (
        <EditorTabStrip
          ariaLabel="Panel tabs"
          idPrefix="agents-panel-tab"
          items={stripItems}
          onSelect={setActiveKey}
          onClose={closePanelTab}
          trailing={
            <div className="flex items-center gap-xs flex-none px-xs">
              <div className="relative flex items-center" ref={menuRootRef}>
                <IconButton
                  ref={addButtonRef}
                  label="Open tab"
                  aria-haspopup="menu"
                  aria-expanded={addOpen}
                  onClick={() => setAddOpen((value) => !value)}
                >
                  <Plus size={15} />
                </IconButton>
                {addOpen ? (
                  <div
                    ref={menu.menuRef}
                    popover="manual"
                    className="ui-menu absolute right-0 top-full z-popover flex flex-col gap-0.5 w-[calc(var(--space-xs)*45)] min-w-0!"
                    role="menu"
                    aria-label="Open tab"
                    tabIndex={-1}
                    onKeyDown={menu.onMenuKeyDown}
                  >
                    {PANEL_TABS.map((item) => {
                      const open = tabs.includes(item.key);
                      return (
                        <Button
                          key={item.id}
                          variant="ghost"
                          size="sm"
                          role="menuitem"
                          className="ui-menu-item min-w-0 max-w-none text-md"
                          onClick={() => {
                            openPanelTab(item.id);
                            menu.closeAndRestore();
                          }}
                        >
                          <TabIcon tabKey={item.key} />
                          <span className="flex-1 text-left">{tabLabel({ key: item.key })}</span>
                          {open ? <Check size={14} className="text-app-muted" /> : null}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          }
          end={
            <div className="flex items-center flex-none px-xs">
              <IconButton label="Close panel" onClick={onClose}>
                <X size={14} />
              </IconButton>
            </div>
          }
        />
      ) : (
        <div className="relative flex-1 min-h-0 flex items-center justify-center p-xl">
          <IconButton label="Close panel" className="absolute top-xs right-sm" onClick={onClose}>
            <X size={14} />
          </IconButton>
          <div className="w-[calc(var(--space-3xl)*11)] max-w-full grid gap-xs">
            <div className="pb-xs text-center text-app-secondary text-md font-medium">Open in panel</div>
            {PANEL_TABS.map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                size="md"
                className="w-full justify-start"
                onClick={() => openPanelTab(item.id)}
              >
                <TabIcon tabKey={item.key} />
                {tabLabel({ key: item.key })}
              </Button>
            ))}
          </div>
        </div>
      )}
      {tabs.length > 0 ? (
        <div
          className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
          role="tabpanel"
          aria-label={`${activeTab ? tabLabel({ key: activeTab.key }) : "Panel"} tab`}
        >
          {tabs.map((key) =>
            key === PANEL_PREVIEW_KEY && preview ? (
              <div
                key={key}
                className={`flex-1 min-w-0 min-h-0 ${activeKey === key ? "flex" : "hidden"}`}
                aria-hidden={activeKey !== key}
              >
                <Suspense fallback={<div className="editor-empty flex-1" />}>
                  <Browser
                    tab={preview}
                    workspace={workspace}
                    active={activeKey === key}
                    focused={activeKey === key}
                    onChange={updatePreviewTab}
                    onAddTab={addPreviewTab}
                    onCloseTab={closePreviewTab}
                    onActivateTab={activatePreviewTab}
                    onClosePanel={() => closePanelTab(PANEL_PREVIEW_KEY)}
                  />
                </Suspense>
              </div>
            ) : null,
          )}
          {activeKey === GITHUB_TAB_KEY ? (
            <Suspense fallback={<div className="editor-empty flex-1" />}>
              <GithubPanel workspace={workspace} />
            </Suspense>
          ) : null}
          {activeKey === ISSUES_TAB_KEY ? (
            <Suspense fallback={<div className="editor-empty flex-1" />}>
              <IssuesPanel workspace={workspace} onStartChat={onStartChat} />
            </Suspense>
          ) : null}
          {activeKey === PLUGIN_TAB_KEY ? (
            <Suspense fallback={<div className="editor-empty flex-1" />}>
              <PluginsPanel />
            </Suspense>
          ) : null}
          {tabs.includes(PANEL_TERMINAL_KEY) ? (
            <div
              className={`flex-1 min-w-0 min-h-0 ${activeKey === PANEL_TERMINAL_KEY ? "flex" : "hidden"}`}
              aria-hidden={activeKey !== PANEL_TERMINAL_KEY}
            >
              <Suspense fallback={<div className="editor-empty flex-1" />}>
                <AgentsPanelTerminal
                  workspace={workspace}
                  active={activeKey === PANEL_TERMINAL_KEY}
                />
              </Suspense>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
