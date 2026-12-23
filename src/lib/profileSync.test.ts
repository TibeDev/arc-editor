import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_PROFILE_BYTES,
  PROFILE_STORAGE_KEYS,
  buildProfileSnapshot,
  canonicalProfileJson,
  hashProfileSnapshot,
  oauthPollDelayMs,
  parseProfileSnapshot,
  profileDecision,
  readProfileMeta,
  writeProfileMeta,
} from "./profileSync";
import type { ProfileSnapshot, ProfileSnapshotInput } from "./profileSync";
import { normalizeAppThemeDefinition } from "./appThemes";
import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  normalizeThemeDefinition,
  validateSettings,
} from "./settings";
import { parseToolbarLayout } from "../app/toolbarGroups";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
    clear: () => storage.clear(),
  });
});

const theme = normalizeThemeDefinition({
  id: "ocean",
  name: "Ocean",
  colors: DEFAULT_THEME.colors,
})!;
const secondTheme = normalizeThemeDefinition({
  id: "amber",
  name: "Amber",
  colors: DEFAULT_THEME.colors,
})!;
const appTheme = normalizeAppThemeDefinition(
  {
    id: "ocean-ui",
    name: "Ocean UI",
    description: "A custom app theme.",
    tags: ["Custom"],
    interfaceFont: "",
    editorFont: "",
    terminalFont: "",
    defaultColorTheme: "ocean",
  },
  ".app-theme-ocean-ui { color: var(--app-text); }",
)!;
const toolbar = parseToolbarLayout(
  JSON.stringify({
    version: 1,
    groups: [{ id: "g1", label: "Main", items: ["run", "github"] }],
    order: ["terminal", "group:g1"],
  }),
);

function snapshotInput(overrides: Partial<ProfileSnapshotInput> = {}): ProfileSnapshotInput {
  return {
    settings: { ...DEFAULT_SETTINGS, selectedTheme: "ocean", appTheme: "ocean-ui" },
    themes: [secondTheme, theme],
    appThemes: [appTheme],
    plugins: [
      { id: "zeta", version: "2.0.0", enabled: false },
      { id: "alpha", version: "1.0.0", enabled: true },
    ],
    toolbar,
    hiddenToolbarActions: ["plugin:b", "plugin:a", "plugin:a"],
    ...overrides,
  };
}

function snapshotContent(): string {
  return canonicalProfileJson(buildProfileSnapshot(snapshotInput()));
}

