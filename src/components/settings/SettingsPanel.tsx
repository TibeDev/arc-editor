import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Menu, RotateCcw, Search, X } from "lucide-react";
import { DEFAULT_SETTINGS } from "../../lib/settings";
import { readRememberedSettingsCategory, rememberSettingsCategory, SETTINGS_INDEX } from "../../lib/settingsIndex";
import type { SettingsCategoryId, SettingsIndexEntry } from "../../lib/settingsIndex";
import { MOTION_HOLD_MS, scrollIntoViewWhenAllowed } from "../../lib/motion";
import { Button, Dialog, IconButton, Input, useAnchoredPopover } from "../../ui";
import { useAppStores, usePreferences } from "../../app/state/AppProviders";
import { useUpdateContext } from "../../app/state/UpdateProvider";
import AppearanceSettings from "./appearance/AppearanceSettings";
import AgentsSettings from "./ai/AgentsSettings";
import { useAgentSettings } from "./ai/useAgentSettings";
import EditorSettings from "./editor/EditorSettings";
import EffectsSettings from "./effects/EffectsSettings";
import GeneralSettings from "./general/GeneralSettings";
import NotificationsSettings from "./notifications/NotificationsSettings";
import RemoteSettings from "./remote/RemoteSettings";
import { SETTINGS_NAV_GROUPS, SettingsPage as SettingsPageSlot, settingsCategories } from "./common/shared";
import SpeechToTextSettings from "./speech/SpeechToTextSettings";
import TerminalSettings from "./terminal/TerminalSettings";
import ToolsSettings from "./tools/ToolsSettings";
import UpdatesSettings from "./updates/UpdatesSettings";

