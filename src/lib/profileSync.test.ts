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
import { DEFAULT_SETTINGS, validateSettings } from "./settings";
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

const toolbar = parseToolbarLayout(
  JSON.stringify({
    version: 1,
    groups: [{ id: "g1", label: "Main", items: ["run", "github"] }],
    order: ["terminal", "group:g1"],
  }),
);

function snapshotInput(overrides: Partial<ProfileSnapshotInput> = {}): ProfileSnapshotInput {
  return {
    settings: DEFAULT_SETTINGS,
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
        plugins: [
          { id: "alpha", version: "1.0.0", enabled: true },
          { id: "zeta", version: "2.0.0", enabled: false },
        ],
        hiddenToolbarActions: ["plugin:a", "plugin:b"],
      }),
    );
    expect(first.plugins.map((entry) => entry.id)).toEqual(["alpha", "zeta"]);
    expect(first.hiddenToolbarActions).toEqual(["plugin:a", "plugin:b"]);
    expect(canonicalProfileJson(first)).toBe(canonicalProfileJson(second));
    expect(Object.keys(JSON.parse(canonicalProfileJson(first)))).toEqual([
      "hiddenToolbarActions",
      "plugins",
      "schemaVersion",
      "settings",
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
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.settings.lineNumbers).toBe(true);
    expect(parsed.plugins).toHaveLength(2);
    expect(parsed.toolbar.groups[0].label).toBe("Main");

    expect(() => parseProfileSnapshot("not json")).toThrow("not valid JSON");
    expect(() => parseProfileSnapshot(JSON.stringify({ ...parsed, schemaVersion: 3 }))).toThrow(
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
        sidebarWidth: 333,
        titleBarEnabled: false,
        zoomLevel: 1.5,
        agentSidebarHidden: true,
        resizeSmoothness: 80,
        terminalFontFamily: "Fira Code",
        terminalFontSize: 18,
        terminalCursorStyle: "bar",
        terminalSelectionColor: "#123456",
        interfaceFontFamily: "Inter",
        fontFamily: "JetBrains Mono",
        fontSize: 17,
        lineHeight: 2,
        selectedTheme: "ocean",
        appTheme: "ocean-ui",
        editorBackgroundImage: "file:///secret.png",
        editorBackgroundTransparency: 20,
        editorBackgroundBlur: 12,
        agentSpeechToTextEnabled: true,
        agentSpeechToTextModel: "zipformer-en-live",
        agentSpeechToTextActivation: "toggle",
        agentSpeechToTextShortcut: "Ctrl+Shift+S",
        workspace: "/secret/workspace",
        token: "ghp_secret",
      } as ProfileSnapshotInput["settings"],
    });
    const snapshot = buildProfileSnapshot({
      ...input,
      plugins: [{ id: "alpha", version: "1.0.0", enabled: true, path: "/secret" } as never],
      token: "ghp_secret",
    } as ProfileSnapshotInput);
    const json = canonicalProfileJson(snapshot);
    expect(json).not.toContain("ghp_secret");
    expect(json).not.toContain("/secret/workspace");
    expect(json).not.toContain("file:///secret.png");
    expect(json).not.toContain("plugin_secret");
    expect(Object.keys(snapshot.plugins[0])).toEqual(["id", "version", "enabled"]);
    const saved = snapshot.settings as Record<string, unknown>;
    for (const key of [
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
    ]) {
      expect(key in saved).toBe(false);
    }
  });

  it("migrates legacy snapshots and drops removed fields", () => {
    const legacy = {
      schemaVersion: 1,
      settings: {
        ...DEFAULT_SETTINGS,
        selectedTheme: "ocean",
        appTheme: "ocean-ui",
        sidebarWidth: 333,
      },
      themes: [{ id: "ocean" }],
      appThemes: [{ id: "ocean-ui" }],
      plugins: [{ id: "alpha", version: "1.0.0", enabled: true }],
      toolbar,
      hiddenToolbarActions: ["plugin:a"],
    };
    const parsed = parseProfileSnapshot(JSON.stringify(legacy));
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.plugins).toHaveLength(1);
    expect("themes" in parsed).toBe(false);
    expect("appThemes" in parsed).toBe(false);
    expect("selectedTheme" in parsed.settings).toBe(false);
    expect("sidebarWidth" in parsed.settings).toBe(false);
    expect(parsed.settings.lineNumbers).toBe(true);
  });

  it("fills missing settings when migrating legacy snapshots", () => {
    const { agentHtmlRenderData: _missing, ...legacySettings } = DEFAULT_SETTINGS;
    const legacy = {
      schemaVersion: 1,
      settings: { ...legacySettings, sidebarWidth: 333 },
      themes: [],
      appThemes: [],
      plugins: [],
      toolbar,
      hiddenToolbarActions: [],
    };
    const parsed = parseProfileSnapshot(JSON.stringify(legacy));
    expect(parsed.settings.agentHtmlRenderData).toBe(
      DEFAULT_SETTINGS.agentHtmlRenderData,
    );
    expect("sidebarWidth" in parsed.settings).toBe(false);
  });

  it("rejects invalid or extra profile settings fields", () => {
    const base = JSON.parse(snapshotContent()) as ProfileSnapshot;
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          settings: { ...base.settings, fontSize: 100 },
        }),
      ),
    ).toThrow('unsupported field "fontSize"');
    expect(() =>
      parseProfileSnapshot(
        JSON.stringify({
          ...base,
          settings: { ...base.settings, lineNumbers: "yes" },
        }),
      ),
    ).toThrow('field "lineNumbers"');
    const { lineNumbers: _lineNumbers, ...missing } = base.settings;
    expect(() =>
      parseProfileSnapshot(JSON.stringify({ ...base, settings: missing })),
    ).toThrow('missing "lineNumbers"');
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
