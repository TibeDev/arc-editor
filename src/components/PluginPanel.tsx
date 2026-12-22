import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react';
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, BookOpen, Check, Download, ExternalLink, Eye, EyeOff, FolderOpen, Palette, Plug, Puzzle, RefreshCw, Search, SquareArrowOutUpRight, Trash2, Upload } from "lucide-react";
import { join } from "@tauri-apps/api/path";
import { readFile } from "@tauri-apps/plugin-fs";
import pluginApiMarkdown from "../../PLUGIN_API.md?raw";
import type {
  InstalledPlugin,
  PluginManifest,
  PluginPanelContribution,
  PluginToolbarAction,
} from "../lib/pluginRuntime";
import type { ThemeDefinition } from "../lib/settings";
import { compareVersions, fetchPluginIcon, fetchRegistryIndex, fetchThemeSwatches, toDataUrl } from '../lib/marketplace';
import { openFolder } from "../lib/openFolder";
import type { MarketplaceEntry, MarketplaceIndex, ThemeSwatches } from '../lib/marketplace';
import { Button, EmptyState, IconButton, Input, ViewSwitch } from "../ui";
import { showArcDialog } from "../lib/dialog";
import { rovingIndex } from "../lib/a11y";
import MarketplaceDetail from "./MarketplaceDetail";
import type { MarketplaceInstallState } from "./MarketplaceDetail";
import "./PluginPanel.css";
import "./PluginPanel.docs.css";

