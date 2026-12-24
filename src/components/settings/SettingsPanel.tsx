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
import UpdatesSettings from "./updates/UpdatesSettings";
import "./common/settings.css";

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
    matchWidth: true,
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
  return <Dialog open title="Settings" size="lg" className="settings-dialog" closeOnBackdrop onClose={onClose} initialFocusRef={searchInputRef}>
    <section className="settings-panel" aria-label="Settings">
      <IconButton
        className="settings-nav-toggle"
        label="Toggle settings menu"
        aria-expanded={navOpen}
        aria-controls="settings-nav"
        onClick={() => setNavOpen((current) => !current)}
      >
        <Menu size={16} />
      </IconButton>
      <div className="settings-layout">
        {navOpen && <div className="settings-nav-scrim" aria-hidden="true" onClick={() => setNavOpen(false)} />}
        <nav id="settings-nav" className={`settings-nav${navOpen ? " open" : ""}`} aria-label="Settings categories">
          <div className="settings-search-wrap" ref={searchWrapRef} onKeyDown={(event) => {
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
            {resultsOpen && <div ref={searchResultsRef} popover="manual" className="settings-search-results" id={searchListId} role={searchResults.length ? "listbox" : undefined} aria-label="Settings search results">
              {searchResults.map((entry, index) => {
                const category = settingsCategories.find((item) => item.id === entry.category);
                return <Button
                  key={entry.id}
                  id={`${searchListId}-option-${index}`}
                  variant="ghost"
                  role="option"
                  aria-selected={index === activeResultIndex}
                  className={`settings-search-result${index === activeResultIndex ? " is-active" : ""}`}
                  onMouseEnter={() => setActiveResult(index)}
                  onClick={() => selectSearchResult(entry)}
                >
                  <span className="settings-search-result-label">{entry.label}</span>
                  <span className="settings-search-result-path">{category?.label ?? entry.category} / {entry.section}</span>
                </Button>;
              })}
              {!searchResults.length && <div className="settings-search-empty">
                <p>No settings match &quot;{searchQuery}&quot;.</p>
                <div className="settings-search-suggestions">
                  {(["appearance", "editor", "terminal"] as const).map((id) => {
                    const category = settingsCategories.find((item) => item.id === id);
                    return category ? <Button key={id} variant="ghost" onClick={() => selectCategory(id)}>{category.label}</Button> : null;
                  })}
                </div>
              </div>}
            </div>}
          </div>
          <div className="settings-nav-list">
            {SETTINGS_NAV_GROUPS.map((group) => <div className="settings-nav-group" key={group.label}>
              <p className="settings-nav-caption">{group.label}</p>
              {group.categories.map((id) => {
                const category = settingsCategories.find((item) => item.id === id);
                if (!category) return null;
                const Icon = category.icon;
                return <button type="button" key={id} className="settings-nav-button" aria-current={activeCategory === id ? "page" : undefined} onClick={() => selectCategory(id)}><Icon size={14} />{category.label}</button>;
              })}
            </div>)}
          </div>
          <div className="settings-nav-footer">
            <Button variant="ghost" className="settings-reset" onClick={() => setResetConfirmOpen(true)}><RotateCcw size={15} /> Reset all settings</Button>
          </div>
        </nav>
        <section className="settings-main" aria-label="Settings content">
          <header className="settings-main-header">
            <div className="settings-breadcrumb">
              <span>Settings</span>
              <span aria-hidden="true">/</span>
              <strong>{activeCategoryLabel}</strong>
            </div>
            <IconButton label="Close settings" onClick={onClose}><X size={16} /></IconButton>
          </header>
          <div className="settings-scroll" ref={scrollRef}>
            <SettingsPageSlot title="Appearance" hidden={activeCategory !== "appearance"}><AppearanceSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Effects" hidden={activeCategory !== "effects"}><EffectsSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Editor" hidden={activeCategory !== "editor"}><EditorSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Terminal" hidden={activeCategory !== "terminal"}><TerminalSettings /></SettingsPageSlot>
            <SettingsPageSlot title="Agents" hidden={activeCategory !== "ai"}><AgentsSettings agent={agent} /></SettingsPageSlot>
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

