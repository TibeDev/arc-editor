import { lazy, Suspense, useCallback, useEffect, useState, type ReactElement } from "react";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { ArrowLeft, BookOpen, Check, Download, ExternalLink, FolderOpen, LayoutGrid, List, Palette, Plug, Puzzle, RefreshCw, Search, SquareArrowOutUpRight, Trash2, Upload } from "lucide-react";
import { join } from "@tauri-apps/api/path";
import { readFile } from "@tauri-apps/plugin-fs";
import pluginApiMarkdown from "../../PLUGIN_API.md?raw";
import type { InstalledPlugin, PluginManifest, PluginPanelContribution } from "../lib/pluginRuntime";
import type { ThemeDefinition } from "../lib/settings";
import { compareVersions, fetchPluginIcon, fetchRegistryIndex, toDataUrl, type MarketplaceEntry, type MarketplaceIndex } from "../lib/marketplace";
import "../styles/controls.css";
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

export default function PluginPanel({
  plugins,
  pluginDirectory,
  availableBuiltins,
  panels,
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
}: {
  plugins: InstalledPlugin[];
  pluginDirectory: string;
  availableBuiltins: PluginManifest[];
  panels: PluginPanelContribution[];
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
  const [pluginIcons, setPluginIcons] = useState<Record<string, string>>({});
  const [typeFilter, setTypeFilter] = useState<"all" | "plugin" | "theme">("all");
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const query = search.trim().toLowerCase();
  const matchesSearch = (fields: string[]) => !query || fields.some((field) => field.toLowerCase().includes(query));
  const matchesTag = (tags: string[] | undefined) =>
    tagFilter.length === 0 || (tags ?? []).some((tag) => tagFilter.some((selected) => selected.toLowerCase() === tag.toLowerCase()));
  const visiblePlugins = typeFilter !== "theme" ? plugins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleBuiltins = typeFilter !== "theme" ? availableBuiltins.filter((plugin) => matchesTag(plugin.tags) && matchesSearch([plugin.name, plugin.description, plugin.id, ...(plugin.tags ?? [])])) : [];
  const visibleThemes = typeFilter !== "plugin" ? themes.filter((theme) => matchesSearch([theme.name, theme.id])) : [];
  const builtinIds = new Set([...plugins.filter((plugin) => plugin.builtin).map((plugin) => plugin.id), ...availableBuiltins.map((plugin) => plugin.id)]);
  const visibleMarketplace = (marketplace?.plugins ?? [])
    .filter((entry) => !builtinIds.has(entry.id))
    .filter((entry) => typeFilter === "all" || entry.type === typeFilter)
    .filter((entry) => matchesTag(entry.tags))
    .filter((entry) => matchesSearch([entry.name, entry.description, entry.id, entry.author ?? "", ...(entry.tags ?? [])]));
  const installedTags = [...new Set([...plugins.flatMap((plugin) => plugin.tags ?? []), ...availableBuiltins.flatMap((plugin) => plugin.tags ?? [])])];
  const marketplaceTags = [...new Set((marketplace?.plugins ?? [])
    .filter((entry) => typeFilter === "all" || entry.type === typeFilter)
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
    } catch (cause) {
      setMarketplaceError(String(cause));
    } finally {
      setMarketplaceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "marketplace") void loadMarketplace();
  }, [tab, loadMarketplace]);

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
    if (!pluginDirectory) return;
    let cancelled = false;
    for (const plugin of plugins) {
      if (!plugin.icon || pluginIcons[plugin.id]) continue;
      void (async () => {
        try {
          const bytes = await readFile(await join(pluginDirectory, plugin.id, plugin.icon!));
          if (!cancelled) setPluginIcons((current) => ({ ...current, [plugin.id]: toDataUrl(bytes, plugin.icon!) }));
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
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async (plugin: InstalledPlugin) => {
    if (!window.confirm(`Uninstall ${plugin.name}?`)) return;
    setBusy(true);
    setError("");
    try {
      await onUninstallPlugin(plugin.id);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const removeTheme = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await onDeleteTheme(id);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const installBuiltin = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await onInstallBuiltin(id);
    } catch (cause) {
      setError(String(cause));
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
    } catch (cause) {
      setError(String(cause));
    } finally {
      setMarketplaceBusy((current) => current.filter((id) => id !== entry.id));
    }
  };

  const openRepository = async (url: string) => {
    try {
      await openUrl(url);
    } catch (cause) {
      setError(`Could not open repository: ${String(cause)}`);
    }
  };

  const openPluginFolder = async () => {
    try {
      if (pluginDirectory) await openPath(pluginDirectory);
    } catch (cause) {
      setError(`Could not open plugin folder: ${String(cause)}`);
    }
  };

  const openPluginFiles = async (pluginId: string) => {
    try {
      if (pluginDirectory) await openPath(await join(pluginDirectory, pluginId));
    } catch (cause) {
      setError(`Could not open plugin files: ${String(cause)}`);
    }
  };

  const downloadApiGuide = () => {
    const url = URL.createObjectURL(new Blob([pluginApiMarkdown], { type: "text/markdown;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "arc-plugin-api.md";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const viewSwitch = <button className="plugin-view-switch" title={view === "list" ? "Switch to grid view" : "Switch to list view"} aria-label={view === "list" ? "Switch to grid view" : "Switch to list view"} aria-pressed={view === "grid"} onClick={() => changeView(view === "list" ? "grid" : "list")}>
    <span className={view === "list" ? "active" : ""}><List size={14} /></span>
    <span className={view === "grid" ? "active" : ""}><LayoutGrid size={14} /></span>
  </button>;

  const searchField = (placeholder: string) => <label className="plugin-search"><Search size={13} /><input value={search} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setSearch(event.target.value)} /></label>;

  return <div className="plugin-panel">
    <header className="plugin-header">
      {showDocs ? <>
        <div className="plugin-heading"><BookOpen size={17} /><div><strong>Plugin API documentation</strong></div></div>
        <div className="plugin-header-actions"><button className="action-button action-button--secondary action-button--compact" title="Download API guide" aria-label="Download API guide" onClick={downloadApiGuide}><Download size={15} /></button><button className="action-button action-button--secondary action-button--compact" title="Back to plugins" aria-label="Back to plugins" onClick={() => setShowDocs(false)}><ArrowLeft size={15} /></button></div>
      </> : <>
        <div className="plugin-heading"><Puzzle size={19} /><div><strong>Plugins</strong></div></div>
        <div className="plugin-header-actions">
          <button className="action-button action-button--secondary action-button--compact" title="Plugin folder" aria-label="Open plugin folder" disabled={!pluginDirectory} onClick={() => void openPluginFolder()}><FolderOpen size={15} /></button>
          <button className="action-button action-button--secondary action-button--compact" title="API documentation" aria-label="Open API documentation" onClick={() => setShowDocs(true)}><BookOpen size={15} /></button>
          <button className="action-button action-button--primary action-button--compact" title="Import plugin ZIP" aria-label="Import plugin ZIP" disabled={busy} onClick={() => void install()}><Upload size={15} /></button>
        </div>
      </>}
    </header>

    {error && <div className="plugin-feedback error">{error}</div>}

    {showDocs ? <main className="plugin-docs-content">
      <article className="plugin-docs-markdown"><Suspense fallback={null}><PluginDocs /></Suspense></article>
    </main> : <section className={`plugin-content plugin-view-${view}`}>
      <div className="plugin-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "installed"} className={`plugin-tab${tab === "installed" ? " active" : ""}`} onClick={() => { setTab("installed"); setTypeFilter("all"); setTagFilter([]); }}>Installed</button>
        <button role="tab" aria-selected={tab === "marketplace"} className={`plugin-tab${tab === "marketplace" ? " active" : ""}`} onClick={() => { setTab("marketplace"); setTypeFilter("all"); setTagFilter([]); }}>Marketplace</button>
      </div>
      {tab === "installed" ? <>
        <div className="plugin-section-heading">
          <h2>Installed</h2><span>{visiblePlugins.length + visibleBuiltins.length + visibleThemes.length}</span>
          <div className="plugin-section-tools">
            {searchField("Search installed")}
            {viewSwitch}
          </div>
        </div>
        <div className="plugin-filters">
          <button className={`plugin-filter-button${typeFilter === "all" ? " active" : ""}`} onClick={() => { setTypeFilter("all"); setTagFilter([]); }}>All</button>
          <button className={`plugin-filter-button${typeFilter === "plugin" ? " active" : ""}`} onClick={() => { setTypeFilter("plugin"); setTagFilter([]); }}>Plugins</button>
          <button className={`plugin-filter-button${typeFilter === "theme" ? " active" : ""}`} onClick={() => { setTypeFilter("theme"); setTagFilter([]); }}>Themes</button>
          {activeTags.map((tag) => <button key={tag} className={`plugin-filter-button plugin-filter-tag${tagFilter.includes(tag) ? " active" : ""}`} onClick={() => setTagFilter((current) => current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag])}>{tag}</button>)}
        </div>
        <div className="plugin-card-list">
        {visiblePlugins.length || visibleBuiltins.length || visibleThemes.length ? <>
          {visiblePlugins.map((plugin) => {
            const panel = panels.find((candidate) => candidate.pluginId === plugin.id);
            return <article className="plugin-card" key={plugin.id}>
              <PluginIcon image={pluginIcons[plugin.id]} glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Puzzle size={16} />} />
              <div className="plugin-card-details"><strong>{plugin.name}<small>{plugin.builtin ? "Built-in" : plugin.version}</small></strong><span>{plugin.description || plugin.id}</span>
                {plugin.tags?.length ? <div className="plugin-marketplace-meta">{plugin.tags.map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}</div> : null}
              </div>
              <div className="plugin-card-actions">
                {panel && <button className="icon-button" title={`Open ${panel.title} panel`} aria-label={`Open ${panel.title} panel`} onClick={() => onOpenPanel(panel.id)}><SquareArrowOutUpRight size={14} /></button>}
                <button className={`plugin-toggle-button${plugin.enabled ? " enabled" : ""}`} title={plugin.enabled ? "Disable plugin" : "Enable plugin"} disabled={busy} onClick={() => onTogglePlugin(plugin.id, !plugin.enabled)}>{plugin.enabled ? "Enabled" : "Disabled"}</button>
                <button className="icon-button" title={`Open ${plugin.name} files`} aria-label={`Open ${plugin.name} files`} disabled={!pluginDirectory || busy} onClick={() => void openPluginFiles(plugin.id)}><FolderOpen size={14} /></button>
                <button className="icon-button plugin-uninstall" title={`Uninstall ${plugin.name}`} disabled={busy} onClick={() => void uninstall(plugin)}><Trash2 size={14} /></button>
              </div>
            </article>;
          })}
          {visibleBuiltins.map((plugin) => <article className="plugin-card" key={plugin.id}>
            <PluginIcon glyph={plugin.iconGlyph} color={plugin.iconColor} fallback={<Plug size={16} />} />
            <div className="plugin-card-details"><strong>{plugin.name}<small>Included</small></strong><span>{plugin.description}</span>
              {plugin.tags?.length ? <div className="plugin-marketplace-meta">{plugin.tags.map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}</div> : null}
            </div>
            <div className="plugin-card-actions"><button className="action-button action-button--secondary" disabled={busy} onClick={() => void installBuiltin(plugin.id)}>Install</button></div>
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
                <button className={`plugin-toggle-button${enabled ? " enabled" : ""}`} title={enabled ? `${theme.name} is enabled` : `Enable ${theme.name}`} disabled={busy} onClick={() => onSelectTheme(theme.id)}>{enabled ? "Enabled" : "Disabled"}</button>
                {custom && <button className="icon-button plugin-uninstall" title={`Delete ${theme.name}`} aria-label={`Delete ${theme.name}`} disabled={busy} onClick={() => void removeTheme(theme.id)}><Trash2 size={14} /></button>}
              </div>
            </article>;
          })}
        </> : <div className="plugin-empty">{query || tagFilter.length || typeFilter !== "all" ? "No entries match the current filters." : "Nothing installed yet."}</div>}
        </div>
      </> : <>
        <div className="plugin-section-heading">
          <h2>Marketplace</h2><span>{visibleMarketplace.length}</span>
          <div className="plugin-section-tools">
            {updatedLabel && <small className="plugin-marketplace-updated">{marketplaceStale ? "Cached" : "Updated"} {updatedLabel}</small>}
            <button className="action-button action-button--secondary action-button--compact" title="Refresh marketplace" aria-label="Refresh marketplace" disabled={marketplaceLoading} onClick={() => void loadMarketplace()}><RefreshCw size={14} className={marketplaceLoading ? "spin" : ""} /></button>
            {searchField("Search marketplace")}
            {viewSwitch}
          </div>
        </div>
        <div className="plugin-filters">
          <button className={`plugin-filter-button${typeFilter === "all" ? " active" : ""}`} onClick={() => { setTypeFilter("all"); setTagFilter([]); }}>All</button>
          <button className={`plugin-filter-button${typeFilter === "plugin" ? " active" : ""}`} onClick={() => { setTypeFilter("plugin"); setTagFilter([]); }}>Plugins</button>
          <button className={`plugin-filter-button${typeFilter === "theme" ? " active" : ""}`} onClick={() => { setTypeFilter("theme"); setTagFilter([]); }}>Themes</button>
          {activeTags.map((tag) => <button key={tag} className={`plugin-filter-button plugin-filter-tag${tagFilter.includes(tag) ? " active" : ""}`} onClick={() => setTagFilter((current) => current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag])}>{tag}</button>)}
        </div>
        {marketplaceError && <div className="plugin-feedback error">{marketplaceError}</div>}
        {marketplaceStale && <div className="plugin-feedback plugin-marketplace-stale">Offline — showing the last cached marketplace index.</div>}
        {marketplaceLoading && !marketplace ? <div className="plugin-empty">Loading marketplace…</div> : <div className="plugin-card-list">
          {visibleMarketplace.length ? visibleMarketplace.map((entry) => {
            const installedPlugin = entry.type === "plugin" ? plugins.find((plugin) => plugin.id === entry.id) : undefined;
            const state = entry.type === "theme"
              ? (installedThemeIds.includes(entry.id) ? "installed" : "install")
              : !installedPlugin ? "install" : compareVersions(installedPlugin.version, entry.version) < 0 ? "update" : "installed";
            const entryBusy = marketplaceBusy.includes(entry.id);
            return <article className="plugin-card" key={`${entry.type}-${entry.id}`}>
              <PluginIcon image={icons[entry.id]} glyph={entry.iconGlyph} color={entry.iconColor} fallback={entry.type === "theme" ? <Palette size={16} /> : <Puzzle size={16} />} />
              <div className="plugin-card-details">
                <strong>{entry.name}<small>{entry.type === "theme" ? "Theme" : "Plugin"} v{entry.version}</small></strong>
                <span>{entry.description}</span>
                <div className="plugin-marketplace-meta">
                  {entry.author && <small>by {entry.author}</small>}
                  {(entry.tags ?? []).map((tag) => <span className="plugin-tag" key={tag}>{tag}</span>)}
                </div>
              </div>
              <div className="plugin-card-actions">
                {entry.repository?.startsWith("https://github.com/") && <button className="icon-button" title="Open repository" aria-label={`Open ${entry.name} repository`} onClick={() => void openRepository(entry.repository!)}><ExternalLink size={14} /></button>}
                <button className="icon-button" title={entryBusy ? `Installing ${entry.name}` : state === "update" ? `Update ${entry.name}` : state === "installed" ? `${entry.name} is installed` : `Install ${entry.name}`} aria-label={entryBusy ? `Installing ${entry.name}` : state === "update" ? `Update ${entry.name}` : state === "installed" ? `${entry.name} is installed` : `Install ${entry.name}`} disabled={state === "installed" || entryBusy} onClick={() => void installMarketplace(entry)}>
                  {entryBusy ? <RefreshCw size={14} className="spin" /> : state === "update" ? <RefreshCw size={14} /> : state === "installed" ? <Check size={14} /> : <Download size={14} />}
                </button>
              </div>
            </article>;
          }) : <div className="plugin-empty">{query || tagFilter.length || typeFilter !== "all" ? "No marketplace entries match the current filters." : marketplace ? "No marketplace entries available." : ""}</div>}
        </div>}
      </>}
    </section>}
  </div>;
}
