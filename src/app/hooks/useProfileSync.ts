import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { showArcDialog } from "../../lib/dialog";
import { errorMessage } from "../../lib/errors";
import {
  APP_SETTINGS_VERSION,
  APP_THEMES,
  BUILTIN_THEMES,
} from "../../lib/settings";
import type { AppSettings, AppThemeDefinition, ThemeDefinition } from "../../lib/settings";
import {
  buildProfileSnapshot,
  canonicalProfileJson,
  hashProfileSnapshot,
  oauthPollDelayMs,
  parseProfileSnapshot,
  profileDecision,
  readProfileMeta,
  writeProfileMeta,
} from "../../lib/profileSync";
import type {
  GithubAccount,
  GithubOAuthPoll,
  GithubOAuthStart,
  GithubProfileGist,
  ProfilePlugin,
  ProfileSnapshot,
  ProfileSyncStatus,
} from "../../lib/profileSync";
import type { ToolbarLayout } from "../toolbarGroups";
import { TOOLBAR_GROUPS_KEY } from "../toolbarGroups";

type PluginProfileRuntime = {
  plugins: { id: string; builtin: boolean }[];
  pluginsLoading: boolean;
  getProfilePlugins: () => { managed: ProfilePlugin[]; localNames: string[] };
  applyProfilePlugins: (
    desired: ProfilePlugin[],
    options?: { beforeApply?: () => Promise<void> },
  ) => Promise<string[]>;
};

type LatestState = {
  settings: AppSettings;
  themes: ThemeDefinition[];
  appThemes: AppThemeDefinition[];
  toolbarLayout: ToolbarLayout;
  hiddenToolbarActions: string[];
  plugins: { id: string; builtin: boolean }[];
  getProfilePlugins: PluginProfileRuntime["getProfilePlugins"];
  applyProfilePlugins: PluginProfileRuntime["applyProfilePlugins"];
  replaceCustomThemes: (themes: ThemeDefinition[]) => Promise<void>;
  replaceCustomAppThemes: (themes: AppThemeDefinition[]) => Promise<void>;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  setToolbarLayout: Dispatch<SetStateAction<ToolbarLayout>>;
  setHiddenToolbarActions: Dispatch<SetStateAction<string[]>>;
  setMessage: (update: string | ((current: string) => string)) => void;
};

function sameIds(actual: string[], wanted: string[]): boolean {
  return actual.length === wanted.length && actual.every((id, index) => id === wanted[index]);
}

