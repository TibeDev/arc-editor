import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react';
import type { Components } from "react-markdown";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, BookOpen, Check, Download, ExternalLink, Eye, EyeOff, FolderOpen, Palette, Plug, Puzzle, RefreshCw, Search, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { join } from "@tauri-apps/api/path";
import { readFile } from "@tauri-apps/plugin-fs";
import pluginApiMarkdown from "../../../docs/PLUGIN_API.md?raw";
import type {
  InstalledPlugin,
  PluginManifest,
  PluginPanelContribution,
  PluginToolbarAction,
} from "../../lib/pluginRuntime";
import type { ThemeDefinition } from "../../lib/settings";
import { compareVersions, fetchPluginIcon, fetchRegistryIndex, fetchThemeSwatches, toDataUrl } from '../../lib/marketplace';
import { openFolder } from "../../lib/openFolder";
import type { MarketplaceEntry, MarketplaceIndex, ThemeSwatches } from '../../lib/marketplace';
import { Button, EmptyState, IconButton, Input, ViewSwitch } from "../../ui";
import { showArcDialog } from "../../lib/dialog";
import { rovingIndex } from "../../lib/a11y";
import MarketplaceDetail from "./MarketplaceDetail/MarketplaceDetail";
import type { MarketplaceInstallState } from "./MarketplaceDetail/MarketplaceDetail";

const DOCS_PRE = "overflow-auto mx-0 my-[calc(var(--space-lg)_+_2px)] p-xl border border-app-border rounded-sm bg-app-canvas text-app-text font-code text-sm leading-[calc(var(--leading-normal)_+_0.2)] tab-2 [&>code]:p-0 [&>code]:border-0 [&>code]:rounded-none [&>code]:bg-transparent [&>code]:text-inherit [&>code]:font-code [&>code]:text-sm [&>code]:leading-[calc(var(--leading-normal)_+_0.2)] [&>code]:whitespace-pre";
const DOCS_INLINE_CODE = "px-xs py-0.5 border border-app-border rounded-xs bg-app-surface text-app-secondary font-code text-sm leading-[calc(var(--leading-normal)_+_0.1)]";
const DOCS_LIST = "mx-0 my-[calc(var(--space-sm)_+_2px)] text-app-secondary";
const DOCS_TH = "p-sm border border-app-border bg-app-surface text-left align-top text-app-text font-medium";
const DOCS_TD = "p-sm border border-app-border text-left align-top text-app-secondary";
const MD_TABLE = "block w-full overflow-x-auto border-collapse";

const DOCS_COMPONENTS: Components = {
  h1: ({ children }) => <h1 className="text-app-text font-medium leading-tight mt-0 mx-0 mb-[calc(var(--font-4xl)*0.55)] pb-lg border-b border-app-border text-4xl">{children}</h1>,
  h2: ({ children }) => <h2 className="text-app-text font-medium leading-tight mt-[calc(var(--font-2xl)*1.6)] mx-0 mb-[calc(var(--font-2xl)*0.55)] pb-sm border-b border-app-border text-2xl">{children}</h2>,
  h3: ({ children }) => <h3 className="text-app-text font-medium leading-tight mt-[calc(var(--font-xl)*1.6)] mx-0 mb-[calc(var(--font-xl)*0.55)] text-xl">{children}</h3>,
  h4: ({ children }) => <h4 className="text-app-text font-medium leading-tight mt-[calc(var(--font-lg)*1.6)] mx-0 mb-[calc(var(--font-lg)*0.55)] text-lg">{children}</h4>,
  p: ({ children }) => <p className={DOCS_LIST}>{children}</p>,
  ul: ({ children }) => <ul className={DOCS_LIST}>{children}</ul>,
  ol: ({ children }) => <ol className={DOCS_LIST}>{children}</ol>,
  li: ({ children }) => <li className="pl-xs not-first:mt-xs">{children}</li>,
  strong: ({ children }) => <strong className="text-app-text font-medium">{children}</strong>,
  a: ({ href, title, children }) => <a href={href} title={title} className="text-app-accent underline-offset-3">{children}</a>,
  code: ({ className, children }) => <code className={[DOCS_INLINE_CODE, className].filter(Boolean).join(" ")}>{children}</code>,
  pre: ({ children }) => <pre className={DOCS_PRE}>{children}</pre>,
  blockquote: ({ children }) => <blockquote className="mx-0 my-[calc(var(--space-lg)_+_2px)] py-0.5 pl-xl pr-0 border-l border-app-border text-app-secondary">{children}</blockquote>,
  table: ({ children }) => <table className={MD_TABLE}>{children}</table>,
  th: ({ children }) => <th className={DOCS_TH}>{children}</th>,
  td: ({ children }) => <td className={DOCS_TD}>{children}</td>,
  hr: () => <hr className="h-px mx-0 my-2xl border-0 bg-app-border" />,
};