describe("profile snapshot", () => {
  it("serializes canonical key order and stable hashes", async () => {
    const first = buildProfileSnapshot(snapshotInput());
    const second = buildProfileSnapshot(
      snapshotInput({
        themes: [theme, secondTheme],
        plugins: [
          { id: "alpha", version: "1.0.0", enabled: true },
          { id: "zeta", version: "2.0.0", enabled: false },
        ],
        hiddenToolbarActions: ["plugin:a", "plugin:b"],
      }),
    );
    expect(first.themes.map((entry) => entry.id)).toEqual(["amber", "ocean"]);
    expect(first.plugins.map((entry) => entry.id)).toEqual(["alpha", "zeta"]);
    expect(first.hiddenToolbarActions).toEqual(["plugin:a", "plugin:b"]);
    expect(canonicalProfileJson(first)).toBe(canonicalProfileJson(second));
    expect(Object.keys(JSON.parse(canonicalProfileJson(first)))).toEqual([
      "appThemes",
      "hiddenToolbarActions",
      "plugins",
      "schemaVersion",
      "settings",
      "themes",
      "toolbar",
    ]);
    expect(await hashProfileSnapshot(first)).toBe(await hashProfileSnapshot(second));
    const changed = buildProfileSnapshot(
      snapshotInput({ plugins: [{ id: "alpha", version: "1.0.0", enabled: false }] }),
    );
    expect(await hashProfileSnapshot(changed)).not.toBe(await hashProfileSnapshot(first));
  });

  it("parses valid snapshots and rejects malformed or unsafe input", () => {
    const content = snapshotContent();
    const parsed = parseProfileSnapshot(content);
    expect(parsed.settings.selectedTheme).toBe("ocean");
    expect(parsed.themes.map((entry) => entry.id)).toEqual(["amber", "ocean"]);
    expect(parsed.appThemes[0].css).toContain(".app-theme-ocean-ui");
    expect(parsed.plugins).toHaveLength(2);
    expect(parsed.toolbar.groups[0].label).toBe("Main");

    expect(() => parseProfileSnapshot("not json")).toThrow("not valid JSON");
    expect(() => parseProfileSnapshot(JSON.stringify({ ...parsed, schemaVersion: 2 }))).toThrow(
      "schema version",
    );
    const { toolbar: _toolbar, ...missing } = parsed;
    expect(() => parseProfileSnapshot(JSON.stringify(missing))).toThrow('missing "toolbar"');
    expect(() =>
      parseProfileSnapshot(JSON.stringify({ ...parsed, workspace: "/tmp/private" })),
    ).toThrow('unsupported field "workspace"');
    expect(() => parseProfileSnapshot(`${content}${" ".repeat(MAX_PROFILE_BYTES)}`)).toThrow(
      "larger than 2 MB",
    );
    expect(() =>
      parseProfileSnapshot(JSON.stringify({ ...parsed, hiddenToolbarActions: ["", 2] })),
    ).toThrow("hiddenToolbarActions");
  });

  it("excludes non-whitelisted data from snapshots", () => {
    const input = snapshotInput({
      settings: {
        ...DEFAULT_SETTINGS,
        selectedTheme: "ocean",
        appTheme: "ocean-ui",
        workspace: "/secret/workspace",
        token: "ghp_secret",
      } as ProfileSnapshotInput["settings"],
    });
    const snapshot = buildProfileSnapshot({
      ...input,
      themes: [{ ...theme, secret: "do-not-sync" } as typeof theme],
      plugins: [{ id: "alpha", version: "1.0.0", enabled: true, path: "/secret" } as never],
      token: "ghp_secret",
    } as ProfileSnapshotInput);
    const json = canonicalProfileJson(snapshot);
    expect(json).not.toContain("ghp_secret");
    expect(json).not.toContain("/secret/workspace");
    expect(json).not.toContain("do-not-sync");
    expect(json).not.toContain("plugin_secret");
    expect(Object.keys(snapshot.plugins[0])).toEqual(["id", "version", "enabled"]);
  });

  it("rejects reserved themes, broken references, and invalid CSS", () => {
    const base = JSON.parse(snapshotContent()) as ProfileSnapshot;
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          themes: [{ ...base.themes[0], id: "dark" }],
        }),
      ),
    ).toThrow("reserved built-in theme");
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          appThemes: [{ ...base.appThemes[0], id: "arc-modern" }],
        }),
      ),
    ).toThrow("reserved built-in app theme");
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          settings: { ...base.settings, selectedTheme: "missing-theme" },
        }),
      ),
    ).toThrow('selectedTheme "missing-theme"');
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          settings: { ...base.settings, appTheme: "missing-app-theme" },
        }),
      ),
    ).toThrow('appTheme "missing-app-theme"');
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          appThemes: [{ ...base.appThemes[0], css: ".app-theme-ocean-ui { color: #ff0000; }" }],
        }),
      ),
    ).toThrow("Invalid app theme CSS");
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          settings: { ...base.settings, fontSize: 100 },
        }),
      ),
    ).toThrow('field "fontSize"');
  });

  it("validates settings strictly and normalizes stored values separately", () => {
    expect(validateSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, fontSize: "13" })).toThrow(
      'field "fontSize"',
    );
    const { fontSize: _fontSize, ...missing } = DEFAULT_SETTINGS;
    expect(() => validateSettings(missing)).toThrow('missing "fontSize"');
  });
});