export function useProfileSync({
  settings,
  setSettings,
  themes,
  appThemes,
  themesReady,
  replaceCustomThemes,
  replaceCustomAppThemes,
  pluginRuntime,
  toolbarLayout,
  setToolbarLayout,
  hiddenToolbarActions,
  setHiddenToolbarActions,
  setMessage,
}: {
  settings: AppSettings;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  themes: ThemeDefinition[];
  appThemes: AppThemeDefinition[];
  themesReady: boolean;
  replaceCustomThemes: (themes: ThemeDefinition[]) => Promise<void>;
  replaceCustomAppThemes: (themes: AppThemeDefinition[]) => Promise<void>;
  pluginRuntime: PluginProfileRuntime;
  toolbarLayout: ToolbarLayout;
  setToolbarLayout: Dispatch<SetStateAction<ToolbarLayout>>;
  hiddenToolbarActions: string[];
  setHiddenToolbarActions: Dispatch<SetStateAction<string[]>>;
  setMessage: (update: string | ((current: string) => string)) => void;
}) {
  const [account, setAccount] = useState<GithubAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(() => isTauri());
  const [status, setStatus] = useState<ProfileSyncStatus>("idle");
  const [error, setError] = useState("");
  const [signInOpen, setSignInOpen] = useState(false);
  const [userCode, setUserCode] = useState("");

  const latestRef = useRef<LatestState>({
    settings,
    themes,
    appThemes,
    toolbarLayout,
    hiddenToolbarActions,
    plugins: pluginRuntime.plugins,
    getProfilePlugins: pluginRuntime.getProfilePlugins,
    applyProfilePlugins: pluginRuntime.applyProfilePlugins,
    replaceCustomThemes,
    replaceCustomAppThemes,
    setSettings,
    setToolbarLayout,
    setHiddenToolbarActions,
    setMessage,
  });
  useLayoutEffect(() => {
    latestRef.current = {
      settings,
      themes,
      appThemes,
      toolbarLayout,
      hiddenToolbarActions,
      plugins: pluginRuntime.plugins,
      getProfilePlugins: pluginRuntime.getProfilePlugins,
      applyProfilePlugins: pluginRuntime.applyProfilePlugins,
      replaceCustomThemes,
      replaceCustomAppThemes,
      setSettings,
      setToolbarLayout,
      setHiddenToolbarActions,
      setMessage,
    };
  });

  const accountRef = useRef<GithubAccount | null>(null);
  const signInOpenRef = useRef(false);
  const authAttemptRef = useRef(0);
  const authAttemptIdRef = useRef<number | null>(null);
  const authTimerRef = useRef<number | null>(null);
  const launchReconciledRef = useRef<string | null>(null);
  const syncingRef = useRef(false);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const unresolvedRef = useRef(false);
  const conflictOpenRef = useRef(false);

  useLayoutEffect(() => {
    accountRef.current = account;
  }, [account]);

  const buildCurrentSnapshot = useCallback(() => {
    const latest = latestRef.current;
    const pluginInfo = latest.getProfilePlugins();
    const customThemes = latest.themes.filter(
      (theme) => !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id),
    );
    const customAppThemes = latest.appThemes.filter(
      (theme) =>
        theme.source === "custom" &&
        !APP_THEMES.some((builtin) => builtin.id === theme.id),
    );
    const snapshot = buildProfileSnapshot({
      settings: latest.settings,
      themes: customThemes,
      appThemes: customAppThemes,
      plugins: pluginInfo.managed,
      toolbar: latest.toolbarLayout,
      hiddenToolbarActions: latest.hiddenToolbarActions,
    });
    return {
      snapshot,
      hasLocalProfile:
        customThemes.length > 0 ||
        customAppThemes.length > 0 ||
        pluginInfo.managed.length > 0 ||
        pluginInfo.localNames.length > 0 ||
        latest.plugins.some((plugin) => !plugin.builtin),
    };
  }, []);

  const refreshAccount = useCallback(async (): Promise<GithubAccount | null> => {
    if (!isTauri()) {
      setAccount(null);
      setAccountLoading(false);
      return null;
    }
    try {
      const accountInfo = await invoke<GithubAccount | null>("github_account_get");
      setAccount(accountInfo);
      return accountInfo;
    } catch {
      setAccount(null);
      return null;
    } finally {
      setAccountLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    // eslint-disable-next-line react/set-state-in-effect -- Loads the cached GitHub OAuth account on mount.
    void refreshAccount();
  }, [refreshAccount]);

  const clearAuthTimer = useCallback(() => {
    if (authTimerRef.current !== null) {
      window.clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
  }, []);

  const cancelAuthRequest = useCallback(() => {
    const attemptId = authAttemptIdRef.current;
    authAttemptIdRef.current = null;
    if (attemptId !== null) {
      void invoke("github_oauth_cancel", { attemptId }).catch(() => undefined);
    }
  }, []);

  const scheduleOAuthPoll = useCallback(
    (attemptId: number, attempt: number, intervalSeconds: number) => {
      clearAuthTimer();
      const schedule = (seconds: number) => {
        authTimerRef.current = window.setTimeout(() => {
          authTimerRef.current = null;
          if (authAttemptRef.current !== attempt || !signInOpenRef.current) return;
          void invoke<GithubOAuthPoll>("github_oauth_poll", { attemptId })
            .then((poll) => {
              if (authAttemptRef.current !== attempt || !signInOpenRef.current) return;
              if (poll.status === "complete") {
                if (!poll.account) {
                  authAttemptIdRef.current = null;
                  setSignInOpen(false);
                  signInOpenRef.current = false;
                  setUserCode("");
                  setMessage("GitHub did not return an account. Try again.");
                  return;
                }
                authAttemptRef.current += 1;
                authAttemptIdRef.current = null;
                setAccount(poll.account);
                setAccountLoading(false);
                setSignInOpen(false);
                signInOpenRef.current = false;
                setUserCode("");
                launchReconciledRef.current = null;
                return;
              }
              schedule(poll.intervalSeconds);
            })
            .catch((error_: unknown) => {
              if (authAttemptRef.current !== attempt || !signInOpenRef.current) return;
              authAttemptIdRef.current = null;
              setSignInOpen(false);
              signInOpenRef.current = false;
              setUserCode("");
              setMessage(`Could not sign in: ${errorMessage(error_)}`);
            });
        }, oauthPollDelayMs(seconds));
      };
      schedule(intervalSeconds);
    },
    [clearAuthTimer, setMessage],
  );

  const cancelSignIn = useCallback(() => {
    authAttemptRef.current += 1;
    clearAuthTimer();
    cancelAuthRequest();
    setSignInOpen(false);
    signInOpenRef.current = false;
    setUserCode("");
  }, [cancelAuthRequest, clearAuthTimer]);

  const signOut = useCallback(async () => {
    if (!isTauri()) return;
    authAttemptRef.current += 1;
    clearAuthTimer();
    cancelAuthRequest();
    setSignInOpen(false);
    signInOpenRef.current = false;
    setUserCode("");
    try {
      await invoke("github_oauth_logout");
      setAccount(null);
      setStatus("idle");
      setError("");
      launchReconciledRef.current = null;
      setMessage("Signed out of GitHub.");
    } catch (error_: unknown) {
      setMessage(`Could not sign out: ${errorMessage(error_)}`);
    }
  }, [cancelAuthRequest, clearAuthTimer, setMessage]);

  const signIn = useCallback(async () => {
    if (!isTauri()) {
      setMessage("Could not sign in: GitHub sign-in is available in Arc desktop.");
      return;
    }
    authAttemptRef.current += 1;
    const attempt = authAttemptRef.current;
    clearAuthTimer();
    cancelAuthRequest();
    setError("");
    setUserCode("");
    setSignInOpen(true);
    signInOpenRef.current = true;
    try {
      const started = await invoke<GithubOAuthStart>("github_oauth_start");
      if (authAttemptRef.current !== attempt || !signInOpenRef.current) {
        void invoke("github_oauth_cancel", { attemptId: started.attemptId }).catch(() => undefined);
        return;
      }
      authAttemptIdRef.current = started.attemptId;
      setUserCode(started.userCode);
      void openUrl(started.verificationUri).catch(() => undefined);
      scheduleOAuthPoll(started.attemptId, attempt, started.intervalSeconds);
    } catch (error_: unknown) {
      if (authAttemptRef.current === attempt) {
        setSignInOpen(false);
        signInOpenRef.current = false;
        setUserCode("");
        setMessage(`Could not sign in: ${errorMessage(error_)}`);
      }
    }
  }, [cancelAuthRequest, clearAuthTimer, scheduleOAuthPoll, setMessage]);

  useEffect(
    () => () => {
      authAttemptRef.current += 1;
      if (authTimerRef.current !== null) {
        window.clearTimeout(authTimerRef.current);
        authTimerRef.current = null;
      }
      const attemptId = authAttemptIdRef.current;
      authAttemptIdRef.current = null;
      if (attemptId !== null) {
        void invoke("github_oauth_cancel", { attemptId }).catch(() => undefined);
      }
    },
    [],
  );

  const reconcile = useCallback(async (reason: "launch" | "manual") => {
    if (!isTauri() || !accountRef.current || syncingRef.current) return;
    syncingRef.current = true;
    const manualMessage = reason === "manual";
    const run = (async () => {
      setStatus("syncing");
      setError("");
      try {
        const meta = readProfileMeta();
        const remoteGist = await invoke<GithubProfileGist | null>("github_profile_gist_get", {
          gistId: meta.gistId || null,
        });
        const local = buildCurrentSnapshot();
        const localHash = await hashProfileSnapshot(local.snapshot);
        let remoteSnapshot: ProfileSnapshot | null = null;
        let remoteHash: string | null = null;
        if (remoteGist) {
          try {
            remoteSnapshot = parseProfileSnapshot(remoteGist.content);
          } catch (error_) {
            throw new Error(`Could not read GitHub profile: ${errorMessage(error_)}`, {
              cause: error_,
            });
          }
          remoteHash = await hashProfileSnapshot(remoteSnapshot);
        }
        const decision = profileDecision({
          gistExists: Boolean(remoteGist),
          baseHash: meta.baseHash || null,
          localHash,
          remoteHash,
          pendingPush: meta.pendingPush,
          hasLocalProfile: local.hasLocalProfile,
        });
        if (remoteGist) {
          if (meta.gistId !== remoteGist.id || meta.revision !== remoteGist.revision) {
            writeProfileMeta({
              ...meta,
              gistId: remoteGist.id,
              revision: remoteGist.revision,
            });
          }
        } else if (meta.gistId || meta.revision) {
          writeProfileMeta({ ...meta, gistId: "", revision: "" });
        }

        const waitForApplied = async (expected: ProfileSnapshot) => {
          const matches = () => {
            const latest = latestRef.current;
            if (latest.settings !== expected.settings) return false;
            if (latest.toolbarLayout !== expected.toolbar) return false;
            if (
              latest.hiddenToolbarActions.length !== expected.hiddenToolbarActions.length ||
              latest.hiddenToolbarActions.some(
                (id, index) => id !== expected.hiddenToolbarActions[index],
              )
            ) {
              return false;
            }
            const customThemes = latest.themes
              .filter((theme) => !BUILTIN_THEMES.some((builtin) => builtin.id === theme.id))
              .sort((left, right) => left.id.localeCompare(right.id));
            if (!sameIds(customThemes.map((theme) => theme.id), expected.themes.map((theme) => theme.id))) {
              return false;
            }
            if (customThemes.some((theme, index) => JSON.stringify(theme) !== JSON.stringify(expected.themes[index]))) {
              return false;
            }
            const customAppThemes = latest.appThemes
              .filter(
                (theme) =>
                  theme.source === "custom" &&
                  !APP_THEMES.some((builtin) => builtin.id === theme.id),
              )
              .sort((left, right) => left.id.localeCompare(right.id));
            if (!sameIds(customAppThemes.map((theme) => theme.id), expected.appThemes.map((theme) => theme.id))) {
              return false;
            }
            if (customAppThemes.some((theme, index) => JSON.stringify(theme) !== JSON.stringify(expected.appThemes[index]))) {
              return false;
            }
            const managed = latest.getProfilePlugins().managed;
            if (
              managed.length !== expected.plugins.length ||
              managed.some(
                (plugin, index) =>
                  plugin.id !== expected.plugins[index].id ||
                  plugin.version !== expected.plugins[index].version ||
                  plugin.enabled !== expected.plugins[index].enabled,
              )
            ) {
              return false;
            }
            return true;
          };
          for (let attempt = 0; attempt < 60; attempt += 1) {
            if (matches()) return;
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, 16);
            });
          }
        };

        const applyRemoteSnapshot = async (
          snapshot: ProfileSnapshot,
          remoteHashValue: string,
          gist: GithubProfileGist,
        ) => {
          const latest = latestRef.current;
          const skipped = await latest.applyProfilePlugins(snapshot.plugins, {
            beforeApply: async () => {
              latestRef.current.setSettings(() => snapshot.settings);
              await latestRef.current.replaceCustomThemes(snapshot.themes);
              await latestRef.current.replaceCustomAppThemes(snapshot.appThemes);
            },
          });
          latestRef.current.setToolbarLayout(snapshot.toolbar);
          latestRef.current.setHiddenToolbarActions([...snapshot.hiddenToolbarActions]);
          await waitForApplied(snapshot);
          const applied = latestRef.current;
          localStorage.setItem(
            "arc.settings",
            JSON.stringify({
              ...applied.settings,
              version: APP_SETTINGS_VERSION,
            }),
          );
          localStorage.setItem(
            TOOLBAR_GROUPS_KEY,
            JSON.stringify(applied.toolbarLayout),
          );
          const post = buildCurrentSnapshot();
          const postHash = await hashProfileSnapshot(post.snapshot);
          writeProfileMeta({
            gistId: gist.id,
            revision: gist.revision,
            baseHash: remoteHashValue,
            pendingPush: false,
          });
          unresolvedRef.current = false;
          setStatus(postHash === remoteHashValue ? "synced" : "pending");
          if (skipped.length > 0) {
            setMessage(`Profile loaded from GitHub. Local plugins kept: ${skipped.join(", ")}.`);
          } else if (manualMessage) {
            setMessage("Profile loaded from GitHub.");
          }
        };

        const pushLocalSnapshot = async (
          snapshot: ProfileSnapshot,
          localHashValue: string,
          gistId: string | null,
          revision: string,
        ) => {
          const content = canonicalProfileJson(snapshot);
          const current = readProfileMeta();
          writeProfileMeta({
            gistId: gistId ?? "",
            revision: gistId ? revision : "",
            baseHash: gistId ? current.baseHash : "",
            pendingPush: true,
          });
          const saved = await invoke<GithubProfileGist>("github_profile_gist_save", {
            gistId,
            content,
          });
          writeProfileMeta({
            gistId: saved.id,
            revision: saved.revision,
            baseHash: localHashValue,
            pendingPush: false,
          });
          unresolvedRef.current = false;
          setStatus("synced");
          if (manualMessage) setMessage("Profile synced to GitHub.");
        };

        const chooseProfile = async (kind: "conflict" | "first-link") => {
          conflictOpenRef.current = true;
          try {
            const answer = await showArcDialog({
              title: kind === "conflict" ? "Profile changed in two places" : "Sync profile from GitHub?",
              message:
                kind === "conflict"
                  ? "This device and GitHub both changed since the last sync. Choose which profile to keep."
                  : "This GitHub account already has an Arc profile. Loading it replaces custom themes, app themes, and marketplace plugins on this device.",
              buttons: [
                { label: "Load from GitHub", value: "remote", primary: true },
                { label: "Keep local", value: "local" },
              ],
            });
            return answer === "remote" || answer === "local" ? answer : null;
          } finally {
            conflictOpenRef.current = false;
          }
        };

        if (decision.kind === "create-gist") {
          await pushLocalSnapshot(local.snapshot, localHash, null, "");
        } else if (decision.kind === "unchanged") {
          if (remoteGist) {
            writeProfileMeta({
              gistId: remoteGist.id,
              revision: remoteGist.revision,
              baseHash: localHash,
              pendingPush: false,
            });
          }
          unresolvedRef.current = false;
          setStatus("synced");
          if (manualMessage) setMessage("Profile is up to date.");
        } else if (decision.kind === "apply-remote") {
          await applyRemoteSnapshot(remoteSnapshot as ProfileSnapshot, remoteHash as string, remoteGist as GithubProfileGist);
        } else if (decision.kind === "push-local") {
          unresolvedRef.current = false;
          await pushLocalSnapshot(
            local.snapshot,
            localHash,
            (remoteGist as GithubProfileGist).id,
            (remoteGist as GithubProfileGist).revision,
          );
        } else {
          const gist = remoteGist as GithubProfileGist;
          const snapshot = remoteSnapshot as ProfileSnapshot;
          const remoteHashValue = remoteHash as string;
          const choice = await chooseProfile(
            decision.kind === "first-link-prompt" ? "first-link" : "conflict",
          );
          if (choice === "remote") {
            await applyRemoteSnapshot(snapshot, remoteHashValue, gist);
          } else if (choice === "local") {
            writeProfileMeta({
              gistId: gist.id,
              revision: gist.revision,
              baseHash: remoteHashValue,
              pendingPush: false,
            });
            await pushLocalSnapshot(local.snapshot, localHash, gist.id, gist.revision);
          } else {
            unresolvedRef.current = true;
            setStatus("error");
            setError("Choose which profile to keep to finish syncing.");
          }
        }
      } catch (error_) {
        const message = errorMessage(error_);
        const signedIn = await refreshAccount();
        if (!signedIn) {
          setStatus("idle");
          setError("");
          setMessage(message);
        } else {
          setStatus("error");
          setError(message);
          if (manualMessage) setMessage(`Could not sync profile: ${message}`);
        }
      }
    })();
    syncPromiseRef.current = run;
    try {
      await run;
    } finally {
      syncingRef.current = false;
      if (syncPromiseRef.current === run) syncPromiseRef.current = null;
    }
  }, [buildCurrentSnapshot, refreshAccount, setMessage]);

  const syncNow = useCallback(async () => {
    if (!isTauri() || !accountRef.current) return;
    unresolvedRef.current = false;
    await reconcile("manual");
  }, [reconcile]);

  useEffect(() => {
    if (!isTauri() || !account || !themesReady || pluginRuntime.pluginsLoading) return;
    const key = account.login;
    if (launchReconciledRef.current === key) return;
    launchReconciledRef.current = key;
    void reconcile("launch");
  }, [account, pluginRuntime.pluginsLoading, reconcile, themesReady]);

  useEffect(() => {
    if (!isTauri() || !account || syncingRef.current || unresolvedRef.current) return;
    const meta = readProfileMeta();
    if (!meta.baseHash) return;
    let cancelled = false;
    let summary: ReturnType<typeof buildCurrentSnapshot>;
    try {
      summary = buildCurrentSnapshot();
    } catch {
      return;
    }
    void hashProfileSnapshot(summary.snapshot)
      .then((hash) => {
        if (cancelled || syncingRef.current || unresolvedRef.current) return;
        setStatus((current) => {
          if (current === "syncing" || current === "error") return current;
          if (hash !== meta.baseHash) return "pending";
          if (current === "pending" && !meta.pendingPush) return "synced";
          return current;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    account,
    appThemes,
    buildCurrentSnapshot,
    hiddenToolbarActions,
    pluginRuntime.plugins,
    settings,
    themes,
    toolbarLayout,
  ]);

  const flushBeforeClose = useCallback(async () => {
    if (
      !isTauri() ||
      !accountRef.current ||
      unresolvedRef.current ||
      conflictOpenRef.current ||
      syncingRef.current
    ) {
      return;
    }
    let summary: ReturnType<typeof buildCurrentSnapshot>;
    try {
      summary = buildCurrentSnapshot();
    } catch {
      return;
    }
    const task = (async () => {
      const meta = readProfileMeta();
      if (!meta.baseHash) return;
      const localHash = await hashProfileSnapshot(summary.snapshot);
      if (localHash === meta.baseHash) return;
      const gist = await invoke<GithubProfileGist | null>("github_profile_gist_get", {
        gistId: meta.gistId || null,
      });
      if (!gist) return;
      const remoteSnapshot = parseProfileSnapshot(gist.content);
      const remoteHash = await hashProfileSnapshot(remoteSnapshot);
      if (remoteHash !== meta.baseHash) return;
      if (unresolvedRef.current || conflictOpenRef.current) return;
      const content = canonicalProfileJson(summary.snapshot);
      writeProfileMeta({
        ...readProfileMeta(),
        gistId: gist.id,
        revision: gist.revision,
        pendingPush: true,
      });
      const saved = await invoke<GithubProfileGist>("github_profile_gist_save", {
        gistId: gist.id,
        content,
      });
      writeProfileMeta({
        gistId: saved.id,
        revision: saved.revision,
        baseHash: localHash,
        pendingPush: false,
      });
      setStatus("synced");
      setError("");
    })();
    await Promise.race([
      task.catch(() => undefined),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 5000);
      }),
    ]);
  }, [buildCurrentSnapshot]);

  return {
    account,
    accountLoading,
    status,
    error,
    signInOpen,
    userCode,
    signIn,
    cancelSignIn,
    signOut,
    syncNow,
    flushBeforeClose,
  };
}