const PluginDocs = lazy(async () => {
  const [{ default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: () => (
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={DOCS_COMPONENTS}>{pluginApiMarkdown}</ReactMarkdown>
    ),
  };
});

const CARD_VIEW_CLASSES = {
  list: "min-h-[calc(var(--space-3xl)*2_+_var(--space-xl))] items-center gap-lg max-600:gap-sm",
  grid: "items-start flex-col gap-sm min-h-[calc(var(--space-3xl)*6_+_var(--space-sm))] h-full overflow-hidden",
} as const;
const CARD_LIST_VIEW_CLASSES = {
  list: "auto-rows-[minmax(calc(var(--space-3xl)*2_+_var(--space-xl)),auto)]",
  grid: "grid-cols-[repeat(auto-fill,minmax(calc(var(--space-3xl)*8_+_var(--space-xs)),1fr))] auto-rows-auto",
} as const;
const CARD_BASE = "plugin-card m-0 p-lg flex border border-app-border-subtle rounded-md bg-app-raised hover:border-app-border hover:bg-[color-mix(in_srgb,var(--app-raised)_78%,var(--app-hover))] max-600:p-sm";
const HEADER_CLASS = "plugin-header h-auto min-h-[calc(var(--space-3xl)_+_var(--space-xl))] flex-none flex items-center justify-between gap-lg px-xl border-b border-app-border-subtle bg-app-surface max-760:px-lg max-760:py-sm";
const HEADER_ACTIONS_CLASS = "plugin-header-actions flex flex-nowrap items-center justify-end gap-sm min-w-0 max-760:gap-xs";
const HEADER_BUTTON_CLASS = "max-760:p-sm max-760:text-xs";
const SIDEBAR_CLASS = "plugin-sidebar flex-none w-[calc(var(--space-3xl)*7_+_var(--space-xs))] min-h-0 overflow-y-auto p-lg flex flex-col gap-xl border-r border-app-border-subtle bg-[color-mix(in_srgb,var(--app-raised)_30%,transparent)] max-760:w-[calc(var(--space-3xl)*6_+_var(--space-xs))] max-760:p-sm max-760:gap-lg max-600:w-full max-600:flex-row max-600:flex-wrap max-600:items-start max-600:gap-lg max-600:border-r-0 max-600:border-b max-600:px-lg max-600:py-sm";
const SIDEBAR_GROUP_CLASS = "plugin-sidebar-group min-w-0 flex flex-col gap-sm max-600:flex-[1_1_calc(var(--space-3xl)*4_+_var(--space-lg))]";
const CONTENT_CLASS = "plugin-content min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden px-2xl pt-xl pb-0 max-760:px-lg max-760:pt-lg max-600:px-sm";
const TAB_PANEL_CLASS = "min-h-0 flex-1 flex flex-col overflow-hidden";
const SECTION_HEADING_CLASS = "plugin-section-heading flex-none mb-lg flex flex-wrap items-center gap-sm";
const SECTION_COUNT_CLASS = "min-w-[calc(var(--space-xl)_+_2px)] px-xs py-0.5 rounded-xl bg-app-hover text-app-secondary text-xs text-center";
const SECTION_TOOLS_CLASS = "plugin-section-tools flex flex-wrap items-center gap-sm ml-auto min-w-0";
const SEARCH_CLASS = "plugin-search flex items-center gap-sm h-control-sm px-sm border border-app-border rounded-md bg-app-input text-app-muted transition-colors duration-(--duration-fast) ease-standard focus-within:border-app-focus-ring focus-within:outline-1 focus-within:outline-app-focus-ring focus-within:outline-offset-0";
const SEARCH_INPUT_CLASS = "w-[calc(var(--space-3xl)*6_+_var(--space-2xl)_+_var(--space-xs))]! max-760:w-[calc(var(--space-3xl)*5)]! max-600:w-[calc(var(--space-3xl)*4_+_var(--space-lg))]! min-w-0 h-full p-0! border-0 rounded-none! outline-0! bg-transparent shadow-none text-app-text font-ui text-sm placeholder:text-app-muted";
const FEEDBACK_BASE = "plugin-feedback w-auto mx-xl mt-lg mb-0 px-lg py-sm border border-app-border-subtle rounded-sm bg-app-raised text-app-secondary leading-normal wrap-anywhere";
const FEEDBACK_ERROR = "error bg-[color-mix(in_srgb,var(--app-error)_16%,var(--app-surface))]! text-[color-mix(in_srgb,var(--app-error)_55%,var(--app-text))]!";
const FEEDBACK_STALE = "plugin-marketplace-stale bg-[color-mix(in_srgb,var(--app-text)_8%,var(--app-surface))]! text-app-muted!";
const FEEDBACK_ACTIONS = "flex items-center justify-between gap-sm";
const META_CLASS = "plugin-marketplace-meta flex flex-wrap items-center gap-sm";
const TAG_CLASS = "plugin-tag px-sm py-px rounded-xl bg-[color-mix(in_srgb,var(--app-text)_8%,var(--app-surface))] text-app-muted text-xs";
const CARD_ACTIONS_BASE = "plugin-card-actions flex items-center gap-sm flex-none whitespace-nowrap max-600:flex-wrap max-600:justify-end";
const CARD_ACTIONS_GRID = "w-full justify-end mt-auto";
const CARD_DETAILS_BASE = "plugin-card-details min-w-0 flex-1 grid gap-xs";
const CARD_TITLE_CLASS = "plugin-card-title flex items-center gap-sm min-w-0";
const CARD_OPEN_CLASS = "plugin-card-open min-w-0 [&.plugin-card-open]:min-h-0 h-auto p-0! gap-0! border-0 rounded-xs bg-transparent text-app-text [&.plugin-card-open]:text-md font-medium leading-tight justify-start text-left [&_.ui-button-content]:block [&_.ui-button-content]:max-w-full [&_.ui-button-content]:overflow-hidden [&_.ui-button-content]:text-ellipsis [&_.ui-button-content]:whitespace-nowrap enabled:hover:bg-transparent [&.plugin-card-open]:enabled:hover:text-app-accent [&.plugin-card-open]:enabled:active:bg-transparent [&.plugin-card-open]:enabled:active:text-app-text after:content-[''] after:absolute after:inset-0 after:rounded-md focus-visible:outline-none! focus-visible:after:outline-1 focus-visible:after:outline-app-focus-ring focus-visible:after:-outline-offset-1";
const PLUGIN_TOGGLE_COMMON = "plugin-toggle-button flex-none min-w-[calc(var(--space-3xl)*2_+_2px)] min-h-control-sm h-control-sm px-sm py-0 border text-sm font-normal! whitespace-nowrap cursor-pointer [&.plugin-toggle-button]:rounded-md [&.plugin-toggle-button]:disabled:opacity-50";
const PLUGIN_TOGGLE_IDLE = "[&.plugin-toggle-button]:border-app-border [&.plugin-toggle-button]:bg-app-hover [&.plugin-toggle-button]:text-app-muted [&.plugin-toggle-button]:hover:border-app-border [&.plugin-toggle-button]:hover:bg-app-selected [&.plugin-toggle-button]:hover:text-app-text [&.plugin-toggle-button]:enabled:active:border-app-border [&.plugin-toggle-button]:enabled:active:bg-app-selected [&.plugin-toggle-button]:enabled:active:text-app-text";
const PLUGIN_TOGGLE_ENABLED = "enabled [&.plugin-toggle-button]:border-[color-mix(in_srgb,var(--app-text)_30%,var(--app-border))] [&.plugin-toggle-button]:bg-[color-mix(in_srgb,var(--app-selected)_70%,transparent)] [&.plugin-toggle-button]:text-app-text [&.plugin-toggle-button]:hover:border-[color-mix(in_srgb,var(--app-text)_30%,var(--app-border))] [&.plugin-toggle-button]:hover:bg-[color-mix(in_srgb,var(--app-selected)_70%,transparent)] [&.plugin-toggle-button]:hover:text-app-text [&.plugin-toggle-button]:enabled:active:border-[color-mix(in_srgb,var(--app-text)_30%,var(--app-border))] [&.plugin-toggle-button]:enabled:active:bg-[color-mix(in_srgb,var(--app-selected)_70%,transparent)] [&.plugin-toggle-button]:enabled:active:text-app-text";
const TAB_COMMON = "plugin-tab w-full min-h-control-md justify-start gap-xs px-sm py-0 border border-transparent rounded-sm bg-transparent font-ui text-md font-medium cursor-pointer [&.plugin-tab]:min-h-control-md [&.plugin-tab]:text-md [&.plugin-tab]:enabled:hover:bg-app-hover [&.plugin-tab]:enabled:hover:text-app-text [&.plugin-tab]:enabled:hover:active:bg-app-hover";
const TAB_IDLE = "text-app-muted [&.plugin-tab]:text-app-muted [&.plugin-tab]:enabled:active:bg-transparent";
const TAB_ACTIVE = "active [&.plugin-tab]:border-app-border-subtle [&.plugin-tab]:bg-app-selected [&.plugin-tab]:text-app-text [&.plugin-tab]:enabled:active:bg-app-selected";
const TYPE_TAB_COMMON = "plugin-type-tab w-full min-h-control-sm justify-between gap-xs px-sm py-0 border border-transparent rounded-sm bg-transparent font-ui text-md font-medium cursor-pointer [&.plugin-type-tab]:text-md [&.plugin-type-tab]:enabled:hover:bg-app-hover [&.plugin-type-tab]:enabled:hover:text-app-text [&.plugin-type-tab]:enabled:hover:active:bg-app-hover";
const TYPE_TAB_IDLE = "text-app-muted [&.plugin-type-tab]:text-app-muted [&.plugin-type-tab]:enabled:active:bg-transparent";
const TYPE_TAB_ACTIVE = "active [&.plugin-type-tab]:border-app-border-subtle [&.plugin-type-tab]:bg-app-selected [&.plugin-type-tab]:text-app-text [&.plugin-type-tab]:enabled:active:bg-app-selected";
const TYPE_TAB_LIST_CLASS = "plugin-type-tabs plugin-sidebar-tabs flex-none flex flex-col items-stretch gap-xs m-0 border-0";
const TABS_CLASS = "plugin-tabs flex flex-col items-stretch gap-xs m-0 border-0";
const TAG_FILTER_COMMON = "plugin-filter-button plugin-filter-tag min-h-control-sm px-xs py-0 border rounded-sm text-sm font-normal! whitespace-nowrap cursor-pointer";
const TAG_FILTER_IDLE = "border-transparent bg-transparent text-app-muted [&.plugin-filter-button]:text-app-muted [&.plugin-filter-button]:border-transparent [&.plugin-filter-button]:bg-transparent [&.plugin-filter-button]:hover:border-transparent [&.plugin-filter-button]:hover:bg-transparent [&.plugin-filter-button]:hover:text-app-text [&.plugin-filter-button]:enabled:active:border-transparent [&.plugin-filter-button]:enabled:active:bg-transparent [&.plugin-filter-button]:enabled:active:text-app-text";
const TAG_FILTER_ACTIVE = "active [&.plugin-filter-button]:border-app-border-subtle [&.plugin-filter-button]:bg-app-selected [&.plugin-filter-button]:text-app-text [&.plugin-filter-button]:hover:border-app-border-subtle [&.plugin-filter-button]:hover:bg-app-selected [&.plugin-filter-button]:hover:text-app-text [&.plugin-filter-button]:enabled:active:border-app-border-subtle [&.plugin-filter-button]:enabled:active:bg-app-selected [&.plugin-filter-button]:enabled:active:text-app-text";
const TAGS_WRAP_CLASS = "plugin-sidebar-tags flex flex-wrap gap-xs px-sm";
const SIDEBAR_ACTION_CLASS = "plugin-sidebar-action w-full min-h-control-sm justify-start gap-xs px-sm py-0 [&.plugin-sidebar-action]:text-md";
const EMPTY_STATE_CLASS = "col-span-full";
const SEARCH_ICON_CLASS = "flex-none";

function PluginIcon({ image, glyph, color, fallback }: { image?: string; glyph?: string; color?: string; fallback: ReactElement }) {
  return <div className="plugin-card-icon flex-none w-[calc(var(--space-3xl)_+_2px)] h-control-md grid place-items-center border border-transparent rounded-md text-app-secondary">{image ? <img src={image} alt="" className="w-full h-full object-contain rounded-sm" /> : glyph ? <span className="plugin-glyph font-glyph text-xl leading-none" aria-hidden="true" style={color ? { color } : undefined}>{glyph}</span> : fallback}</div>;
}

function handleTabKeyDown(
  event: ReactKeyboardEvent<HTMLButtonElement>,
  current: number,
  count: number,
  activate: (index: number) => void,
  ids: string[],
  orientation: "horizontal" | "vertical" = "vertical",
) {
  const next = rovingIndex(current, count, event.key, orientation);
  if (next === null) return;
  event.preventDefault();
  activate(next);
  window.requestAnimationFrame(() => document.getElementById(ids[next])?.focus());
}

function downloadApiGuide() {
  const url = URL.createObjectURL(new Blob([pluginApiMarkdown], { type: "text/markdown;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "arc-plugin-api.md";
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function PluginPanel({
  plugins,
  pluginDirectory,
  availableBuiltins,
  panels,
  toolbarActions,
  hiddenToolbarActionIds,
  onSetToolbarActionHidden,
  onInstallPlugin,
  onInstallBuiltin,
  onInstallMarketplace,
  onInstallTheme,
  installedThemeIds,
  themes,
  customThemeIds,
  selectedThemeId,
  onSelectTheme,
  onDeleteTheme,
  onTogglePlugin,
  onUninstallPlugin,
  onOpenPanel,
  onReloadPlugins,
  pluginsLoading,
}: {
  plugins: InstalledPlugin[];
  pluginDirectory: string;
  availableBuiltins: PluginManifest[];
  panels: PluginPanelContribution[];
  toolbarActions: PluginToolbarAction[];
  hiddenToolbarActionIds: string[];
  onSetToolbarActionHidden: (id: string, hidden: boolean) => void;
  onInstallPlugin: () => Promise<void>;
  onInstallBuiltin: (id: string) => Promise<void>;
  onInstallMarketplace: (entry: MarketplaceEntry) => Promise<unknown>;
  onInstallTheme: (entry: MarketplaceEntry) => Promise<unknown>;
  installedThemeIds: string[];
  themes: ThemeDefinition[];
  customThemeIds: Set<string>;
  selectedThemeId: string;
  onSelectTheme: (id: string) => void;
  onDeleteTheme: (id: string) => Promise<unknown>;
  onTogglePlugin: (id: string, enabled: boolean) => void;
  onUninstallPlugin: (id: string) => Promise<void>;
  onOpenPanel: (id: string) => void;
  onReloadPlugins: () => void;
  pluginsLoading: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showDocs, setShowDocs] = useState(false);
  const [tab, setTab] = useState<"installed" | "marketplace">("installed");
  const [search, setSearch] = useState("");
  const [marketplace, setMarketplace] = useState<MarketplaceIndex | null>(null);
  const [marketplaceStale, setMarketplaceStale] = useState(false);
  const [marketplaceSavedAt, setMarketplaceSavedAt] = useState<number>();
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);
  const [marketplaceError, setMarketplaceError] = useState("");
  const [marketplaceBusy, setMarketplaceBusy] = useState<string[]>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [themeSwatches, setThemeSwatches] = useState<Record<string, ThemeSwatches>>({});
  const [pluginIcons, setPluginIcons] = useState<Record<string, string>>({});
  const [installedType, setInstalledType] = useState<"plugin" | "theme">("plugin");
  const [marketplaceType, setMarketplaceType] = useState<"plugin" | "theme">("plugin");
  const [selectedMarketplaceId, setSelectedMarketplaceId] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const query = search.trim().toLowerCase();
  const matchesSearch = (fields: string[]) => !query || fields.some((field) => field.toLowerCase().includes(query));
  const matchesTag = (tags: string[] | undefined) =>
    tagFilter.length === 0 || (tags ?? []).some((tag) => tagFilter.some((selected) => selected.toLowerCase() === tag.toLowerCase()));
  const visiblePlugins = installedType === "plugin" ? plugins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleBuiltins = installedType === "plugin" ? availableBuiltins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleThemes = installedType === "theme" ? themes.filter((theme) => matchesSearch([theme.name, theme.id])) : [];
  const installedCounts = {
    plugin: plugins.length + availableBuiltins.length,
    theme: themes.length,
  };
  const builtinIds = new Set([...plugins.filter((plugin) => plugin.builtin).map((plugin) => plugin.id), ...availableBuiltins.map((plugin) => plugin.id)]);
  const marketplaceEntries = (marketplace?.plugins ?? []).filter((entry) => !builtinIds.has(entry.id));
  const marketplaceCounts = {
    plugin: marketplaceEntries.filter((entry) => entry.type === "plugin").length,
    theme: marketplaceEntries.filter((entry) => entry.type === "theme").length,
  };
  const visibleMarketplace = marketplaceEntries
    .filter((entry) => entry.type === marketplaceType)
    .filter((entry) => matchesTag(entry.tags))
    .filter((entry) => matchesSearch([entry.name, entry.description, entry.id, entry.author ?? "", ...(entry.tags ?? [])]));
  const selectedMarketplaceEntry = selectedMarketplaceId
    ? (marketplace?.plugins ?? []).find((entry) => entry.id === selectedMarketplaceId && entry.type === marketplaceType)
    : undefined;
  const installedTags = [...new Set([...plugins.flatMap((plugin) => plugin.tags ?? []), ...availableBuiltins.flatMap((plugin) => plugin.tags ?? [])])];
  const marketplaceTags = [...new Set(marketplaceEntries
    .filter((entry) => entry.type === marketplaceType)
    .flatMap((entry) => entry.tags ?? []))];
  const activeTags = tab === "installed" ? installedTags : marketplaceTags;
  const updatedLabel = marketplace?.generatedAt
    ? new Date(marketplace.generatedAt).toLocaleString()
    : marketplaceSavedAt
      ? new Date(marketplaceSavedAt).toLocaleString()
      : "";
  const [view, setView] = useState<"list" | "grid">(() => localStorage.getItem("arc.plugins-view") === "grid" ? "grid" : "list");
  const changeView = (next: "list" | "grid") => {
    setView(next);
    localStorage.setItem("arc.plugins-view", next);
  };

  const loadMarketplace = useCallback(async () => {
    setMarketplaceLoading(true);
    setMarketplaceError("");
    try {
      const result = await fetchRegistryIndex();
      setMarketplace(result.index);
      setMarketplaceStale(result.stale);
      setMarketplaceSavedAt(result.savedAt);
    } catch {
      setMarketplaceError("Couldn't load the marketplace. Check your connection and try again.");
    } finally {
      setMarketplaceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "marketplace") return;
    const timer = window.setTimeout(() => void loadMarketplace(), 0);
    return () => window.clearTimeout(timer);
  }, [tab, loadMarketplace]);

  useEffect(() => {
    if (!selectedMarketplaceId) return;
    const exists = (marketplace?.plugins ?? []).some(
      (entry) => entry.id === selectedMarketplaceId && entry.type === marketplaceType,
    );
    if (exists) return;
    const timer = window.setTimeout(() => setSelectedMarketplaceId(null), 0);
    return () => window.clearTimeout(timer);
  }, [marketplace, marketplaceType, selectedMarketplaceId]);

  useEffect(() => {
    if (!marketplace) return;
    let cancelled = false;
    for (const entry of marketplace.plugins) {
      if (!entry.icon || icons[entry.id]) continue;
      void fetchPluginIcon(entry).then((dataUrl) => {
        if (!cancelled && dataUrl) setIcons((current) => ({ ...current, [entry.id]: dataUrl }));
      }).catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [marketplace]);

  useEffect(() => {
    if (!marketplace) return;
    let cancelled = false;
    for (const entry of marketplace.plugins) {
      if (entry.type !== "theme" || themeSwatches[entry.id]) continue;
      void fetchThemeSwatches(entry).then((swatches) => {
        if (!cancelled && swatches) setThemeSwatches((current) => ({ ...current, [entry.id]: swatches }));
      }).catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [marketplace, themeSwatches]);

  useEffect(() => {
    if (!pluginDirectory) return;
    let cancelled = false;
    for (const plugin of plugins) {
      const icon = plugin.icon;
      if (!icon || pluginIcons[plugin.id]) continue;
      void (async () => {
        try {
          const bytes = await readFile(await join(pluginDirectory, plugin.id, icon));
          if (!cancelled) setPluginIcons((current) => ({ ...current, [plugin.id]: toDataUrl(bytes, icon) }));
        } catch {
          // Missing or unreadable icons fall back to the default glyph.
        }
      })();
    }
    return () => { cancelled = true; };
  }, [plugins, pluginDirectory]);

  const install = async () => {
    setBusy(true);
    setError("");
    try {
      await onInstallPlugin();
    } catch (error_) {
      setError(String(error_));
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async (plugin: InstalledPlugin) => {
    const choice = await showArcDialog({
      title: `Uninstall ${plugin.name}?`,
      message: "This removes the plugin and its files from Arc. Your workspace files stay unchanged.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Uninstall", value: "uninstall", danger: true },
      ],
    });
    if (choice !== "uninstall") return;
    setBusy(true);
    setError("");
    try {
      await onUninstallPlugin(plugin.id);
    } catch (error_) {
      setError(String(error_));
    } finally {
      setBusy(false);
    }
  };

  const removeTheme = async (id: string) => {
    const theme = themes.find((entry) => entry.id === id);
    const choice = await showArcDialog({
      title: `Delete ${theme?.name ?? "theme"}?`,
      message: "This removes the custom theme from Arc. It cannot be undone.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Delete", value: "delete", danger: true },
      ],
    });
    if (choice !== "delete") return;
    setBusy(true);
    setError("");
    try {
      await onDeleteTheme(id);
    } catch (error_) {
      setError(String(error_));
    } finally {
      setBusy(false);
    }
  };

  const installBuiltin = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await onInstallBuiltin(id);
    } catch (error_) {
      setError(String(error_));
    } finally {
      setBusy(false);
    }
  };

  const installMarketplace = async (entry: MarketplaceEntry) => {
    setMarketplaceBusy((current) => [...current, entry.id]);
    setError("");
    try {
      if (entry.type === "theme") await onInstallTheme(entry);
      else await onInstallMarketplace(entry);
    } catch (error_) {
      setError(String(error_));
    } finally {
      setMarketplaceBusy((current) => current.filter((id) => id !== entry.id));
    }
  };

  const marketplaceInstallState = (entry: MarketplaceEntry): MarketplaceInstallState => {
    if (entry.type === "theme") {
      return installedThemeIds.includes(entry.id) ? "installed" : "install";
    }
    const installedPlugin = plugins.find((plugin) => plugin.id === entry.id);
    if (!installedPlugin) return "install";
    return compareVersions(installedPlugin.version, entry.version) < 0 ? "update" : "installed";
  };

  const openMarketplacePage = async (entry: MarketplaceEntry) => {
    try {
      await openUrl(`https://arc-editor-psi.vercel.app/marketplace/item.html?id=${encodeURIComponent(entry.id)}`);
    } catch (error_) {
      setError(`Could not open marketplace page: ${String(error_)}`);
    }
  };

  const openExternalLink = async (url: string) => {
    try {
      await openUrl(url);
    } catch (error_) {
      setError(`Could not open link: ${String(error_)}`);
    }
  };

  const openPluginFolder = async () => {
    try {
      if (pluginDirectory) await openFolder(pluginDirectory);
    } catch (error_) {
      setError(`Could not open plugin folder: ${String(error_)}`);
    }
  };

  const openPluginFiles = async (pluginId: string) => {
    try {
      if (pluginDirectory) await openFolder(await join(pluginDirectory, pluginId));
    } catch (error_) {
      setError(`Could not open plugin files: ${String(error_)}`);
    }
  };

  const viewSwitch = <ViewSwitch value={view} onChange={changeView} />;
  const cardClass = [CARD_BASE, CARD_VIEW_CLASSES[view]].join(" ");
  const cardListClass = (empty: boolean) => ["plugin-card-list grid gap-sm flex-1 min-h-0 pb-3xl overflow-y-auto", CARD_LIST_VIEW_CLASSES[view], empty ? "place-content-center" : "content-start"].join(" ");
  const detailsClass = [CARD_DETAILS_BASE, view === "grid" ? "w-full" : ""].filter(Boolean).join(" ");
  const descriptionClass = (view === "grid"
    ? "overflow-hidden text-ellipsis line-clamp-2 whitespace-normal"
    : "overflow-hidden text-ellipsis whitespace-nowrap max-600:whitespace-normal") + " text-app-secondary text-sm";
  const actionsClass = [CARD_ACTIONS_BASE, view === "grid" ? CARD_ACTIONS_GRID : ""].filter(Boolean).join(" ");

  const searchField = (placeholder: string) => <label className={SEARCH_CLASS}><Search size={15} className={SEARCH_ICON_CLASS} /><Input className={SEARCH_INPUT_CLASS} value={search} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setSearch(event.target.value)} /></label>;

  const selectTab = (next: "installed" | "marketplace") => {
    setTab(next);
    setTagFilter([]);
    setSelectedMarketplaceId(null);
  };
  const selectMarketplaceType = (next: "plugin" | "theme") => {
    setMarketplaceType(next);
    setTagFilter([]);
    setSelectedMarketplaceId(null);
  };
  const clearFilters = () => {
    setSearch("");
    setTagFilter([]);
  };
  const activeType = tab === "installed" ? installedType : marketplaceType;
  const typeCounts = tab === "installed" ? installedCounts : marketplaceCounts;
  const selectType = (next: "plugin" | "theme") => {
    if (tab === "installed") {
      setInstalledType(next);
      setTagFilter([]);
    } else {
      selectMarketplaceType(next);
    }
  };
  const typeTabs = <div className={TYPE_TAB_LIST_CLASS} role="tablist" aria-label={tab === "installed" ? "Installed type" : "Marketplace type"} aria-orientation="vertical">
    {(["plugin", "theme"] as const).map((type, index) => {
      const active = activeType === type;
      return (
        <Button
          key={type}
          id={`plugin-type-tab-${type}`}
          role="tab"
          aria-selected={active}
          aria-controls={tab === "installed" ? "plugin-panel-installed" : "plugin-marketplace-panel"}
          tabIndex={active ? 0 : -1}
          variant="ghost"
          size="sm"
          className={[TYPE_TAB_COMMON, active ? TYPE_TAB_ACTIVE : TYPE_TAB_IDLE].join(" ")}
          onClick={() => selectType(type)}
          onKeyDown={(event) => handleTabKeyDown(
            event,
            index,
            2,
            (next) => selectType(next === 0 ? "plugin" : "theme"),
            ["plugin-type-tab-plugin", "plugin-type-tab-theme"],
            "vertical",
          )}
        >
          <span>{type === "plugin" ? "Plugins" : "Themes"}</span>
          <span className="plugin-type-count ml-auto px-xs rounded-pill bg-app-hover text-app-muted text-xs leading-normal">{typeCounts[type]}</span>
        </Button>
      );
    })}
  </div>;

  const sidebarTagFilters = activeTags.length > 0 ? <div className={SIDEBAR_GROUP_CLASS}>
    <span className="plugin-sidebar-label px-sm text-app-muted text-sm font-semibold">Tags</span>
    <div className={TAGS_WRAP_CLASS}>
      {activeTags.map((tag) => <Button
        key={tag}
        variant="ghost"
        size="sm"
        aria-pressed={tagFilter.includes(tag)}
        className={[TAG_FILTER_COMMON, tagFilter.includes(tag) ? TAG_FILTER_ACTIVE : TAG_FILTER_IDLE].join(" ")}
        onClick={() => setTagFilter((current) => current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag])}
      ><span className="mr-px opacity-60">#</span>{tag}</Button>)}
    </div>
  </div> : null;

  return <div className="plugin-panel min-w-0 min-h-0 flex-1 flex flex-col overflow-hidden bg-app-canvas text-app-text text-lg">
    <header className={HEADER_CLASS}>
      {showDocs ? <>
        <div className="plugin-heading min-w-0 flex items-center gap-sm"><BookOpen size={17} className="flex-none text-app-secondary" /><div className="min-w-0 grid gap-0.5"><strong className="text-lg font-medium whitespace-nowrap">Plugin API documentation</strong></div></div>
        <div className={HEADER_ACTIONS_CLASS}><Button className={HEADER_BUTTON_CLASS} variant="secondary" iconOnly aria-label="Download API guide" onClick={downloadApiGuide}><Download size={15} /></Button><Button className={HEADER_BUTTON_CLASS} variant="secondary" iconOnly aria-label="Back to plugins" onClick={() => setShowDocs(false)}><ArrowLeft size={15} /></Button></div>
      </> : <div className="plugin-heading min-w-0 flex items-center gap-sm"><Puzzle size={19} className="flex-none text-app-secondary" /><div className="min-w-0 grid gap-0.5"><strong className="text-lg font-medium whitespace-nowrap">Plugins</strong></div></div>}
    </header>

    {error && <div className={[FEEDBACK_BASE, FEEDBACK_ERROR].join(" ")}>{error}</div>}

    {showDocs ? <main className="plugin-docs-content min-w-0 min-h-0 flex-1 overflow-auto p-[clamp(var(--space-xl),4vw,calc(var(--space-3xl)_+_var(--space-xl)))] scrollbar-thin scrollbar-thumb-app-border scrollbar-track-transparent">
      <article className="plugin-docs-markdown w-full max-w-[calc(var(--space-3xl)*28_+_var(--space-xs))] mx-auto text-app-text text-lg leading-[calc(var(--leading-normal)_+_0.25)] wrap-anywhere"><Suspense fallback={null}><PluginDocs /></Suspense></article>
    </main> : <div className="plugin-layout flex-1 min-h-0 min-w-0 flex overflow-hidden max-600:flex-col">
      <aside className={SIDEBAR_CLASS} aria-label="Plugins navigation and filters">
        <div className={SIDEBAR_GROUP_CLASS}>
          <span className="plugin-sidebar-label px-sm text-app-muted text-sm font-semibold">Sections</span>
          <div className={TABS_CLASS} role="tablist" aria-label="Plugins sections" aria-orientation="vertical">
            {(["installed", "marketplace"] as const).map((value, index) => {
              const active = tab === value;
              return (
                <Button
                  key={value}
                  id={`plugin-tab-${value}`}
                  variant="ghost"
                  size="sm"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`plugin-panel-${value}`}
                  tabIndex={active ? 0 : -1}
                  className={[TAB_COMMON, active ? TAB_ACTIVE : TAB_IDLE].join(" ")}
                  onClick={() => selectTab(value)}
                  onKeyDown={(event) => handleTabKeyDown(
                    event,
                    index,
                    2,
                    (next) => selectTab(next === 0 ? "installed" : "marketplace"),
                    ["plugin-tab-installed", "plugin-tab-marketplace"],
                    "vertical",
                  )}
                >
                  {value === "installed" ? "Installed" : "Marketplace"}
                </Button>
              );
            })}
          </div>
        </div>
        <div className={SIDEBAR_GROUP_CLASS}>
          <span className="plugin-sidebar-label px-sm text-app-muted text-sm font-semibold">Type</span>
          {typeTabs}
        </div>
        {sidebarTagFilters}
        <div className={[SIDEBAR_GROUP_CLASS, "plugin-sidebar-actions mt-auto max-600:mt-0"].join(" ")}>
          <span className="plugin-sidebar-label px-sm text-app-muted text-sm font-semibold">Manage</span>
          <Button variant="secondary" size="sm" className={SIDEBAR_ACTION_CLASS} disabled={!pluginDirectory} onClick={() => void openPluginFolder()}>Open folder</Button>
          <Button variant="secondary" size="sm" className={SIDEBAR_ACTION_CLASS} onClick={() => setShowDocs(true)}>API docs</Button>
          <Button variant="primary" size="sm" className={SIDEBAR_ACTION_CLASS} disabled={busy} onClick={() => void install()}>Import plugin ZIP</Button>
        </div>
      </aside>
      <section className={[CONTENT_CLASS, view === "grid" ? "plugin-view-grid" : "plugin-view-list"].join(" ")}>
        {tab === "installed" ? <div id="plugin-panel-installed" role="tabpanel" aria-labelledby="plugin-tab-installed" className={TAB_PANEL_CLASS}>
          <div className={SECTION_HEADING_CLASS}>
            <h2 className="m-0 text-lg font-medium">Installed</h2><span className={SECTION_COUNT_CLASS}>{visiblePlugins.length + visibleBuiltins.length + visibleThemes.length}</span>
            <div className={SECTION_TOOLS_CLASS}>
              <Button variant="secondary" iconOnly aria-label="Refresh installed" disabled={pluginsLoading} onClick={onReloadPlugins}><RefreshCw size={14} className={pluginsLoading ? "ui-motion-spin" : ""} /></Button>
              {searchField("Search installed")}
              {viewSwitch}
            </div>
          </div>
          <div className={cardListClass(!(visiblePlugins.length || visibleBuiltins.length || visibleThemes.length))}>
          {visiblePlugins.length || visibleBuiltins.length || visibleThemes.length ? <>
            {visiblePlugins.map((plugin) => {
              const panel = panels.find((candidate) => candidate.pluginId === plugin.id);
              const pluginToolbarActions = toolbarActions.filter((action) => action.pluginId === plugin.id);
              const toolbarIconVisible = pluginToolbarActions.some((action) => !hiddenToolbarActionIds.includes(action.id));
              return <article className={cardClass} key={plugin.id}>
                <PluginIcon image={pluginIcons[plugin.id]} glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Puzzle size={16} />} />
                <div className={detailsClass}><strong className="flex items-center gap-sm text-md font-medium">{plugin.name}<small className="text-app-muted text-xs font-normal">{plugin.builtin ? "Built-in" : plugin.version}</small></strong><span className={descriptionClass}>{plugin.description || plugin.id}</span>
                  {plugin.tags?.length ? <div className={META_CLASS}>{plugin.tags.map((tag) => <span className={TAG_CLASS} key={tag}>{tag}</span>)}</div> : null}
                </div>
                <div className={actionsClass}>
                  {pluginToolbarActions.length > 0 && <IconButton label={toolbarIconVisible ? `Hide ${plugin.name} toolbar icon` : `Show ${plugin.name} toolbar icon`} onClick={() => pluginToolbarActions.forEach((action) => onSetToolbarActionHidden(action.id, toolbarIconVisible))}>{toolbarIconVisible ? <Eye size={14} /> : <EyeOff size={14} />}</IconButton>}
                  {panel && <IconButton label={`Open ${panel.title} panel`} onClick={() => onOpenPanel(panel.id)}><SquareArrowOutUpRight size={14} /></IconButton>}
                  <Button size="sm" variant="secondary" className={[PLUGIN_TOGGLE_COMMON, plugin.enabled ? PLUGIN_TOGGLE_ENABLED : PLUGIN_TOGGLE_IDLE].join(" ")} disabled={busy} onClick={() => onTogglePlugin(plugin.id, !plugin.enabled)}>{plugin.enabled ? "Enabled" : "Disabled"}</Button>
                  <IconButton label={`Open ${plugin.name} files`} disabled={!pluginDirectory || busy} onClick={() => void openPluginFiles(plugin.id)}><FolderOpen size={14} /></IconButton>
                  <IconButton label={`Uninstall ${plugin.name}`} className="plugin-uninstall shrink-0 grow-0 basis-control-sm" disabled={busy} onClick={() => void uninstall(plugin)}><Trash2 size={14} /></IconButton>
                </div>
              </article>;
            })}
            {visibleBuiltins.map((plugin) => <article className={cardClass} key={plugin.id}>
              <PluginIcon glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Plug size={16} />} />
              <div className={detailsClass}><strong className="flex items-center gap-sm text-md font-medium">{plugin.name}<small className="text-app-muted text-xs font-normal">Included</small></strong><span className={descriptionClass}>{plugin.description}</span>
                {plugin.tags?.length ? <div className={META_CLASS}>{plugin.tags.map((tag) => <span className={TAG_CLASS} key={tag}>{tag}</span>)}</div> : null}
              </div>
              <div className={actionsClass}><Button variant="secondary" size="sm" disabled={busy} onClick={() => void installBuiltin(plugin.id)}>Install</Button></div>
            </article>)}
            {visibleThemes.map((theme) => {
              const custom = customThemeIds.has(theme.id);
              const enabled = selectedThemeId === theme.id;
              return <article className={cardClass} key={`theme-${theme.id}`}>
                <PluginIcon fallback={<Palette size={16} />} />
                <div className={detailsClass}><strong className="flex items-center gap-sm text-md font-medium">{theme.name}<small className="text-app-muted text-xs font-normal">{custom ? "Theme" : "Built-in theme"}</small></strong><span className={descriptionClass}>Editor color theme</span>
                  <div className="theme-swatches" aria-hidden="true">{[theme.colors.background, theme.colors.keyword, theme.colors.string, theme.colors.function].map((color, index) => <i key={index} style={{ background: color }} />)}</div>
                </div>
                <div className={actionsClass}>
                  <Button size="sm" variant="secondary" className={[PLUGIN_TOGGLE_COMMON, enabled ? PLUGIN_TOGGLE_ENABLED : PLUGIN_TOGGLE_IDLE].join(" ")} disabled={busy} onClick={() => onSelectTheme(theme.id)}>{enabled ? "Enabled" : "Disabled"}</Button>
                  {custom && <IconButton label={`Delete ${theme.name}`} className="plugin-uninstall shrink-0 grow-0 basis-control-sm" disabled={busy} onClick={() => void removeTheme(theme.id)}><Trash2 size={14} /></IconButton>}
                </div>
              </article>;
            })}
          </> : <EmptyState
            compact
            className={EMPTY_STATE_CLASS}
            icon={<Search size={20} />}
            title={query || tagFilter.length ? "No entries match the current filters." : installedType === "theme" ? "No themes installed yet." : "Nothing installed yet."}
            description={query || tagFilter.length
              ? "Try a different search or clear the filters."
              : "Import a plugin ZIP or browse the marketplace to get started."}
            action={query || tagFilter.length
              ? <Button size="sm" onClick={clearFilters}>Clear filters</Button>
              : <Button size="sm" onClick={() => selectTab("marketplace")}>Browse marketplace</Button>}
          />}
          </div>
        </div> : <div id="plugin-panel-marketplace" role="tabpanel" aria-labelledby="plugin-tab-marketplace" className={TAB_PANEL_CLASS}>
          {!selectedMarketplaceEntry && <div className={SECTION_HEADING_CLASS}>
            <h2 className="m-0 text-lg font-medium">Marketplace</h2><span className={SECTION_COUNT_CLASS}>{visibleMarketplace.length}</span>
            <div className={SECTION_TOOLS_CLASS}>
              {updatedLabel && <small className="plugin-marketplace-updated text-app-muted text-xs whitespace-nowrap">{marketplaceStale ? "Cached" : "Updated"} {updatedLabel}</small>}
              <Button variant="secondary" iconOnly aria-label="Refresh marketplace" disabled={marketplaceLoading} onClick={() => void loadMarketplace()}><RefreshCw size={14} className={marketplaceLoading ? "ui-motion-spin" : ""} /></Button>
              {searchField("Search marketplace")}
              {viewSwitch}
            </div>
          </div>}
          {selectedMarketplaceEntry ? <div id="plugin-marketplace-panel" role="tabpanel" aria-labelledby={`plugin-type-tab-${marketplaceType}`} className={TAB_PANEL_CLASS}><MarketplaceDetail
            key={`${selectedMarketplaceEntry.id}:${selectedMarketplaceEntry.version}`}
            entry={selectedMarketplaceEntry}
            installState={marketplaceInstallState(selectedMarketplaceEntry)}
            installBusy={marketplaceBusy.includes(selectedMarketplaceEntry.id)}
            onInstall={() => void installMarketplace(selectedMarketplaceEntry)}
            onBack={() => setSelectedMarketplaceId(null)}
            onOpenUrl={(url) => void openExternalLink(url)}
          /></div> : <div id="plugin-marketplace-panel" role="tabpanel" aria-labelledby={`plugin-type-tab-${marketplaceType}`} className={TAB_PANEL_CLASS}>
            {marketplaceError && marketplace && <div className={[FEEDBACK_BASE, FEEDBACK_ERROR, FEEDBACK_ACTIONS].join(" ")} role="alert"><span>{marketplaceError}</span><Button size="sm" variant="secondary" onClick={() => void loadMarketplace()}>Retry</Button></div>}
            {marketplaceStale && <div className={[FEEDBACK_BASE, FEEDBACK_STALE].join(" ")}>Offline — showing the last cached marketplace index.</div>}
            {marketplaceLoading && !marketplace ? <EmptyState compact title="Loading marketplace…" /> : marketplaceError && !marketplace ? <EmptyState
              error
              icon={<Search size={20} />}
              title="Couldn't load the marketplace"
              description="Check your connection and try again."
              action={<Button size="sm" onClick={() => void loadMarketplace()}>Retry</Button>}
            /> : <div className={cardListClass(!visibleMarketplace.length)}>
              {visibleMarketplace.length ? visibleMarketplace.map((entry) => {
                const state = marketplaceInstallState(entry);
                const entryBusy = marketplaceBusy.includes(entry.id);
                return <article className={[cardClass, "plugin-marketplace-card relative"].join(" ")} key={`${entry.type}-${entry.id}`}>
                  <PluginIcon image={icons[entry.id]} glyph={entry.iconGlyph} color={entry.iconColor} fallback={entry.type === "theme" ? <Palette size={16} /> : <Puzzle size={16} />} />
                  <div className={detailsClass}>
                    <div className={CARD_TITLE_CLASS}>
                      <Button variant="ghost" size="sm" className={CARD_OPEN_CLASS} aria-label={`Open ${entry.name} details`} onClick={() => setSelectedMarketplaceId(entry.id)}>{entry.name}</Button>
                      <small className="text-app-muted text-xs font-normal whitespace-nowrap">{entry.type === "theme" ? "Theme" : "Plugin"} v{entry.version}</small>
                    </div>
                    <span className={descriptionClass}>{entry.description}</span>
                    {entry.type === "theme" && themeSwatches[entry.id] && <div className="theme-swatches" aria-hidden="true">{themeSwatches[entry.id].map((color, index) => <i key={index} style={{ background: color }} />)}</div>}
                    <div className={META_CLASS}>
                      {entry.author && <small className="text-app-muted text-xs font-normal">by {entry.author}</small>}
                      {(entry.tags ?? []).map((tag) => <span className={TAG_CLASS} key={tag}>{tag}</span>)}
                    </div>
                  </div>
                  <div className={actionsClass}>
                    <IconButton label={`Open ${entry.name} on the Arc website`} onClick={() => void openMarketplacePage(entry)}><ExternalLink size={14} /></IconButton>
                    <IconButton label={entryBusy ? `Installing ${entry.name}` : state === "update" ? `Update ${entry.name}` : state === "installed" ? `${entry.name} is installed` : `Install ${entry.name}`} disabled={state === "installed" || entryBusy} onClick={() => void installMarketplace(entry)}>
                      {entryBusy ? <RefreshCw size={14} className="ui-motion-spin" /> : state === "update" ? <RefreshCw size={14} /> : state === "installed" ? <Check size={14} /> : <Download size={14} />}
                    </IconButton>
                  </div>
                </article>;
              }) : <EmptyState
                compact
                className={EMPTY_STATE_CLASS}
                icon={<Search size={20} />}
                title={query || tagFilter.length ? "No marketplace entries match the current filters." : marketplace ? "No marketplace entries available." : "Marketplace unavailable"}
                description={query || tagFilter.length
                  ? "Try a different search or clear the filters."
                  : marketplace ? "New plugins and themes will appear here when published." : "Check your connection and try again."}
                action={query || tagFilter.length
                  ? <Button size="sm" onClick={() => { setSearch(""); setTagFilter([]); }}>Clear filters</Button>
                  : marketplace ? undefined : <Button size="sm" onClick={() => void loadMarketplace()}>Retry</Button>}
              />}
            </div>}
          </div>}
        </div>}
      </section>
    </div>}
  </div>;
}
