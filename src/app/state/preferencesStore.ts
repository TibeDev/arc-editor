import { isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readDir,
  readFile,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { extensionOf } from "../../lib/files";
import {
  deleteAppTheme as deleteAppThemeFiles,
  loadAppThemes,
  normalizeAppThemeDefinition,
  saveAppTheme,
  setAppThemeRegistry,
  validateAppThemeCss,
} from "../../lib/appThemes";
import { appThemeBaseId, generateAppTheme } from "../../lib/appThemeGenerator";
import type { AppThemeDraft } from "../../lib/appThemeGenerator";
import { fetchPluginFiles } from "../../lib/marketplace";
import type { MarketplaceEntry } from "../../lib/marketplace";
import { openFolder } from "../../lib/openFolder";
import {
  APP_SETTINGS_VERSION,
  APP_THEMES,
  BUILTIN_THEMES,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  loadSettings,
  normalizeThemeDefinition,
  themeCss,
} from "../../lib/settings";
import type {
  AppSettings,
  AppThemeDefinition,
  ThemeDefinition,
} from "../../lib/settings";
import { showArcDialog } from "../../lib/dialog";
import { IMAGE_MIME } from "../helpers";
import { createStore } from "./store";
import type { Store } from "./store";
import type { ShellStore } from "./shellStore";

export type PreferencesState = {
  settings: AppSettings;
  editorBackgroundUrl: string;
  themes: ThemeDefinition[];
  customThemeIds: Set<string>;
  appThemes: AppThemeDefinition[];
  customAppThemeIds: Set<string>;
  themesReady: boolean;
  themePreview: ThemeDefinition | null;
};

export function createPreferencesStore(shell: ShellStore) {
  const store: Store<PreferencesState> = createStore<PreferencesState>({
    settings: loadSettings(),
    editorBackgroundUrl: "",
    themes: BUILTIN_THEMES,
    customThemeIds: new Set<string>(),
    appThemes: APP_THEMES,
    customAppThemeIds: new Set<string>(),
    themesReady: false,
    themePreview: null,
  });
  let saveTimer: number | undefined;
  let backgroundGeneration = 0;
  let backgroundObjectUrl = "";
  let colorThemesReady = false;
  let appThemesReady = false;

  const updateThemesReady = () => {
    const ready = colorThemesReady && appThemesReady;
    if (store.getState().themesReady !== ready)
      store.setState({ themesReady: ready });
  };

  const commitSettings = (patch: Partial<AppSettings>) => {
    const current = store.getState().settings;
    const next = { ...current, ...patch };
    store.setState({ settings: next });
    if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          "arc.settings",
          JSON.stringify({
            ...store.getState().settings,
            version: APP_SETTINGS_VERSION,
          }),
        );
      } catch {
        // Storage can be unavailable during shutdown or in a full profile.
      }
    }, 250);
    if ("editorBackgroundImage" in patch)
      void loadEditorBackground(next.editorBackgroundImage);
  };

  const setSettings = (
    update: AppSettings | ((current: AppSettings) => AppSettings),
  ) => {
    commitSettings(
      typeof update === "function"
        ? update(store.getState().settings)
        : update,
    );
  };

  const loadEditorBackground = async (path: string) => {
    const generation = ++backgroundGeneration;
    const previous = backgroundObjectUrl;
    backgroundObjectUrl = "";
    if (previous) URL.revokeObjectURL(previous);
    if (store.getState().editorBackgroundUrl)
      store.setState({ editorBackgroundUrl: "" });
    if (!path) return;
    try {
      const bytes = await readFile(path);
      if (generation !== backgroundGeneration) return;
      const mime =
        IMAGE_MIME[extensionOf(path)] ?? "application/octet-stream";
      const objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      if (generation !== backgroundGeneration) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      backgroundObjectUrl = objectUrl;
      store.setState({ editorBackgroundUrl: objectUrl });
    } catch {
      // Unreadable or missing image falls back to the theme background.
    }
  };

  const reloadColorThemes = async () => {
    try {
      if (!isTauri()) {
        const saved = Object.keys(localStorage)
          .filter((key) => key.startsWith("arc.theme."))
          .flatMap((key) => {
            try {
              const value: unknown = JSON.parse(
                localStorage.getItem(key) ?? "null",
              );
              const theme = normalizeThemeDefinition(value);
              return theme ? [theme] : [];
            } catch {
              return [];
            }
          });
        const merged = new Map(BUILTIN_THEMES.map((theme) => [theme.id, theme]));
        saved.forEach((theme) => merged.set(theme.id, theme));
        store.setState({
          themes: [...merged.values()],
          customThemeIds: new Set(
            saved
              .filter(
                (theme) =>
                  !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id),
              )
              .map((theme) => theme.id),
          ),
        });
        return;
      }
      const themesPath = await join(await appDataDir(), "themes");
      const entries = await readDir(themesPath).catch(() => []);
      const loaded = (
        await Promise.all(
          entries.map(async (entry): Promise<ThemeDefinition | null> => {
            if (!entry.isDirectory) return null;
            try {
              const path = await join(themesPath, entry.name, "theme.json");
              const value: unknown = JSON.parse(await readTextFile(path));
              return normalizeThemeDefinition(value);
            } catch {
              return null;
            }
          }),
        )
      ).filter((theme): theme is ThemeDefinition => theme !== null);
      const merged = new Map(BUILTIN_THEMES.map((theme) => [theme.id, theme]));
      loaded.forEach((theme) => merged.set(theme.id, theme));
      store.setState({
        themes: [...merged.values()],
        customThemeIds: new Set(
          loaded
            .filter(
              (theme) =>
                !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id),
            )
            .map((theme) => theme.id),
        ),
      });
    } finally {
      colorThemesReady = true;
      updateThemesReady();
    }
  };

  const reloadAppThemeList = async (options?: {
    preserveSelection?: boolean;
  }) => {
    try {
      const loaded = await loadAppThemes();
      const custom = loaded.filter(
        (theme) => !APP_THEMES.some((builtin) => builtin.id === theme.id),
      );
      const merged = [...APP_THEMES, ...custom];
      store.setState({
        appThemes: merged,
        customAppThemeIds: new Set(custom.map((theme) => theme.id)),
      });
      setAppThemeRegistry(merged);
      if (!options?.preserveSelection) {
        setSettings((current) =>
          merged.some((theme) => theme.id === current.appTheme)
            ? current
            : { ...current, appTheme: DEFAULT_SETTINGS.appTheme },
        );
      }
    } finally {
      appThemesReady = true;
      updateThemesReady();
    }
  };

  const saveThemeFile = async (theme: ThemeDefinition, custom: boolean) => {
    if (isTauri()) {
      const themePath = await join(await appDataDir(), "themes", theme.id);
      await mkdir(themePath, { recursive: true });
      await writeTextFile(
        await join(themePath, "theme.json"),
        JSON.stringify(theme, null, 2),
      );
    } else {
      localStorage.setItem(`arc.theme.${theme.id}`, JSON.stringify(theme));
    }
    const current = store.getState();
    const themes = current.themes.some((entry) => entry.id === theme.id)
      ? current.themes.map((entry) => (entry.id === theme.id ? theme : entry))
      : [...current.themes, theme];
    store.setState({
      themes,
      customThemeIds: custom
        ? new Set([...current.customThemeIds, theme.id])
        : current.customThemeIds,
    });
  };

  const reloadColorThemesAction = async () => {
    await reloadColorThemes();
  };

  const reloadAppThemeListAction = async (options?: {
    preserveSelection?: boolean;
  }) => {
    await reloadAppThemeList(options);
  };

  const replaceCustomThemes = async (desired: ThemeDefinition[]) => {
    const normalized: ThemeDefinition[] = [];
    const seen = new Set<string>();
    for (const value of desired) {
      const theme = normalizeThemeDefinition(value);
      if (!theme) throw new Error("Profile contains an invalid color theme.");
      if (BUILTIN_THEMES.some((builtin) => builtin.id === theme.id)) {
        throw new Error(
          `Color theme ID ${theme.id} is reserved by a built-in theme.`,
        );
      }
      if (seen.has(theme.id)) {
        throw new Error(`Profile contains duplicate color theme ${theme.id}.`);
      }
      seen.add(theme.id);
      normalized.push(theme);
    }
    if (isTauri()) {
      const themesPath = await join(await appDataDir(), "themes");
      await mkdir(themesPath, { recursive: true });
      const entries = await readDir(themesPath).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory) continue;
        const id = entry.name;
        if (seen.has(id) || BUILTIN_THEMES.some((builtin) => builtin.id === id))
          continue;
        await remove(await join(themesPath, id), { recursive: true });
      }
      for (const theme of normalized) {
        const folder = await join(themesPath, theme.id);
        await mkdir(folder, { recursive: true });
        await writeTextFile(
          await join(folder, "theme.json"),
          JSON.stringify(theme, null, 2),
        );
      }
    } else {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith("arc.theme.")) continue;
        const id = key.slice("arc.theme.".length);
        if (seen.has(id) || BUILTIN_THEMES.some((builtin) => builtin.id === id))
          continue;
        localStorage.removeItem(key);
      }
      for (const theme of normalized) {
        localStorage.setItem(`arc.theme.${theme.id}`, JSON.stringify(theme));
      }
    }
    await reloadColorThemes();
  };

  const replaceCustomAppThemes = async (desired: AppThemeDefinition[]) => {
    const normalized: AppThemeDefinition[] = [];
    const seen = new Set<string>();
    for (const value of desired) {
      const theme = normalizeAppThemeDefinition(
        {
          id: value.id,
          name: value.name,
          description: value.description,
          tags: value.tags,
          interfaceFont: value.interfaceFont,
          editorFont: value.editorFont,
          terminalFont: value.terminalFont,
          defaultColorTheme: value.defaultColorTheme,
        },
        value.css ?? "",
      );
      if (!theme)
        throw new Error("Profile contains an invalid app theme manifest.");
      if (APP_THEMES.some((builtin) => builtin.id === theme.id)) {
        throw new Error(
          `App theme ID ${theme.id} is reserved by a built-in app theme.`,
        );
      }
      const validation = validateAppThemeCss(theme.css ?? "", theme.id);
      if (!validation.ok) {
        throw new Error(
          `Invalid app theme CSS for ${theme.id}: ${validation.reason}.`,
        );
      }
      if (seen.has(theme.id)) {
        throw new Error(`Profile contains duplicate app theme ${theme.id}.`);
      }
      seen.add(theme.id);
      normalized.push(theme);
    }
    if (isTauri()) {
      const appThemesPath = await join(await appDataDir(), "app-themes");
      const entries = await readDir(appThemesPath).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory) continue;
        const id = entry.name;
        if (seen.has(id) || APP_THEMES.some((builtin) => builtin.id === id))
          continue;
        await remove(await join(appThemesPath, id), { recursive: true });
      }
    } else {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith("arc.app-theme.")) continue;
        const id = key.slice("arc.app-theme.".length);
        if (seen.has(id) || APP_THEMES.some((builtin) => builtin.id === id))
          continue;
        localStorage.removeItem(key);
      }
    }
    for (const theme of normalized) {
      await saveAppTheme(
        {
          id: theme.id,
          name: theme.name,
          description: theme.description,
          tags: theme.tags,
          interfaceFont: theme.interfaceFont,
          editorFont: theme.editorFont,
          terminalFont: theme.terminalFont,
          defaultColorTheme: theme.defaultColorTheme,
        },
        theme.css ?? "",
      );
    }
    await reloadAppThemeList({ preserveSelection: true });
  };

  const refreshThemes = async () => {
    try {
      await Promise.all([reloadColorThemes(), reloadAppThemeList()]);
      shell.setMessage("Themes refreshed.");
    } catch (error) {
      shell.setMessage(`Could not refresh themes: ${String(error)}`);
    }
  };

  const persistTheme = async (theme: ThemeDefinition, custom: boolean) => {
    const saved = { ...theme, name: theme.name.trim() };
    try {
      await saveThemeFile(saved, custom);
      commitSettings({ selectedTheme: saved.id });
      shell.setThemeMakerOpen(false);
      shell.setSettingsOpen(false);
      store.setState({ themePreview: null });
      shell.setMessage(`Saved theme: ${saved.name}`);
    } catch (error) {
      shell.setMessage(`Could not save theme: ${String(error)}`);
    }
  };

  const installMarketplaceTheme = async (entry: MarketplaceEntry) => {
    const files = await fetchPluginFiles(entry);
    const themeBytes = files.get("theme.json");
    if (!themeBytes) throw new Error("Theme package is missing theme.json.");
    const theme = normalizeThemeDefinition(
      JSON.parse(new TextDecoder().decode(themeBytes)),
    );
    if (!theme)
      throw new Error("Theme package contains an invalid theme.json.");
    if (theme.id !== entry.id)
      throw new Error("Theme ID does not match the marketplace entry.");
    if (BUILTIN_THEMES.some((builtin) => builtin.id === theme.id)) {
      throw new Error(
        `“${theme.name}” uses an ID reserved by a built-in theme.`,
      );
    }
    const replacing = store
      .getState()
      .themes.some((existing) => existing.id === theme.id);
    const choice = await showArcDialog({
      title: replacing
        ? `Replace theme ${theme.name}?`
        : `Install theme ${theme.name}?`,
      message: replacing
        ? "The existing custom theme with this ID is replaced."
        : "The theme is installed and selected as the editor theme.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        {
          label: replacing ? "Replace" : "Install",
          value: "install",
          primary: !replacing,
          danger: replacing,
        },
      ],
    });
    if (choice !== "install") return;
    await saveThemeFile(theme, true);
    commitSettings({ selectedTheme: theme.id });
    shell.setMessage(`Installed and enabled theme: ${theme.name}`);
  };

  const createTheme = async (theme: ThemeDefinition, name: string) => {
    const themes = store.getState().themes;
    if (
      themes.some(
        (entry) =>
          entry.name.trim().toLowerCase() === name.trim().toLowerCase(),
      )
    ) {
      shell.setMessage(`A theme named “${name}” already exists.`);
      return;
    }
    const baseId =
      name
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, "-")
        .replaceAll(/^-|-$/g, "") || "custom-theme";
    let id = baseId;
    let suffix = 2;
    while (
      themes.some((entry) => entry.id === id) ||
      BUILTIN_THEMES.some((entry) => entry.id === id)
    )
      id = `${baseId}-${suffix++}`;
    await persistTheme({ ...theme, id, name: name.trim() }, true);
  };

  const deleteTheme = async (id: string) => {
    const { themes, customThemeIds, settings } = store.getState();
    const theme = themes.find((entry) => entry.id === id);
    if (!theme || !customThemeIds.has(id)) return;
    try {
      if (isTauri())
        await remove(await join(await appDataDir(), "themes", id), {
          recursive: true,
        });
      else localStorage.removeItem(`arc.theme.${id}`);
      store.setState({
        themes: store.getState().themes.filter((entry) => entry.id !== id),
        customThemeIds: new Set(
          [...store.getState().customThemeIds].filter(
            (entry) => entry !== id,
          ),
        ),
      });
      if (settings.selectedTheme === id)
        commitSettings({ selectedTheme: DEFAULT_THEME.id });
    } catch (error) {
      shell.setMessage(`Could not remove theme: ${String(error)}`);
    }
  };

  const deleteAppTheme = async (id: string) => {
    const { appThemes, customAppThemeIds, settings } = store.getState();
    const theme = appThemes.find((entry) => entry.id === id);
    if (!theme || !customAppThemeIds.has(id)) return;
    try {
      await deleteAppThemeFiles(id);
      const next = store
        .getState()
        .appThemes.filter((entry) => entry.id !== id);
      store.setState({
        appThemes: next,
        customAppThemeIds: new Set(
          [...store.getState().customAppThemeIds].filter(
            (entry) => entry !== id,
          ),
        ),
      });
      setAppThemeRegistry(next);
      if (settings.appTheme === id)
        commitSettings({ appTheme: DEFAULT_SETTINGS.appTheme });
    } catch (error) {
      shell.setMessage(`Could not remove app theme: ${String(error)}`);
    }
  };

  const createAppTheme = async (
    draft: AppThemeDraft,
  ): Promise<AppThemeDefinition> => {
    const baseId = appThemeBaseId(draft.name);
    const appThemes = store.getState().appThemes;
    let id = baseId;
    let suffix = 2;
    while (
      appThemes.some((entry) => entry.id === id) ||
      APP_THEMES.some((entry) => entry.id === id)
    )
      id = `${baseId}-${suffix++}`;
    const { manifest, css } = generateAppTheme(id, draft);
    const theme = await saveAppTheme(manifest, css);
    await reloadAppThemeList();
    commitSettings({ appTheme: theme.id });
    shell.setMessage(`Created app theme: ${theme.name}`);
    return theme;
  };

  const openAppThemesFolder = async () => {
    if (!isTauri()) {
      shell.setMessage("App theme folders are available in Arc desktop.");
      return;
    }
    try {
      const folder = await join(await appDataDir(), "app-themes");
      await mkdir(folder, { recursive: true });
      await openFolder(folder);
    } catch (error) {
      shell.setMessage(`Could not open app themes folder: ${String(error)}`);
    }
  };

  const openThemeFolder = async (theme: ThemeDefinition) => {
    if (!isTauri()) {
      shell.setMessage("Theme folders are available in Arc desktop.");
      return;
    }
    try {
      const folder = await join(await appDataDir(), "themes", theme.id);
      await mkdir(folder, { recursive: true });
      const file = await join(folder, "theme.json");
      if (!(await exists(file)))
        await writeTextFile(file, JSON.stringify(theme, null, 2));
      await openFolder(folder);
    } catch (error) {
      shell.setMessage(`Could not open theme folder: ${String(error)}`);
    }
  };

  const selectors = {
    getSettings: () => store.getState().settings,
    getSettingsRef: () => ({ current: store.getState().settings }),
    getActiveTheme: () => {
      const state = store.getState();
      const saved =
        state.themes.find(
          (entry) => entry.id === state.settings.selectedTheme,
        ) ?? DEFAULT_THEME;
      return shell.getState().themeMakerOpen && state.themePreview
        ? state.themePreview
        : saved;
    },
    getActiveAppTheme: () =>
      store
        .getState()
        .appThemes.find(
          (theme) => theme.id === store.getState().settings.appTheme,
        ) ?? APP_THEMES[0],
    getDynamicThemeCss: () =>
      themeCss(selectors.getActiveTheme(), store.getState().settings),
    getCustomAppThemeCss: () =>
      store
        .getState()
        .appThemes.filter((theme) => theme.source === "custom" && theme.css)
        .map((theme) => theme.css)
        .join("\n"),
  };

  void loadEditorBackground(store.getState().settings.editorBackgroundImage);
  void reloadColorThemes().catch(() => undefined);
  void reloadAppThemeList().catch(() => undefined);

  return {
    ...store,
    ...selectors,
    getSettingsRef: () => store.getState().settings,
    commitSettings,
    updateSettings: commitSettings,
    setSettings,
    loadEditorBackground,
    reloadColorThemes: reloadColorThemesAction,
    reloadAppThemeList: reloadAppThemeListAction,
    refreshThemes,
    persistTheme,
    installMarketplaceTheme,
    createTheme,
    createAppTheme,
    deleteTheme,
    deleteAppTheme,
    openAppThemesFolder,
    openThemeFolder,
    saveThemeFile,
    replaceCustomThemes,
    replaceCustomAppThemes,
    setThemePreview(theme: ThemeDefinition | null) {
      store.setState({ themePreview: theme });
    },
  };
}

export type PreferencesStore = ReturnType<typeof createPreferencesStore>;