describe("profile decisions", () => {
  const base = {
    gistExists: true,
    baseHash: "base",
    localHash: "base",
    remoteHash: "base",
    pendingPush: false,
    hasLocalProfile: true,
  };

  it("handles no-Gist states", () => {
    expect(
      profileDecision({ ...base, gistExists: false, baseHash: null, remoteHash: null }),
    ).toEqual({ kind: "create-gist", firstLink: true });
    expect(
      profileDecision({ ...base, gistExists: false, remoteHash: null }),
    ).toEqual({ kind: "create-gist", firstLink: false });
  });

  it("handles unchanged and first-link states", () => {
    expect(profileDecision(base)).toEqual({ kind: "unchanged" });
    expect(
      profileDecision({ ...base, baseHash: null, localHash: "remote", remoteHash: "remote" }),
    ).toEqual({ kind: "unchanged" });
    expect(
      profileDecision({
        ...base,
        baseHash: null,
        localHash: "local",
        remoteHash: "remote",
        hasLocalProfile: false,
      }),
    ).toEqual({ kind: "apply-remote" });
    expect(
      profileDecision({
        ...base,
        baseHash: null,
        localHash: "local",
        remoteHash: "remote",
        hasLocalProfile: true,
      }),
    ).toEqual({ kind: "first-link-prompt" });
  });

  it("handles remote-only, local-only, both changed, and conflict", () => {
    expect(profileDecision({ ...base, remoteHash: "remote" })).toEqual({
      kind: "apply-remote",
    });
    expect(profileDecision({ ...base, localHash: "local" })).toEqual({
      kind: "push-local",
      retry: false,
    });
    expect(
      profileDecision({ ...base, localHash: "local", remoteHash: "remote" }),
    ).toEqual({ kind: "conflict" });
    expect(profileDecision({ ...base, remoteHash: null })).toEqual({ kind: "conflict" });
  });

  it("handles pending pushes without overwriting changed remote data", () => {
    expect(
      profileDecision({
        ...base,
        localHash: "local",
        remoteHash: "base",
        pendingPush: true,
      }),
    ).toEqual({ kind: "push-local", retry: true });
    expect(
      profileDecision({
        ...base,
        localHash: "same",
        remoteHash: "same",
        pendingPush: true,
      }),
    ).toEqual({ kind: "unchanged" });
    expect(
      profileDecision({
        ...base,
        localHash: "base",
        remoteHash: "remote",
        pendingPush: true,
      }),
    ).toEqual({ kind: "apply-remote" });
    expect(
      profileDecision({
        ...base,
        localHash: "local",
        remoteHash: "remote",
        pendingPush: true,
      }),
    ).toEqual({ kind: "conflict" });
  });
});

describe("profile metadata", () => {
  it("clamps OAuth poll intervals", () => {
    expect(oauthPollDelayMs(5)).toBe(5000);
    expect(oauthPollDelayMs(0)).toBe(1000);
    expect(oauthPollDelayMs(-2)).toBe(1000);
    expect(oauthPollDelayMs(2.9)).toBe(2000);
    expect(oauthPollDelayMs(Number.NaN)).toBe(5000);
  });

  it("stores and clears sync metadata", () => {
    expect(readProfileMeta()).toEqual({
      gistId: "",
      revision: "",
      baseHash: "",
      pendingPush: false,
    });
    writeProfileMeta({
      gistId: "gist123",
      revision: "abc",
      baseHash: "hash",
      pendingPush: true,
    });
    expect(readProfileMeta()).toEqual({
      gistId: "gist123",
      revision: "abc",
      baseHash: "hash",
      pendingPush: true,
    });
    expect(localStorage.getItem(PROFILE_STORAGE_KEYS.pendingPush)).toBe("true");
    writeProfileMeta({ gistId: "", revision: "", baseHash: "", pendingPush: false });
    expect(localStorage.getItem(PROFILE_STORAGE_KEYS.gistId)).toBeNull();
    expect(readProfileMeta().pendingPush).toBe(false);
  });
});
