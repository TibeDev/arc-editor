import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  validateSettings,
} from "./settings";
import type { AppSettings } from "./settings";
import { parseHiddenToolbarActions } from "../app/helpers";
import { parseToolbarLayout } from "../app/toolbarGroups";
import type { ToolbarLayout } from "../app/toolbarGroups";

export const PROFILE_SCHEMA_VERSION = 2;
export const PROFILE_GIST_FILE = "arc-profile.json";
export const PROFILE_GIST_DESCRIPTION = "Arc profile";
export const MAX_PROFILE_BYTES = 2 * 1024 * 1024;

export const PROFILE_STORAGE_KEYS = {
  gistId: "arc.profile.gist-id",
  revision: "arc.profile.revision",
  baseHash: "arc.profile.base-hash",
  pendingPush: "arc.profile.pending-push",
} as const;

export type GithubAccount = {
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
};

export type GithubProfileGist = {
  id: string;
  revision: string;
  updatedAt: string;
  content: string;
};

export type GithubOAuthStart = {
  attemptId: number;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  intervalSeconds: number;
};

export type GithubOAuthPoll = {
  status: "pending" | "complete";
  intervalSeconds: number;
  account: GithubAccount | null;
};

export type ProfilePlugin = {
  id: string;
  version: string;
  enabled: boolean;
};

type ExcludedSettingKey =
  | "sidebarWidth"
  | "titleBarEnabled"
  | "zoomLevel"
  | "agentSidebarHidden"
  | "resizeSmoothness"
  | "terminalFontFamily"
  | "terminalFontSize"
  | "terminalCursorStyle"
  | "terminalSelectionColor"
  | "interfaceFontFamily"
  | "fontFamily"
  | "fontSize"
  | "lineHeight"
  | "selectedTheme"
  | "appTheme"
  | "editorBackgroundImage"
  | "editorBackgroundTransparency"
  | "editorBackgroundBlur"
  | "agentSpeechToTextEnabled"
  | "agentSpeechToTextModel"
  | "agentSpeechToTextActivation"
  | "agentSpeechToTextShortcut";

type ProfileSettingKey = Exclude<keyof AppSettings, ExcludedSettingKey>;

export type ProfileSettings = Pick<AppSettings, ProfileSettingKey>;

const EXCLUDED_SETTING_KEYS = new Set<string>([
  "sidebarWidth",
  "titleBarEnabled",
  "zoomLevel",
  "agentSidebarHidden",
  "resizeSmoothness",
  "terminalFontFamily",
  "terminalFontSize",
  "terminalCursorStyle",
  "terminalSelectionColor",
  "interfaceFontFamily",
  "fontFamily",
  "fontSize",
  "lineHeight",
  "selectedTheme",
  "appTheme",
  "editorBackgroundImage",
  "editorBackgroundTransparency",
  "editorBackgroundBlur",
  "agentSpeechToTextEnabled",
  "agentSpeechToTextModel",
  "agentSpeechToTextActivation",
  "agentSpeechToTextShortcut",
]);

const PROFILE_SETTING_KEYS = (Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]).filter(
  (key): key is ProfileSettingKey => !EXCLUDED_SETTING_KEYS.has(key),
);

export type ProfileSnapshot = {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION;
  settings: ProfileSettings;
  plugins: ProfilePlugin[];
  toolbar: ToolbarLayout;
  hiddenToolbarActions: string[];
};

export type ProfileSnapshotInput = {
  settings: AppSettings;
  plugins: ProfilePlugin[];
  toolbar: ToolbarLayout;
  hiddenToolbarActions: string[];
};

export type ProfileSyncStatus = "idle" | "syncing" | "synced" | "pending" | "error";

export type ProfileMeta = {
  gistId: string;
  revision: string;
  baseHash: string;
  pendingPush: boolean;
};

export type ProfileDecisionInput = {
  gistExists: boolean;
  baseHash: string | null;
  localHash: string;
  remoteHash: string | null;
  pendingPush: boolean;
  hasLocalProfile: boolean;
};

export type ProfileDecision =
  | { kind: "create-gist"; firstLink: boolean }
  | { kind: "unchanged" }
  | { kind: "apply-remote" }
  | { kind: "push-local"; retry: boolean }
  | { kind: "conflict" }
  | { kind: "first-link-prompt" };

const TOP_LEVEL_KEYS = [
  "schemaVersion",
  "settings",
  "plugins",
  "toolbar",
  "hiddenToolbarActions",
] as const;