export default function SettingsPanel({
  onClose,
  initialCategory,
}: {
  onClose: () => void;
  initialCategory?: SettingsCategoryId;
}) {
  const settings = usePreferences((state) => state.settings);
  const { preferences } = useAppStores();
  const onChange = preferences.updateSettings;
  const update = useUpdateContext();
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(() => initialCategory ?? readRememberedSettingsCategory() ?? "appearance");
  const [navOpen, setNavOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [pendingJump, setPendingJump] = useState<{ id: string; nonce: number } | null>(null);
  const [highlightedSetting, setHighlightedSetting] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchResultsRef = useRef<HTMLDivElement>(null);
  const navWasOpen = useRef(false);
  const searchListId = useId();
  const agent = useAgentSettings(activeCategory === "ai", settings, onChange);

  useEffect(() => {
    if (navOpen === navWasOpen.current) return;
    navWasOpen.current = navOpen;
    if (navOpen) {
      window.requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(".settings-nav-button[aria-current='page']")
          ?? document.querySelector<HTMLElement>(".settings-nav-button");
        target?.focus();
      });
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        setNavOpen(false);
      };
      document.addEventListener("keydown", onKey, true);
      return () => document.removeEventListener("keydown", onKey, true);
    }
    document.querySelector<HTMLElement>(".settings-nav-toggle")?.focus();
    return undefined;
  }, [navOpen]);

  useEffect(() => {
    rememberSettingsCategory(activeCategory);
  }, [activeCategory]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) setSearchOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [searchOpen]);

  useEffect(() => {
    if (!pendingJump) return;
    const row = document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(pendingJump.id)}"]`);
    if (!row) return;
    scrollIntoViewWhenAllowed(row, { block: "center" });
    row.querySelector<HTMLElement>('input:not([type="hidden"]), select, button, textarea, [tabindex="0"]')?.focus({ preventScroll: true });
  }, [pendingJump, activeCategory]);

  useEffect(() => {
    if (!highlightedSetting) return;
    const timer = window.setTimeout(() => setHighlightedSetting(null), MOTION_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [highlightedSetting]);

  useEffect(() => {
    const rows = document.querySelectorAll<HTMLElement>("[data-setting-id]");
    if (!rows.length) return;
    for (const row of rows) row.removeAttribute("data-setting-highlighted");
    if (!highlightedSetting) return;
    document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(highlightedSetting)}"]`)?.setAttribute("data-setting-highlighted", "true");
  }, [highlightedSetting]);

  const settingsIndex = useMemo<SettingsIndexEntry[]>(() => [
    ...SETTINGS_INDEX,
    ...Object.values(agent.agentModels).flat().map((model) => ({
      id: `agentModel:${model.providerID}/${model.modelID}`,
      label: model.name,
      description: `${model.providerName} model in the Agents picker.`,
      category: "ai" as const,
      section: "Models",
      keywords: ["agent", "model", model.providerName],
    })),
    {
      id: "updateAvailable",
      label: "Update available",
      description: "Install the downloaded update.",
      category: "updates",
      section: "Automatic updates",
      keywords: ["update", "install", "available"],
      when: () => Boolean(update.availableUpdate),
    },
  ], [update.availableUpdate, agent.agentModels]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const rendered = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-setting-id]"), (row) => row.dataset.settingId ?? ""));
    const providersPending = agent.providers.length === 0;
    const asyncIds = new Set(["agentEnabledProviderIds", "agentHiddenModelIds", "providerUsage"]);
    const expected = new Set(settingsIndex
      .filter((entry) => entry.when?.(settings) !== false)
      .filter((entry) => !(providersPending && asyncIds.has(entry.id)))
      .map((entry) => entry.id));
    const selectedPrefix = agent.selectedAgentProviderId ? `agentModel:${agent.selectedAgentProviderId}/` : null;
    for (const id of expected) {
      if (id.startsWith("agentModel:") && !id.startsWith(selectedPrefix ?? "")) continue;
      if (!rendered.has(id)) console.warn(`[settings] Missing row for search entry "${id}".`);
    }
    for (const id of rendered) {
      if (providersPending && asyncIds.has(id)) continue;
      if (!expected.has(id)) console.warn(`[settings] Row "${id}" is missing from the search index.`);
    }
  }, [settings, settingsIndex, agent.selectedAgentProviderId, agent.providers.length]);

  const searchResults = useMemo(() => {
    const tokens = searchQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    return settingsIndex.filter((entry) => {
      if (entry.when?.(settings) === false) return false;
      const category = settingsCategories.find((item) => item.id === entry.category);
      const haystack = [entry.label, entry.description ?? "", category?.label ?? "", entry.section, ...(entry.keywords ?? [])].join(" ").toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }, [searchQuery, settings, settingsIndex]);
  const activeResultIndex = searchResults.length ? Math.min(activeResult, searchResults.length - 1) : 0;
  const resultsOpen = searchOpen && searchQuery.trim().length > 0;
  useAnchoredPopover({
    active: resultsOpen,
    popoverRef: searchResultsRef,
    anchorRef: searchWrapRef,
  });

  const selectCategory = (id: SettingsCategoryId) => {
    setActiveCategory(id);
    setNavOpen(false);
    setSearchOpen(false);
    scrollRef.current?.scrollTo({ top: 0 });
  };
  const selectSearchResult = (entry: SettingsIndexEntry) => {
    setSearchOpen(false);
    setSearchQuery("");
    setActiveResult(0);
    setActiveCategory(entry.category);
    setNavOpen(false);
    if (entry.id === "agentHiddenModelIds") {
      agent.setAgentModelQuery("");
    }
    if (entry.id.startsWith("agentModel:")) {
      agent.setAgentModelQuery("");
      const providerId = entry.id.slice("agentModel:".length).split("/")[0];
      if (providerId && agent.providers.some((provider) => provider.id === providerId)) {
        agent.selectAgentProvider(providerId);
      }
    }
    setPendingJump({ id: entry.id, nonce: Date.now() });
    setHighlightedSetting(entry.id);
  };
  const activeCategoryLabel = settingsCategories.find((category) => category.id === activeCategory)?.label ?? activeCategory;
  const settingsDialogClasses = [
    "settings-dialog open:flex open:flex-col",
    "[&.settings-dialog]:w-[min(calc(35*var(--space-3xl)),96vw)]",
    "[&.settings-dialog]:h-[min(calc(26*var(--space-3xl)_+_var(--space-sm)),calc(100vh_-_var(--space-2xl)*2))]",
    "[&.settings-dialog]:max-h-[calc(100vh_-_var(--space-2xl)*2)]",
    "[&.settings-dialog]:overflow-hidden",
    "[&.settings-dialog]:border-app-border-subtle",
    "[&.settings-dialog]:bg-[color-mix(in_srgb,var(--app-canvas)_98%,var(--app-text))]",
    "[&.settings-dialog]:max-860:w-full",
    "[&.settings-dialog]:max-860:h-[calc(100vh_-_var(--space-2xl))]",
    "[&.settings-dialog]:max-860:max-h-[calc(100vh_-_var(--space-2xl))]",
    "[&>.ui-dialog-header]:hidden",
    "[&>.ui-dialog-body]:flex-1 [&>.ui-dialog-body]:min-h-0 [&>.ui-dialog-body]:flex [&>.ui-dialog-body]:flex-col [&>.ui-dialog-body]:p-0 [&>.ui-dialog-body]:overflow-hidden",
  ].join(" ");
  const settingsNavClasses = [
    "settings-nav flex flex-none flex-col gap-0.5 p-lg overflow-visible border-r border-app-border bg-app-surface w-[calc(6*var(--space-3xl)_+_var(--space-xl))]",
    "max-860:absolute max-860:inset-y-0 max-860:left-0 max-860:z-overlay max-860:w-[min(calc(8*var(--space-3xl)_+_var(--space-2xl)),82%)] max-860:border-r max-860:border-app-border max-860:bg-app-canvas max-860:shadow-[var(--space-lg)_0_calc(var(--space-3xl)_+_var(--space-sm))_var(--app-overlay)] max-860:transition-transform max-860:duration-base max-860:ease-standard motion-reduce:transition-none",
    navOpen ? "open max-860:translate-x-0 max-860:visible" : "max-860:-translate-x-full max-860:invisible",
  ].join(" ");
  return <Dialog open title="Settings" size="lg" className={settingsDialogClasses} closeOnBackdrop onClose={onClose} initialFocusRef={searchInputRef}>
    <section className="settings-panel relative w-full h-full min-h-0 flex flex-col border-0 rounded-none bg-transparent! shadow-none" aria-label="Settings">
      <IconButton
        className="settings-nav-toggle hidden max-860:grid max-860:absolute max-860:top-sm max-860:left-sm max-860:z-content"
        label="Toggle settings menu"
        aria-expanded={navOpen}
        aria-controls="settings-nav"
        onClick={() => setNavOpen((current) => !current)}
      >
        <Menu size={16} />
      </IconButton>
      <div className="settings-layout relative min-h-0 flex-1 flex">
        {navOpen && <div className="settings-nav-scrim hidden max-860:block absolute inset-0 z-popover border-0 bg-app-overlay" aria-hidden="true" onClick={() => setNavOpen(false)} />}
        <nav id="settings-nav" className={settingsNavClasses} aria-label="Settings categories">
          <div className="settings-search-wrap relative z-popover flex-none w-full mb-sm [&_.ui-input]:text-lg [&_.ui-input]:bg-transparent [&_.ui-input]:enabled:hover:bg-app-hover" ref={searchWrapRef} onKeyDown={(event) => {
            if (event.key !== "Escape" || !searchQuery) return;
            event.preventDefault();
            event.stopPropagation();
            setSearchQuery("");
            setSearchOpen(false);
          }}>
            <Input
              ref={searchInputRef}
              className="settings-search-input"
              type="text"
              role="combobox"
              aria-label="Search settings"
              aria-expanded={resultsOpen}
              aria-controls={searchListId}
              aria-autocomplete="list"
              aria-activedescendant={resultsOpen && searchResults.length ? `${searchListId}-option-${activeResultIndex}` : undefined}
              placeholder="Search settings"
              leading={<Search size={14} />}
              value={searchQuery}
              onFocus={() => setSearchOpen(Boolean(searchQuery.trim()))}
              onChange={(event) => {
                const value = event.target.value;
                setSearchQuery(value);
                setSearchOpen(Boolean(value.trim()));
                setActiveResult(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  if (!searchQuery) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setSearchQuery("");
                  setSearchOpen(false);
                  return;
                }
                if (!resultsOpen || !searchResults.length) return;
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveResult((activeResultIndex + 1) % searchResults.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveResult((activeResultIndex - 1 + searchResults.length) % searchResults.length);
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  selectSearchResult(searchResults[activeResultIndex]);
                }
              }}
            />
            {resultsOpen && <div ref={searchResultsRef} popover="manual" className="settings-search-results absolute top-[calc(100%_+_var(--space-xs))] left-0 w-max z-popover max-h-[calc(11*var(--space-3xl)_+_var(--space-sm))] flex flex-col gap-0.5 p-xs overflow-y-auto overflow-x-hidden border border-app-border-subtle rounded-lg bg-app-surface shadow-md" id={searchListId} role={searchResults.length ? "listbox" : undefined} aria-label="Settings search results">
              {searchResults.map((entry, index) => {
                const category = settingsCategories.find((item) => item.id === entry.category);
                return <Button
                  key={entry.id}
                  id={`${searchListId}-option-${index}`}
                  variant="ghost"
                  role="option"
                  aria-selected={index === activeResultIndex}
                  className={[
                    "settings-search-result w-full flex-none justify-start py-sm px-lg rounded-sm text-left",
                    "[&.action-button]:min-h-0 [&_.ui-button-content]:flex [&_.ui-button-content]:flex-col [&_.ui-button-content]:items-start [&_.ui-button-content]:gap-0.5 [&_.ui-button-content]:min-w-0",
                    "aria-selected:bg-app-selected enabled:hover:aria-selected:bg-app-selected",
                    index === activeResultIndex ? "is-active" : "",
                  ].join(" ")}
                  onMouseEnter={() => setActiveResult(index)}
                  onClick={() => selectSearchResult(entry)}
                >
                  <span className="settings-search-result-label text-app-text text-lg font-medium">{entry.label}</span>
                  <span className="settings-search-result-path text-app-muted text-sm">{category?.label ?? entry.category} / {entry.section}</span>
                </Button>;
              })}
              {!searchResults.length && <div className="settings-search-empty p-lg text-app-muted text-md">
                <p className="mt-0 mb-sm">No settings match &quot;{searchQuery}&quot;.</p>
                <div className="settings-search-suggestions flex flex-wrap gap-xs">
                  {(["appearance", "editor", "terminal"] as const).map((id) => {
                    const category = settingsCategories.find((item) => item.id === id);
                    return category ? <Button key={id} variant="ghost" onClick={() => selectCategory(id)}>{category.label}</Button> : null;
                  })}
                </div>
              </div>}
            </div>}
          </div>
          <div className="settings-nav-list min-h-0 flex-1 flex flex-col gap-0.5 overflow-y-auto scrollbar-none [&::-webkit-scrollbar]:hidden">
            {SETTINGS_NAV_GROUPS.map((group) => <div className="settings-nav-group flex flex-col gap-0.5 [&:first-child>p]:mt-0" key={group.label}>
              <p className="settings-nav-caption mx-sm mt-xl mb-xs text-app-muted text-sm font-medium">{group.label}</p>
              {group.categories.map((id) => {
                const category = settingsCategories.find((item) => item.id === id);
                if (!category) return null;
                const Icon = category.icon;
                return <button type="button" key={id} className="settings-nav-button h-control-md flex items-center gap-sm px-[calc(var(--space-sm)_+_2px)] py-0 border border-transparent rounded-sm bg-transparent text-app-muted text-lg text-left cursor-pointer hover:bg-app-hover hover:text-app-text focus-visible:outline-1 focus-visible:outline-app-focus-ring focus-visible:outline-offset-1 aria-[current=page]:bg-app-selected aria-[current=page]:text-app-text" aria-current={activeCategory === id ? "page" : undefined} onClick={() => selectCategory(id)}><Icon size={14} />{category.label}</button>;
              })}
            </div>)}
          </div>
          <div className="settings-nav-footer mt-sm pt-sm border-t border-app-border">
            <Button variant="ghost" className="settings-reset h-control-md w-full justify-start px-[calc(var(--space-sm)_+_2px)] py-0 border-0 rounded-sm bg-transparent! text-app-muted! enabled:hover:bg-app-hover! enabled:hover:text-app-error! [&.action-button]:px-[calc(var(--space-sm)_+_2px)] [&.action-button]:text-lg" onClick={() => setResetConfirmOpen(true)}><RotateCcw size={15} /> Reset all settings</Button>
          </div>
        </nav>
        <section className="settings-main min-w-0 min-h-0 flex-1 flex flex-col" aria-label="Settings content">
          <header className="settings-main-header flex-none min-h-[calc(var(--control-height-lg)_+_var(--space-lg))] flex items-center justify-between gap-lg px-xl border-b border-app-border max-860:pl-[calc(var(--space-sm)_+_var(--control-height-sm)_+_var(--space-sm))]">
            <div className="settings-breadcrumb min-w-0 flex items-center gap-sm text-lg">
              <span className="text-app-muted">Settings</span>
              <span className="text-app-muted" aria-hidden="true">/</span>
              <strong className="overflow-hidden text-app-text font-medium text-ellipsis whitespace-nowrap">{activeCategoryLabel}</strong>
            </div>
            <IconButton label="Close settings" onClick={onClose}><X size={16} /></IconButton>
          </header>
          <div className="settings-scroll relative z-0 min-h-0 flex-1 px-3xl pt-2xl pb-[calc(var(--space-3xl)_+_var(--space-sm))] overflow-y-auto contain-paint will-change-transform max-860:px-xl max-860:pt-2xl max-860:pb-xl" ref={scrollRef}>
            <SettingsPageSlot title="Appearance" hidden={activeCategory !== "appearance"}><AppearanceSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Effects" hidden={activeCategory !== "effects"}><EffectsSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Editor" hidden={activeCategory !== "editor"}><EditorSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Terminal" hidden={activeCategory !== "terminal"}><TerminalSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Agents" hidden={activeCategory !== "ai"}><AgentsSettings agent={agent} /></SettingsPageSlot>
            <SettingsPageSlot title="Tools" hidden={activeCategory !== "tools"}><ToolsSettings settings={settings} onChange={onChange} /></SettingsPageSlot>
            <SettingsPageSlot title="Speech" hidden={activeCategory !== "speech"}><SpeechToTextSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Remote" hidden={activeCategory !== "remote"}><RemoteSettings active={activeCategory === "remote"} /></SettingsPageSlot>
            <SettingsPageSlot title="General" hidden={activeCategory !== "general"}><GeneralSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Notifications" hidden={activeCategory !== "notifications"}><NotificationsSettings active={activeCategory === "notifications"} /></SettingsPageSlot>
            <SettingsPageSlot title="Updates" hidden={activeCategory !== "updates"}><UpdatesSettings /></SettingsPageSlot>
          </div>
        </section>
      </div>
    </section>
    <Dialog
      open={resetConfirmOpen}
      title="Reset all settings?"
      description="Every app setting returns to its default. This cannot be undone."
      size="sm"
      closeOnBackdrop
      onClose={() => setResetConfirmOpen(false)}
      footer={<>
        <Button variant="ghost" onClick={() => setResetConfirmOpen(false)}>Cancel</Button>
        <Button variant="danger" onClick={() => {
          onChange({ ...DEFAULT_SETTINGS });
          setResetConfirmOpen(false);
        }}>Reset everything</Button>
      </>}
    />
  </Dialog>;
}