const PluginDocs = lazy(async () => {
  const [{ default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: () => (
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{pluginApiMarkdown}</ReactMarkdown>
    ),
  };
});

function PluginIcon({ image, glyph, color, fallback }: { image?: string; glyph?: string; color?: string; fallback: ReactElement }) {
  return <div className="plugin-card-icon">{image ? <img src={image} alt="" /> : glyph ? <span className="plugin-glyph" aria-hidden="true" style={color ? { color } : undefined}>{glyph}</span> : fallback}</div>;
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
  const [installedTypeFilter, setInstalledTypeFilter] = useState<"all" | "plugin" | "theme">("all");
  const [marketplaceType, setMarketplaceType] = useState<"plugin" | "theme">("plugin");
  const [selectedMarketplaceId, setSelectedMarketplaceId] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const query = search.trim().toLowerCase();
  const matchesSearch = (fields: string[]) => !query || fields.some((field) => field.toLowerCase().includes(query));
  const matchesTag = (tags: string[] | undefined) =>
    tagFilter.length === 0 || (tags ?? []).some((tag) => tagFilter.some((selected) => selected.toLowerCase() === tag.toLowerCase()));
  const visiblePlugins = installedTypeFilter !== "theme" ? plugins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleBuiltins = installedTypeFilter !== "theme" ? availableBuiltins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleThemes = installedTypeFilter !== "plugin" ? themes.filter((theme) => matchesSearch([theme.name, theme.id])) : [];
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
  // eslint-disable-next-line react/set-state-in-effect -- Loads the marketplace when its tab opens.
    if (tab === "marketplace") void loadMarketplace();
  }, [tab, loadMarketplace]);

  useEffect(() => {
    if (!selectedMarketplaceId) return;
    const exists = (marketplace?.plugins ?? []).some(
      (entry) => entry.id === selectedMarketplaceId && entry.type === marketplaceType,
    );
    // eslint-disable-next-line react/set-state-in-effect -- Closes the detail when its entry leaves the index or active tab.
    if (!exists) setSelectedMarketplaceId(null);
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

  const searchField = (placeholder: string) => <label className="plugin-search"><Search size={15} /><Input value={search} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setSearch(event.target.value)} /></label>;

  const selectTab = (next: "installed" | "marketplace") => {
    setTab(next);
    setInstalledTypeFilter("all");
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
    setInstalledTypeFilter("all");
  };
  const marketplaceTypeTabs = <div className="plugin-type-tabs plugin-sidebar-tabs" role="tablist" aria-label="Marketplace type" aria-orientation="vertical">
    {(["plugin", "theme"] as const).map((type, index) => {
      const active = marketplaceType === type;
      return (
        <Button
          key={type}
          id={`plugin-type-tab-${type}`}
          role="tab"
          aria-selected={active}
          aria-controls="plugin-marketplace-panel"
          tabIndex={active ? 0 : -1}
          variant="ghost"
          size="sm"
          className={`plugin-type-tab${active ? " active" : ""}`}
          onClick={() => selectMarketplaceType(type)}
          onKeyDown={(event) => handleTabKeyDown(
            event,
            index,
            2,
            (next) => selectMarketplaceType(next === 0 ? "plugin" : "theme"),
            ["plugin-type-tab-plugin", "plugin-type-tab-theme"],
            "vertical",
          )}
        >
          <span>{type === "plugin" ? "Plugins" : "Themes"}</span>
          <span className="plugin-type-count">{marketplaceCounts[type]}</span>
        </Button>
      );
    })}
  </div>;

  const sidebarTagFilters = activeTags.length > 0 ? <div className="plugin-sidebar-group">
    <span className="plugin-sidebar-label">Tags</span>
    <div className="plugin-sidebar-tags">
      {activeTags.map((tag) => <Button
        key={tag}
        variant="ghost"
        size="sm"
        aria-pressed={tagFilter.includes(tag)}
        className={`plugin-filter-button plugin-filter-tag${tagFilter.includes(tag) ? " active" : ""}`}
        onClick={() => setTagFilter((current) => current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag])}
      >{tag}</Button>)}
    </div>
  </div> : null;

  return <div className="plugin-panel">
    <header className="plugin-header">
      {showDocs ? <>
        <div className="plugin-heading"><BookOpen size={17} /><div><strong>Plugin API documentation</strong></div></div>
        <div className="plugin-header-actions"><Button variant="secondary" iconOnly title="Download API guide" aria-label="Download API guide" onClick={downloadApiGuide}><Download size={15} /></Button><Button variant="secondary" iconOnly title="Back to plugins" aria-label="Back to plugins" onClick={() => setShowDocs(false)}><ArrowLeft size={15} /></Button></div>
      </> : <div className="plugin-heading"><Puzzle size={19} /><div><strong>Plugins</strong></div></div>}
    </header>

    {error && <div className="plugin-feedback error">{error}</div>}

    {showDocs ? <main className="plugin-docs-content">
      <article className="plugin-docs-markdown"><Suspense fallback={null}><PluginDocs /></Suspense></article>
    </main> : <div className="plugin-layout">
      <aside className="plugin-sidebar" aria-label="Plugins navigation and filters">
        <div className="plugin-sidebar-group">
          <span className="plugin-sidebar-label">Sections</span>
          <div className="plugin-tabs" role="tablist" aria-label="Plugins sections" aria-orientation="vertical">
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
                  className={`plugin-tab${active ? " active" : ""}`}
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
        <div className="plugin-sidebar-group">
          <span className="plugin-sidebar-label">{tab === "installed" ? "Type" : "Marketplace"}</span>
          {tab === "installed" ? <div className="plugin-filters plugin-sidebar-filters">
            <Button variant="ghost" size="sm" aria-pressed={installedTypeFilter === "all"} className={`plugin-filter-button${installedTypeFilter === "all" ? " active" : ""}`} onClick={() => { setInstalledTypeFilter("all"); setTagFilter([]); }}>All</Button>
            <Button variant="ghost" size="sm" aria-pressed={installedTypeFilter === "plugin"} className={`plugin-filter-button${installedTypeFilter === "plugin" ? " active" : ""}`} onClick={() => { setInstalledTypeFilter("plugin"); setTagFilter([]); }}>Plugins</Button>
            <Button variant="ghost" size="sm" aria-pressed={installedTypeFilter === "theme"} className={`plugin-filter-button${installedTypeFilter === "theme" ? " active" : ""}`} onClick={() => { setInstalledTypeFilter("theme"); setTagFilter([]); }}>Themes</Button>
          </div> : marketplaceTypeTabs}
        </div>
        {sidebarTagFilters}
        <div className="plugin-sidebar-group plugin-sidebar-actions">
          <span className="plugin-sidebar-label">Manage</span>
          <Button variant="secondary" size="sm" className="plugin-sidebar-action" disabled={!pluginDirectory} onClick={() => void openPluginFolder()}><FolderOpen size={14} /> Open folder</Button>
          <Button variant="secondary" size="sm" className="plugin-sidebar-action" onClick={() => setShowDocs(true)}><BookOpen size={14} /> API docs</Button>
          <Button variant="primary" size="sm" className="plugin-sidebar-action" disabled={busy} onClick={() => void install()}><Upload size={14} /> Import plugin ZIP</Button>
        </div>
      </aside>
      <section className={`plugin-content plugin-view-${view}`}>
        {tab === "installed" ? <div id="plugin-panel-installed" role="tabpanel" aria-labelledby="plugin-tab-installed">
          <div className="plugin-section-heading">
            <h2>Installed</h2><span>{visiblePlugins.length + visibleBuiltins.length + visibleThemes.length}</span>
            <div className="plugin-section-tools">
              <Button variant="secondary" iconOnly title="Refresh installed" aria-label="Refresh installed" disabled={pluginsLoading} onClick={onReloadPlugins}><RefreshCw size={14} className={pluginsLoading ? "spin" : ""} /></Button>
              {searchField("Search installed")}
              {viewSwitch}
            </div>
          </div>
          <div className="plugin-card-list">
          {visiblePlugins.length || visibleBuiltins.length || visibleThemes.length ? <>
            {visiblePlugins.map((plugin) => {
              const panel = panels.find((candidate) => candidate.pluginId === plugin.id);
              const pluginToolbarActions = toolbarActions.filter((action) => action.pluginId === plugin.id);
              const toolbarIconVisible = pluginToolbarActions.some((action) => !hiddenToolbarActionIds.includes(action.id));
              return <article className="plugin-card" key={plugin.id}>
                <PluginIcon image={pluginIcons[plugin.id]} glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Puzzle size={16} />} />
                <div className="plugin-card-details"><strong>{plugin.name}<small>{plugin.builtin ? "Built-in" : plugin.version}</small></strong><span>{plugin.description || plugin.id}</span>
                  {plugin.tags?.length ? <div className="plugin-marketplace-meta">{plugin.tags.map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}</div> : null}
                </div>
                <div className="plugin-card-actions">
                  {pluginToolbarActions.length > 0 && <IconButton label={toolbarIconVisible ? `Hide ${plugin.name} toolbar icon` : `Show ${plugin.name} toolbar icon`} title={toolbarIconVisible ? "Hide toolbar icon" : "Show toolbar icon"} onClick={() => pluginToolbarActions.forEach((action) => onSetToolbarActionHidden(action.id, toolbarIconVisible))}>{toolbarIconVisible ? <Eye size={14} /> : <EyeOff size={14} />}</IconButton>}
                  {panel && <IconButton label={`Open ${panel.title} panel`} onClick={() => onOpenPanel(panel.id)}><SquareArrowOutUpRight size={14} /></IconButton>}
                  <Button size="sm" variant="secondary" className={`plugin-toggle-button${plugin.enabled ? " enabled" : ""}`} title={plugin.enabled ? "Disable plugin" : "Enable plugin"} disabled={busy} onClick={() => onTogglePlugin(plugin.id, !plugin.enabled)}>{plugin.enabled ? "Enabled" : "Disabled"}</Button>
                  <IconButton label={`Open ${plugin.name} files`} disabled={!pluginDirectory || busy} onClick={() => void openPluginFiles(plugin.id)}><FolderOpen size={14} /></IconButton>
                  <IconButton label={`Uninstall ${plugin.name}`} className="plugin-uninstall" disabled={busy} onClick={() => void uninstall(plugin)}><Trash2 size={14} /></IconButton>
                </div>
              </article>;
            })}
            {visibleBuiltins.map((plugin) => <article className="plugin-card" key={plugin.id}>
              <PluginIcon glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Plug size={16} />} />
              <div className="plugin-card-details"><strong>{plugin.name}<small>Included</small></strong><span>{plugin.description}</span>
                {plugin.tags?.length ? <div className="plugin-marketplace-meta">{plugin.tags.map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}</div> : null}
              </div>
              <div className="plugin-card-actions"><Button variant="secondary" size="sm" disabled={busy} onClick={() => void installBuiltin(plugin.id)}>Install</Button></div>
            </article>)}
            {visibleThemes.map((theme) => {
              const custom = customThemeIds.has(theme.id);
              const enabled = selectedThemeId === theme.id;
              return <article className="plugin-card" key={`theme-${theme.id}`}>
                <PluginIcon fallback={<Palette size={16} />} />
                <div className="plugin-card-details"><strong>{theme.name}<small>{custom ? "Theme" : "Built-in theme"}</small></strong><span>Editor color theme</span>
                  <div className="theme-swatches" aria-hidden="true">{[theme.colors.background, theme.colors.keyword, theme.colors.string, theme.colors.function].map((color, index) => <i key={index} style={{ background: color }} />)}</div>
                </div>
                <div className="plugin-card-actions">
                  <Button size="sm" variant="secondary" className={`plugin-toggle-button${enabled ? " enabled" : ""}`} title={enabled ? `${theme.name} is enabled` : `Enable ${theme.name}`} disabled={busy} onClick={() => onSelectTheme(theme.id)}>{enabled ? "Enabled" : "Disabled"}</Button>
                  {custom && <IconButton label={`Delete ${theme.name}`} className="plugin-uninstall" disabled={busy} onClick={() => void removeTheme(theme.id)}><Trash2 size={14} /></IconButton>}
                </div>
              </article>;
            })}
          </> : <EmptyState
            compact
            icon={<Search size={20} />}
            title={query || tagFilter.length || installedTypeFilter !== "all" ? "No entries match the current filters." : "Nothing installed yet."}
            description={query || tagFilter.length || installedTypeFilter !== "all"
              ? "Try a different search or clear the filters."
              : "Import a plugin ZIP or browse the marketplace to get started."}
            action={query || tagFilter.length || installedTypeFilter !== "all"
              ? <Button size="sm" onClick={clearFilters}>Clear filters</Button>
              : <Button size="sm" onClick={() => selectTab("marketplace")}>Browse marketplace</Button>}
          />}
          </div>
        </div> : <div id="plugin-panel-marketplace" role="tabpanel" aria-labelledby="plugin-tab-marketplace">
          {!selectedMarketplaceEntry && <div className="plugin-section-heading">
            <h2>Marketplace</h2><span>{visibleMarketplace.length}</span>
            <div className="plugin-section-tools">
              {updatedLabel && <small className="plugin-marketplace-updated">{marketplaceStale ? "Cached" : "Updated"} {updatedLabel}</small>}
              <Button variant="secondary" iconOnly title="Refresh marketplace" aria-label="Refresh marketplace" disabled={marketplaceLoading} onClick={() => void loadMarketplace()}><RefreshCw size={14} className={marketplaceLoading ? "spin" : ""} /></Button>
              {searchField("Search marketplace")}
              {viewSwitch}
            </div>
          </div>}
          {selectedMarketplaceEntry ? <div id="plugin-marketplace-panel" role="tabpanel" aria-labelledby={`plugin-type-tab-${marketplaceType}`}><MarketplaceDetail
            key={`${selectedMarketplaceEntry.id}:${selectedMarketplaceEntry.version}`}
            entry={selectedMarketplaceEntry}
            installState={marketplaceInstallState(selectedMarketplaceEntry)}
            installBusy={marketplaceBusy.includes(selectedMarketplaceEntry.id)}
            onInstall={() => void installMarketplace(selectedMarketplaceEntry)}
            onBack={() => setSelectedMarketplaceId(null)}
            onOpenUrl={(url) => void openExternalLink(url)}
          /></div> : <div id="plugin-marketplace-panel" role="tabpanel" aria-labelledby={`plugin-type-tab-${marketplaceType}`}>
            {marketplaceError && marketplace && <div className="plugin-feedback error" role="alert"><span>{marketplaceError}</span><Button size="sm" variant="secondary" onClick={() => void loadMarketplace()}>Retry</Button></div>}
            {marketplaceStale && <div className="plugin-feedback plugin-marketplace-stale">Offline — showing the last cached marketplace index.</div>}
            {marketplaceLoading && !marketplace ? <EmptyState compact title="Loading marketplace…" /> : marketplaceError && !marketplace ? <EmptyState
              error
              icon={<Search size={20} />}
              title="Couldn't load the marketplace"
              description="Check your connection and try again."
              action={<Button size="sm" onClick={() => void loadMarketplace()}>Retry</Button>}
            /> : <div className="plugin-card-list">
              {visibleMarketplace.length ? visibleMarketplace.map((entry) => {
                const state = marketplaceInstallState(entry);
                const entryBusy = marketplaceBusy.includes(entry.id);
                return <article className="plugin-card plugin-marketplace-card" key={`${entry.type}-${entry.id}`}>
                  <PluginIcon image={icons[entry.id]} glyph={entry.iconGlyph} color={entry.iconColor} fallback={entry.type === "theme" ? <Palette size={16} /> : <Puzzle size={16} />} />
                  <div className="plugin-card-details">
                    <div className="plugin-card-title">
                      <Button variant="ghost" size="sm" className="plugin-card-open" aria-label={`Open ${entry.name} details`} onClick={() => setSelectedMarketplaceId(entry.id)}>{entry.name}</Button>
                      <small>{entry.type === "theme" ? "Theme" : "Plugin"} v{entry.version}</small>
                    </div>
                    <span>{entry.description}</span>
                    {entry.type === "theme" && themeSwatches[entry.id] && <div className="theme-swatches" aria-hidden="true">{themeSwatches[entry.id].map((color, index) => <i key={index} style={{ background: color }} />)}</div>}
                    <div className="plugin-marketplace-meta">
                      {entry.author && <small>by {entry.author}</small>}
                      {(entry.tags ?? []).map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}
                    </div>
                  </div>
                  <div className="plugin-card-actions">
                    <IconButton label={`Open ${entry.name} on the Arc website`} onClick={() => void openMarketplacePage(entry)}><ExternalLink size={14} /></IconButton>
                    <IconButton label={entryBusy ? `Installing ${entry.name}` : state === "update" ? `Update ${entry.name}` : state === "installed" ? `${entry.name} is installed` : `Install ${entry.name}`} disabled={state === "installed" || entryBusy} onClick={() => void installMarketplace(entry)}>
                      {entryBusy ? <RefreshCw size={14} className="spin" /> : state === "update" ? <RefreshCw size={14} /> : state === "installed" ? <Check size={14} /> : <Download size={14} />}
                    </IconButton>
                  </div>
                </article>;
              }) : <EmptyState
                compact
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