const LEGACY_TOP_LEVEL_KEYS = [
  ...TOP_LEVEL_KEYS,
  "themes",
  "appThemes",
] as const;

const PLUGIN_KEYS = new Set(["id", "version", "enabled"]);
const TOOLBAR_KEYS = new Set(["version", "groups", "order"]);
const TOOLBAR_GROUP_KEYS = new Set(["id", "label", "items", "icon"]);
const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  label: string,
) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} contains unsupported field "${key}".`);
    }
  }
}

function pickProfileSettings(settings: AppSettings): ProfileSettings {
  const picked = {} as ProfileSettings;
  for (const key of PROFILE_SETTING_KEYS) {
    Object.assign(picked, { [key]: settings[key] });
  }
  return picked;
}

function validateProfileSettings(value: unknown): ProfileSettings {
  if (!isRecord(value)) throw new Error("Profile settings must be an object.");
  const allowed = new Set<string>(PROFILE_SETTING_KEYS);
  rejectUnknownKeys(value, allowed, "Profile settings");
  for (const key of PROFILE_SETTING_KEYS) {
    if (!(key in value)) {
      throw new Error(`Profile settings are missing "${key}".`);
    }
  }
  return pickProfileSettings(validateSettings({ ...DEFAULT_SETTINGS, ...value }));
}

function normalizePluginList(plugins: unknown): ProfilePlugin[] {
  if (!Array.isArray(plugins)) throw new Error("Profile plugins must be an array.");
  const seen = new Set<string>();
  const normalized: ProfilePlugin[] = [];
  for (const raw of plugins) {
    if (!isRecord(raw)) throw new Error("Profile plugins contains an invalid entry.");
    rejectUnknownKeys(raw, PLUGIN_KEYS, "Profile plugin");
    if (
      typeof raw.id !== "string" ||
      !PLUGIN_ID_PATTERN.test(raw.id) ||
      typeof raw.version !== "string" ||
      !raw.version.trim() ||
      raw.version.length > 120 ||
      typeof raw.enabled !== "boolean"
    ) {
      throw new Error("Profile plugins contains an invalid entry.");
    }
    if (seen.has(raw.id)) throw new Error(`Profile plugins contains duplicate ID "${raw.id}".`);
    seen.add(raw.id);
    normalized.push({ id: raw.id, version: raw.version, enabled: raw.enabled });
  }
  return normalized.sort((left, right) => left.id.localeCompare(right.id));
}

function normalizeToolbar(toolbar: unknown): ToolbarLayout {
  if (!isRecord(toolbar)) throw new Error("Profile toolbar must be an object.");
  rejectUnknownKeys(toolbar, TOOLBAR_KEYS, "Profile toolbar");
  if (toolbar.version !== 1) throw new Error("Profile toolbar version is unsupported.");
  if (!Array.isArray(toolbar.groups) || !Array.isArray(toolbar.order)) {
    throw new Error("Profile toolbar must include groups and order.");
  }
  for (const group of toolbar.groups) {
    if (!isRecord(group)) throw new Error("Profile toolbar group is invalid.");
    rejectUnknownKeys(group, TOOLBAR_GROUP_KEYS, "Profile toolbar group");
    if (
      typeof group.id !== "string" ||
      typeof group.label !== "string" ||
      !Array.isArray(group.items) ||
      !group.items.every((item) => typeof item === "string" && item.length > 0) ||
      (group.icon !== undefined && typeof group.icon !== "string")
    ) {
      throw new Error("Profile toolbar group is invalid.");
    }
  }
  if (!toolbar.order.every((key) => typeof key === "string" && key.length > 0)) {
    throw new Error("Profile toolbar order is invalid.");
  }
  return parseToolbarLayout(JSON.stringify(toolbar), null);
}

function normalizeHiddenActions(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string" && id.length > 0)) {
    throw new Error("Profile hiddenToolbarActions must be a list of action IDs.");
  }
  return parseHiddenToolbarActions(JSON.stringify(value)).sort((left, right) =>
    left.localeCompare(right),
  );
}

export function buildProfileSnapshot(input: ProfileSnapshotInput): ProfileSnapshot {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    settings: pickProfileSettings(normalizeSettings(input.settings)),
    plugins: normalizePluginList(
      input.plugins.map((plugin) => ({
        id: plugin.id,
        version: plugin.version,
        enabled: plugin.enabled,
      })),
    ),
    toolbar: normalizeToolbar(input.toolbar),
    hiddenToolbarActions: normalizeHiddenActions(input.hiddenToolbarActions),
  };
}

export function isLegacyProfileContent(content: string): boolean {
  try {
    const raw: unknown = JSON.parse(content);
    return isRecord(raw) && raw.schemaVersion === 1;
  } catch {
    return false;
  }
}

export function parseProfileSnapshot(content: string): ProfileSnapshot {
  if (typeof content !== "string") throw new Error("Profile content must be text.");
  if (new TextEncoder().encode(content).byteLength > MAX_PROFILE_BYTES) {
    throw new Error("Profile is larger than 2 MB.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error("Profile is not valid JSON.");
  }
  if (!isRecord(raw)) throw new Error("Profile must be a JSON object.");
  const legacy = raw.schemaVersion === 1;
  if (!legacy && raw.schemaVersion !== PROFILE_SCHEMA_VERSION) {
    throw new Error("Profile schema version is unsupported.");
  }
  const keys = legacy ? LEGACY_TOP_LEVEL_KEYS : TOP_LEVEL_KEYS;
  for (const key of Object.keys(raw)) {
    if (!(keys as readonly string[]).includes(key)) {
      throw new Error(`Profile contains unsupported field "${key}".`);
    }
  }
  for (const key of keys) {
    if (!(key in raw)) throw new Error(`Profile is missing "${key}".`);
  }
  const settings = legacy
    ? pickProfileSettings(normalizeSettings(raw.settings))
    : validateProfileSettings(raw.settings);
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    settings,
    plugins: normalizePluginList(raw.plugins),
    toolbar: normalizeToolbar(raw.toolbar),
    hiddenToolbarActions: normalizeHiddenActions(raw.hiddenToolbarActions),
  };
}

type CanonicalJson =
  | string
  | number
  | boolean
  | null
  | CanonicalJson[]
  | { [key: string]: CanonicalJson };

function canonicalValue(value: unknown): CanonicalJson {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: { [key: string]: CanonicalJson } = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) sorted[key] = canonicalValue(entry);
    }
    return sorted;
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return null;
}

export function canonicalProfileJson(snapshot: ProfileSnapshot): string {
  return JSON.stringify(canonicalValue(snapshot));
}

export function oauthPollDelayMs(intervalSeconds: number): number {
  if (!Number.isFinite(intervalSeconds)) return 5000;
  return Math.max(1, Math.floor(intervalSeconds)) * 1000;
}

export async function hashProfileSnapshot(snapshot: ProfileSnapshot): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalProfileJson(snapshot));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function profileDecision(input: ProfileDecisionInput): ProfileDecision {
  if (!input.gistExists) {
    return { kind: "create-gist", firstLink: input.baseHash === null };
  }
  if (input.remoteHash === null) {
    return { kind: "conflict" };
  }
  if (input.localHash === input.remoteHash) {
    return { kind: "unchanged" };
  }
  if (input.baseHash === null) {
    return input.hasLocalProfile ? { kind: "first-link-prompt" } : { kind: "apply-remote" };
  }
  if (input.pendingPush) {
    if (input.remoteHash === input.baseHash) {
      return input.localHash === input.baseHash
        ? { kind: "unchanged" }
        : { kind: "push-local", retry: true };
    }
    if (input.localHash === input.baseHash) return { kind: "apply-remote" };
    return { kind: "conflict" };
  }
  const localChanged = input.localHash !== input.baseHash;
  const remoteChanged = input.remoteHash !== input.baseHash;
  if (!localChanged && !remoteChanged) return { kind: "unchanged" };
  if (!localChanged && remoteChanged) return { kind: "apply-remote" };
  if (localChanged && !remoteChanged) return { kind: "push-local", retry: false };
  return { kind: "conflict" };
}

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Profile metadata is best effort when storage is unavailable.
  }
}

export function readProfileMeta(): ProfileMeta {
  return {
    gistId: readStorage(PROFILE_STORAGE_KEYS.gistId),
    revision: readStorage(PROFILE_STORAGE_KEYS.revision),
    baseHash: readStorage(PROFILE_STORAGE_KEYS.baseHash),
    pendingPush: readStorage(PROFILE_STORAGE_KEYS.pendingPush) === "true",
  };
}

export function writeProfileMeta(meta: ProfileMeta): void {
  writeStorage(PROFILE_STORAGE_KEYS.gistId, meta.gistId);
  writeStorage(PROFILE_STORAGE_KEYS.revision, meta.revision);
  writeStorage(PROFILE_STORAGE_KEYS.baseHash, meta.baseHash);
  writeStorage(PROFILE_STORAGE_KEYS.pendingPush, meta.pendingPush ? "true" : "");
}
