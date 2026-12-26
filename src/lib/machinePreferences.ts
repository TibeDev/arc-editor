export type AppScreen = "editor" | "agents";
export type StartupScreen = AppScreen | "last";

export type MachinePreferences = {
  startupScreen: StartupScreen;
  lastScreen: AppScreen;
};

export const MACHINE_PREFERENCES_KEY = "arc.machine-preferences";
export const MACHINE_PREFERENCES_VERSION = 1;

export const DEFAULT_MACHINE_PREFERENCES: MachinePreferences = {
  startupScreen: "editor",
  lastScreen: "editor",
};

function isAppScreen(value: unknown): value is AppScreen {
  return value === "editor" || value === "agents";
}

function isStartupScreen(value: unknown): value is StartupScreen {
  return value === "last" || isAppScreen(value);
}

export function normalizeMachinePreferences(value: unknown): MachinePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_MACHINE_PREFERENCES };
  }
  const record = value as Record<string, unknown>;
  return {
    startupScreen: isStartupScreen(record.startupScreen)
      ? record.startupScreen
      : DEFAULT_MACHINE_PREFERENCES.startupScreen,
    lastScreen: isAppScreen(record.lastScreen)
      ? record.lastScreen
      : DEFAULT_MACHINE_PREFERENCES.lastScreen,
  };
}

export function parseMachinePreferences(raw: string | null): MachinePreferences {
  if (!raw) return { ...DEFAULT_MACHINE_PREFERENCES };
  try {
    return normalizeMachinePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MACHINE_PREFERENCES };
  }
}

export function loadMachinePreferences(): MachinePreferences {
  try {
    return parseMachinePreferences(localStorage.getItem(MACHINE_PREFERENCES_KEY));
  } catch {
    return { ...DEFAULT_MACHINE_PREFERENCES };
  }
}

export function saveMachinePreferences(preferences: MachinePreferences): void {
  try {
    localStorage.setItem(
      MACHINE_PREFERENCES_KEY,
      JSON.stringify({
        version: MACHINE_PREFERENCES_VERSION,
        startupScreen: preferences.startupScreen,
        lastScreen: preferences.lastScreen,
      }),
    );
  } catch {
    // Storage can be unavailable in restricted webviews.
  }
}

export function resolveStartupScreen(preferences: MachinePreferences): AppScreen {
  return preferences.startupScreen === "last"
    ? preferences.lastScreen
    : preferences.startupScreen;
}
