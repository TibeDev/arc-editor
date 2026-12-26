import { Button, IconButton } from "../../ui";
import { Globe, Plus, X } from "lucide-react";
import BrowserTabView from "./BrowserTabView";
import type { PreviewBrowserTab, PreviewTab } from "./types";

export type { PreviewBrowserTab, PreviewTab } from "./types";

type Props = {
  tab: PreviewTab;
  workspace: string;
  active: boolean;
  focused: boolean;
  obscured: boolean;
  appZoom: number;
  onChange: (
    tabId: string,
    patch: Partial<Pick<PreviewBrowserTab, "url" | "title">>,
  ) => void;
  onAddTab: (url?: string) => void;
  onCloseTab: (tabId: string) => void;
  onActivateTab: (tabId: string) => void;
  onClosePanel: () => void;
};


export default function Browser({
  tab,
  workspace,
  active,
  focused,
  obscured,
  appZoom,
  onChange,
  onAddTab,
  onCloseTab,
  onActivateTab,
  onClosePanel,
}: Props) {
  const activeTab =
    tab.tabs.find((browserTab) => browserTab.id === tab.activeId) ??
    tab.tabs[0];

  return (
    <div className="browser min-h-0 flex-1 flex flex-col bg-app-canvas">
      <div
        className="browser-tabs flex items-center gap-xs px-sm py-xs border-b border-app-border bg-app-surface overflow-x-auto flex-none"
        role="tablist"
        aria-label="Browser tabs"
      >
        {tab.tabs.map((browserTab) => {
          const selected = browserTab.id === tab.activeId;
          const title = browserTab.title.trim() || browserTab.url || "New tab";
          return (
            <div
              key={browserTab.id}
              className={`browser-tab flex items-center min-w-0 rounded-sm ${selected ? "active bg-app-hover" : ""}`}
            >
              <Button
                variant="ghost"
                size="sm"
                className="browser-tab-label max-w-[220px] min-w-0 justify-start overflow-hidden"
                role="tab"
                aria-selected={selected}
                onClick={() => onActivateTab(browserTab.id)}
              >
                <Globe size={14} />
                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{title}</span>
              </Button>
              <IconButton
                label="Close browser tab"
                size="sm"
                onClick={() =>
                  tab.tabs.length > 1
                    ? onCloseTab(browserTab.id)
                    : onClosePanel()
                }
              >
                <X size={14} />
              </IconButton>
            </div>
          );
        })}
        <IconButton
          label="New browser tab"
          size="sm"
          onClick={() => onAddTab()}
        >
          <Plus size={15} />
        </IconButton>
      </div>
      <div className="browser-bodies min-h-0 flex-1 flex">
        {activeTab &&
          tab.tabs.map((browserTab) => (
            <div
              key={browserTab.id}
              className={`browser-tab-host flex-1 min-h-0 ${
                browserTab.id === tab.activeId ? "active flex" : "hidden"
              }`}
              aria-hidden={browserTab.id !== tab.activeId}
            >
              <BrowserTabView
                panelKey={tab.key}
                browserTab={browserTab}
                workspace={workspace}
                active={active && browserTab.id === tab.activeId}
                focused={focused && browserTab.id === tab.activeId}
                obscured={obscured}
                appZoom={appZoom}
                onChange={(patch) => onChange(browserTab.id, patch)}
              />
            </div>
          ))}
      </div>
    </div>
  );
}
