import { isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readDir,
  readTextFile,
  remove,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useState } from "react";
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
  APP_THEMES,
  BUILTIN_THEMES,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  normalizeThemeDefinition,
  themeCss,
} from "../../lib/settings";
import type {
  AppSettings,
  AppThemeDefinition,
  ThemeDefinition,
} from "../../lib/settings";
import { revealThemeChange } from "../../lib/themeReveal";
import { showArcDialog } from "../../lib/dialog";

export function useThemes({
  settings,
  setSettings,
  commitSettings,
  themeMakerOpen,
  setThemeMakerOpen,
  settingsOpen,
  setSettingsOpen,
  setMessage,
}: {
  settings: AppSettings;
  setSettings: (update: (current: AppSettings) => AppSettings) => void;
  commitSettings: (patch: Partial<AppSettings>) => void;
  themeMakerOpen: boolean;
  setThemeMakerOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [themes, setThemes] = useState<ThemeDefinition[]>(BUILTIN_THEMES);
  const [customThemeIds, setCustomThemeIds] = useState<Set<string>>(new Set());
  const [appThemes, setAppThemes] = useState<AppThemeDefinition[]>(APP_THEMES);
  const [customAppThemeIds, setCustomAppThemeIds] = useState<Set<string>>(
    new Set(),
  );
  const [colorThemesReady, setColorThemesReady] = useState(false);
  const [appThemesReady, setAppThemesReady] = useState(false);
  const [themePreview, setThemePreview] = useState<ThemeDefinition | null>(
    null,
  );

  const reloadColorThemes = useCallback(async () => {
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
        setThemes([...merged.values()]);
        setCustomThemeIds(
          new Set(
            saved
              .filter(
                (theme) =>
                  !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id),
              )
              .map((theme) => theme.id),
          ),
        );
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
      setThemes([...merged.values()]);
      setCustomThemeIds(
        new Set(
          loaded
            .filter(
              (theme) =>
                !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id),
            )
            .map((theme) => theme.id),
        ),
      );
    } finally {
      setColorThemesReady(true);
    }
  }, []);

  const reloadAppThemeList = useCallback(async (options?: {
    preserveSelection?: boolean;
  }) => {
    try {
      const loaded = await loadAppThemes();
      const custom = loaded.filter(
        (theme) => !APP_THEMES.some((builtin) => builtin.id === theme.id),
      );
      const merged = [...APP_THEMES, ...custom];
      setAppThemes(merged);
      setCustomAppThemeIds(new Set(custom.map((theme) => theme.id)));
      setAppThemeRegistry(merged);
      if (!options?.preserveSelection) {
        setSettings((current) =>
          merged.some((theme) => theme.id === current.appTheme)
            ? current
            : { ...current, appTheme: DEFAULT_SETTINGS.appTheme },
        );
      }
    } finally {
      setAppThemesReady(true);
    }
  }, [setSettings]);

  const refreshThemes = async () => {
    try {
      await Promise.all([reloadColorThemes(), reloadAppThemeList()]);
      setMessage("Themes refreshed.");
    } catch (error) {
      setMessage(`Could not refresh themes: ${String(error)}`);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- Loads saved themes on mount.
    void reloadColorThemes().catch(() => undefined);
  }, [reloadColorThemes]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- Loads saved app themes on mount.
    void reloadAppThemeList().catch(() => undefined);
  }, [reloadAppThemeList]);

  const savedActiveTheme =
    themes.find((entry) => entry.id === settings.selectedTheme) ??
    DEFAULT_THEME;
  const activeTheme =
    themeMakerOpen && themePreview ? themePreview : savedActiveTheme;
  const updateSettings = (patch: Partial<AppSettings>) => {
    const themeChanged =
      ("selectedTheme" in patch &&
        patch.selectedTheme !== settings.selectedTheme) ||
      ("appTheme" in patch && patch.appTheme !== settings.appTheme);
    if (settings.themeTransitionEnabled && themeChanged && !settingsOpen)
      void revealThemeChange(
        () => commitSettings(patch),
        (
          themes.find(
            (theme) =>
              theme.id === (patch.selectedTheme ?? settings.selectedTheme),
          ) ?? DEFAULT_THEME
        ).colors,
      );
    else commitSettings(patch);
  };

  const handleThemePreview = useCallback(
    (theme: ThemeDefinition | null) => setThemePreview(theme),
    [],
  );
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- Clears the theme preview when the editor closes.
    if (!themeMakerOpen) setThemePreview(null);
  }, [themeMakerOpen]);
  const activeAppTheme =
    appThemes.find((theme) => theme.id === settings.appTheme) ?? APP_THEMES[0];
  const customAppThemeCss = useMemo(
    () =>
      appThemes
        .filter((theme) => theme.source === "custom" && theme.css)
        .map((theme) => theme.css)
        .join("\n"),
    [appThemes],
  );
  const dynamicThemeCss = useMemo(
    () => themeCss(activeTheme, settings),
    [activeTheme, settings],
  );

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
    setThemes((current) =>
      current.some((entry) => entry.id === theme.id)
        ? current.map((entry) => (entry.id === theme.id ? theme : entry))
        : [...current, theme],
    );
    if (custom) setCustomThemeIds((current) => new Set([...current, theme.id]));
  };

  const replaceCustomThemes = useCallback(
    async (desired: ThemeDefinition[]) => {
      const normalized: ThemeDefinition[] = [];
      const seen = new Set<string>();
      for (const value of desired) {
        const theme = normalizeThemeDefinition(value);
        if (!theme) throw new Error("Profile contains an invalid color theme.");
        if (BUILTIN_THEMES.some((builtin) => builtin.id === theme.id)) {
          throw new Error(`Color theme ID ${theme.id} is reserved by a built-in theme.`);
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
          if (seen.has(id) || BUILTIN_THEMES.some((builtin) => builtin.id === id)) continue;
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
          if (seen.has(id) || BUILTIN_THEMES.some((builtin) => builtin.id === id)) continue;
          localStorage.removeItem(key);
        }
        for (const theme of normalized) {
          localStorage.setItem(`arc.theme.${theme.id}`, JSON.stringify(theme));
        }
      }
      await reloadColorThemes();
    },
    [reloadColorThemes],
  );

  const replaceCustomAppThemes = useCallback(
    async (desired: AppThemeDefinition[]) => {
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
        if (!theme) throw new Error("Profile contains an invalid app theme manifest.");
        if (APP_THEMES.some((builtin) => builtin.id === theme.id)) {
          throw new Error(`App theme ID ${theme.id} is reserved by a built-in app theme.`);
        }
        const validation = validateAppThemeCss(theme.css ?? "", theme.id);
        if (!validation.ok) {
          throw new Error(`Invalid app theme CSS for ${theme.id}: ${validation.reason}.`);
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
          if (seen.has(id) || APP_THEMES.some((builtin) => builtin.id === id)) continue;
          await remove(await join(appThemesPath, id), { recursive: true });
        }
      } else {
        for (const key of Object.keys(localStorage)) {
          if (!key.startsWith("arc.app-theme.")) continue;
          const id = key.slice("arc.app-theme.".length);
          if (seen.has(id) || APP_THEMES.some((builtin) => builtin.id === id)) continue;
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
    },
    [reloadAppThemeList],
  );

  const persistTheme = async (theme: ThemeDefinition, custom: boolean) => {
    const saved = { ...theme, name: theme.name.trim() };
    try {
      await saveThemeFile(saved, custom);
      updateSettings({ selectedTheme: saved.id });
      setThemeMakerOpen(false);
      setSettingsOpen(false);
      setThemePreview(null);
      setMessage(`Saved theme: ${saved.name}`);
    } catch (error) {
      setMessage(`Could not save theme: ${String(error)}`);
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
    const replacing = themes.some((existing) => existing.id === theme.id);
    const choice = await showArcDialog({
      title: replacing ? `Replace theme ${theme.name}?` : `Install theme ${theme.name}?`,
      message: replacing
        ? "The existing custom theme with this ID is replaced."
        : "The theme is installed and selected as the editor theme.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: replacing ? "Replace" : "Install", value: "install", primary: !replacing, danger: replacing },
      ],
    });
    if (choice !== "install") return;
    await saveThemeFile(theme, true);
    updateSettings({ selectedTheme: theme.id });
    setMessage(`Installed and enabled theme: ${theme.name}`);
  };

  const createTheme = async (theme: ThemeDefinition, name: string) => {
    if (
      themes.some(
        (entry) =>
          entry.name.trim().toLowerCase() === name.trim().toLowerCase(),
      )
    ) {
      setMessage(`A theme named “${name}” already exists.`);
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
    const theme = themes.find((entry) => entry.id === id);
    if (!theme || !customThemeIds.has(id)) return;
    try {
      if (isTauri())
        await remove(await join(await appDataDir(), "themes", id), {
          recursive: true,
        });
      else localStorage.removeItem(`arc.theme.${id}`);
      setThemes((current) => current.filter((entry) => entry.id !== id));
      setCustomThemeIds(
        (current) => new Set([...current].filter((entry) => entry !== id)),
      );
      if (settings.selectedTheme === id)
        updateSettings({ selectedTheme: DEFAULT_THEME.id });
    } catch (error) {
      setMessage(`Could not remove theme: ${String(error)}`);
    }
  };

  const deleteAppTheme = async (id: string) => {
    const theme = appThemes.find((entry) => entry.id === id);
    if (!theme || !customAppThemeIds.has(id)) return;
    try {
      await deleteAppThemeFiles(id);
      const next = appThemes.filter((entry) => entry.id !== id);
      setAppThemes(next);
      setCustomAppThemeIds(
        (current) => new Set([...current].filter((entry) => entry !== id)),
      );
      setAppThemeRegistry(next);
      if (settings.appTheme === id)
        updateSettings({ appTheme: DEFAULT_SETTINGS.appTheme });
    } catch (error) {
      setMessage(`Could not remove app theme: ${String(error)}`);
    }
  };

  const createAppTheme = async (draft: AppThemeDraft): Promise<AppThemeDefinition> => {
    const baseId = appThemeBaseId(draft.name);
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
    updateSettings({ appTheme: theme.id });
    setMessage(`Created app theme: ${theme.name}`);
    return theme;
  };

  const openAppThemesFolder = async () => {
    if (!isTauri()) {
      setMessage("App theme folders are available in Arc desktop.");
      return;
    }
    try {
      const folder = await join(await appDataDir(), "app-themes");
      await mkdir(folder, { recursive: true });
      await openFolder(folder);
    } catch (error) {
      setMessage(`Could not open app themes folder: ${String(error)}`);
    }
  };

  const openThemeFolder = async (theme: ThemeDefinition) => {
    if (!isTauri()) {
      setMessage("Theme folders are available in Arc desktop.");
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
      setMessage(`Could not open theme folder: ${String(error)}`);
    }
  };

  return {
    themes,
    customThemeIds,
    appThemes,
    customAppThemeIds,
    themePreview,
    themesReady: colorThemesReady && appThemesReady,
    setThemePreview,
    activeTheme,
    activeAppTheme,
    customAppThemeCss,
    dynamicThemeCss,
    handleThemePreview,
    updateSettings,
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
    reloadColorThemes,
    reloadAppThemeList,
  };
}
