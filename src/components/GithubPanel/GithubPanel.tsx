import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  ArrowDownToLine, ArrowUpFromLine, Check, ExternalLink, Frown, GitBranch, Github,
  LoaderCircle, Plus, RefreshCw, Upload,
} from "lucide-react";
import Select from "../../ui/Select/Select";
import { Badge, Button, Card, EmptyState, IconButton, Input, useTransientState } from "../../ui";
import { startGithubDeviceAuth } from "../../lib/githubAuth";

const GITHUB_INPUT_OVERRIDES =
  "[&_input]:w-full [&_input]:min-w-0 [&_input]:min-h-[30px] [&_input]:p-sm [&_input]:border [&_input]:border-transparent [&_input]:rounded-sm [&_input]:outline-0 [&_input]:bg-[color-mix(in_srgb,var(--app-text)_7%,var(--app-canvas))] [&_input]:text-app-text [&_input]:text-md [&_input]:font-ui [&_input:focus]:border-app-muted";

const GITHUB_FIELD_CLASSES = [
  "github-field min-w-0 flex flex-col gap-sm text-app-secondary text-sm text-left",
  GITHUB_INPUT_OVERRIDES,
  "[&_.arc-select]:w-full",
  "[&_.arc-select-trigger]:border-transparent",
  "[&_.arc-select-trigger]:bg-[color-mix(in_srgb,var(--app-text)_7%,var(--app-canvas))]",
  "[&_.arc-select-trigger]:py-0 [&_.arc-select-trigger]:pl-sm [&_.arc-select-trigger]:pr-3xl",
  "[&_.arc-select-trigger:hover:not(:disabled)]:border-app-muted",
  "[&_.arc-select-trigger:focus-visible]:border-app-accent",
  "[&_.arc-select-trigger:focus-visible]:outline-2 [&_.arc-select-trigger:focus-visible]:outline-offset-2",
  "[&_.arc-select-trigger:focus-visible]:outline-[color-mix(in_srgb,var(--app-accent)_45%,transparent)]",
  "[&_.arc-select-caret]:absolute [&_.arc-select-caret]:block",
  "[&_.arc-select-caret]:right-[calc(var(--space-sm)+1px)] [&_.arc-select-caret]:top-1/2 [&_.arc-select-caret]:-translate-y-1/2",
  "[&_.arc-select-caret]:rotate-0 [&_.arc-select-caret]:opacity-100",
  "[&_.arc-select-caret]:text-[color-mix(in_srgb,var(--app-text)_25%,var(--app-muted))]",
  "[&_.arc-select-caret]:stroke-[calc(var(--leading-normal)*1.8667)]",
].join(" ");

const GITHUB_FEEDBACK_BASE =
  "github-feedback w-[min(1200px,calc(100%-var(--space-3xl)))] mt-lg mx-auto mb-0 px-lg py-sm border border-app-border-subtle rounded-sm leading-normal wrap-anywhere [@media(max-width:600px)]:w-[calc(100%_-_var(--space-2xl))]";

const GITHUB_FEEDBACK_TONE = {
  neutral: "bg-app-raised text-app-secondary",
  error:
    "bg-[color-mix(in_srgb,var(--app-error)_16%,var(--app-surface))] text-[color-mix(in_srgb,var(--app-error)_55%,var(--app-text))]",
  success:
    "bg-[color-mix(in_srgb,var(--app-success)_14%,var(--app-surface))] text-[color-mix(in_srgb,var(--app-success)_55%,var(--app-text))]",
} as const;

const GITHUB_SETUP_CARD_BASE =
  "github-setup-card w-[min(460px,calc(100%-var(--space-3xl)))] my-[calc(var(--space-3xl)+var(--space-2xl))] mx-auto p-3xl flex flex-col gap-lg border border-app-border-subtle rounded-md bg-app-raised [@media(max-width:600px)]:mt-[calc(var(--space-2xl)+var(--space-xs))] [@media(max-width:600px)]:p-2xl";
const GITHUB_SETUP_CARD_CENTERED = "items-center text-center";
const GITHUB_SETUP_CARD_STRETCHED = "items-stretch text-left";
const GITHUB_SETUP_ICON =
  "github-setup-icon size-[calc(var(--space-2xl)*2)] grid place-items-center border border-app-border rounded-circle text-app-secondary self-center";
const GITHUB_SETUP_HEADING =
  "mx-0 mb-0 mt-[calc(var(--space-xs)-1px)] text-xl font-medium text-center";
const GITHUB_SETUP_COPY =
  "max-w-[370px] mx-0 mt-0 mb-[calc(var(--space-xs)+1px)] text-app-secondary leading-normal text-center";
const GITHUB_HELP_BASE =
  "github-help text-app-muted text-sm leading-[calc(var(--leading-normal)*1.0667)]";
const GITHUB_TEXT_BUTTON_BASE =
  "github-text-button ml-auto py-xs [&.github-text-button]:font-normal [&.github-text-button:disabled]:opacity-40";
const GITHUB_TEXT_BUTTON_SETUP =
  "github-text-button mt-sm ml-0 py-xs text-left [&.github-text-button]:px-0 [&.github-text-button]:font-normal [&.github-text-button:disabled]:opacity-40";
const GITHUB_TEXT_BUTTON_AUTH =
  "github-text-button m-0 [&.github-text-button]:p-xs [&.github-text-button]:text-app-muted [&.github-text-button]:font-normal [&.github-text-button:disabled]:opacity-40";
const GITHUB_SECTION_WIDTH =
  "w-[min(1200px,calc(100%-var(--space-3xl)))] mx-auto [@media(max-width:600px)]:w-[calc(100%_-_var(--space-2xl))]";
const GITHUB_IDENTITY_CARD_CLASSES = [
  "github-identity-card",
  "[&.ui-card]:w-[min(460px,calc(100%-var(--space-3xl)))]",
  "[&.ui-card]:my-[calc(var(--space-xl)+2px)] [&.ui-card]:mx-auto [&.ui-card]:p-xl",
  "[&.ui-card]:grid [&.ui-card]:gap-sm [&.ui-card]:border [&.ui-card]:border-app-border-subtle",
  "[&.ui-card]:rounded-md [&.ui-card]:bg-app-raised",
  GITHUB_INPUT_OVERRIDES,
  "[&_.ui-card-header]:p-0 [&_.ui-card-header]:border-0",
  "[&_.ui-card-title]:text-md",
  "[&_.ui-card-body]:p-0 [&_.ui-card-body]:grid [&_.ui-card-body]:gap-sm",
].join(" ");

const GITHUB_CHANGE_STATUS_BASE =
  "github-change-status [&.github-change-status]:w-[17px] [&.github-change-status]:h-[17px] [&.github-change-status]:flex-[0_0_17px] [&.github-change-status]:grid [&.github-change-status]:place-items-center [&.github-change-status]:p-0 [&.github-change-status]:rounded-xs [&.github-change-status]:text-xs [&.github-change-status]:font-medium";
const GITHUB_CHANGE_STATUS_TONE = {
  neutral: "[&.github-change-status]:bg-app-hover [&.github-change-status]:text-app-secondary",
  added:
    "[&.github-change-status]:bg-[color-mix(in_srgb,var(--app-success)_14%,var(--app-surface))] [&.github-change-status]:text-[color-mix(in_srgb,var(--app-success)_55%,var(--app-text))]",
  deleted:
    "[&.github-change-status]:bg-[color-mix(in_srgb,var(--app-error)_16%,var(--app-surface))] [&.github-change-status]:text-[color-mix(in_srgb,var(--app-error)_55%,var(--app-text))]",
} as const;

const GITHUB_CHANGE_CLASSES =
  "github-change min-h-[32px] flex items-center gap-sm px-xs py-0 border-b border-b-[color-mix(in_srgb,var(--app-border),transparent_40%)] cursor-pointer hover:bg-[color-mix(in_srgb,var(--app-surface),transparent_20%)]";

const GITHUB_CREATE_BRANCH_CLASSES = [
  "github-create-branch min-w-0 h-[32px] flex items-center border border-transparent rounded-sm",
  "bg-[color-mix(in_srgb,var(--app-text)_7%,var(--app-canvas))]",
  "[&_input]:w-full [&_input]:min-w-0 [&_input]:min-h-[30px] [&_input]:h-full [&_input]:p-sm",
  "[&_input]:border-0 [&_input]:rounded-sm [&_input]:outline-0 [&_input]:bg-transparent",
  "[&_input]:text-app-text [&_input]:text-md [&_input]:font-ui [&_input:focus]:border-app-muted",
  "[&_.icon-button]:grow-0 [&_.icon-button]:shrink-0 [&_.icon-button]:basis-control-sm",
].join(" ");

const GITHUB_COMMIT_SECTION_CLASSES = [
  "github-commit-section",
  GITHUB_SECTION_WIDTH,
  "mt-xl grid gap-sm",
  GITHUB_INPUT_OVERRIDES,
].join(" ");

const GITHUB_COMMIT_TEXTAREA_CLASSES =
  "w-full min-w-0 min-h-[56px] max-h-[140px] p-sm border border-transparent rounded-sm outline-0 bg-[color-mix(in_srgb,var(--app-text)_7%,var(--app-canvas))] text-app-text font-ui text-md leading-normal resize-none overflow-x-hidden focus:border-app-muted";

const GITHUB_INCOMING_BANNER_CLASSES = [
  "github-incoming-banner w-[min(1200px,calc(100%-var(--space-3xl)))] min-h-[calc(var(--space-3xl)+var(--space-lg))]",
  "mt-lg mx-auto mb-0 px-lg py-sm flex items-center gap-sm",
  "border border-[color-mix(in_srgb,var(--app-success)_45%,var(--app-surface))] rounded-md",
  "bg-[color-mix(in_srgb,var(--app-success)_14%,var(--app-surface))]",
  "text-[color-mix(in_srgb,var(--app-success)_55%,var(--app-text))] text-sm",
  "[@media(max-width:600px)]:w-[calc(100%_-_var(--space-2xl))] [@media(max-width:600px)]:flex-wrap",
  "[&_.action-button]:min-h-control-sm [&_.action-button]:px-sm [&_.action-button]:py-0",
  "[&_.action-button]:border-[color-mix(in_srgb,var(--app-success)_45%,var(--app-surface))]",
  "[&_.action-button]:bg-[color-mix(in_srgb,var(--app-success)_20%,var(--app-surface))]",
  "[&_.action-button]:text-app-text [&_.action-button]:text-sm",
  "[&_.action-button:hover:not(:disabled)]:bg-[color-mix(in_srgb,var(--app-success)_30%,var(--app-surface))]",
  "[&_.action-button:disabled]:border-[color-mix(in_srgb,var(--app-success)_45%,var(--app-surface))]",
  "[&_.action-button:disabled]:bg-[color-mix(in_srgb,var(--app-success)_20%,var(--app-surface))]",
  "[&_.action-button:disabled]:text-app-text",
].join(" ");

type GithubChange = {
  path: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
};

export type GithubStatus = {
  platform: string;
  gitInstalled: boolean;
  ghInstalled: boolean;
  authenticated: boolean;
  isRepo: boolean;
  isGithubRepo: boolean;
  branch: string | null;
  branches: string[];
  remote: string | null;
  repoUrl: string | null;
  ahead: number;
  behind: number;
  changes: GithubChange[];
  userName: string;
  userEmail: string;
};

const githubStatusCache = new Map<string, GithubStatus>();
const githubLoadedWorkspaces = new Set<string>();
const githubFailedWorkspaces = new Set<string>();
const githubPendingLoads = new Map<string, Promise<void>>();
const githubWorkspaceOrder: string[] = [];
const GITHUB_WORKSPACE_CACHE_LIMIT = 6;

function touchGithubWorkspace(workspace: string) {
  const index = githubWorkspaceOrder.indexOf(workspace);
  if (index >= 0) githubWorkspaceOrder.splice(index, 1);
  githubWorkspaceOrder.push(workspace);
  while (githubWorkspaceOrder.length > GITHUB_WORKSPACE_CACHE_LIMIT) {
    const oldest = githubWorkspaceOrder.shift();
    if (oldest === undefined) break;
    githubStatusCache.delete(oldest);
    githubLoadedWorkspaces.delete(oldest);
    githubFailedWorkspaces.delete(oldest);
  }
}

type SetupPlatform = "windows" | "linux" | "macos";
type LinuxDistro = "debian" | "fedora" | "arch" | "opensuse" | "alpine" | "other";

const linuxCommands: Record<LinuxDistro, { git: string; gh: string }> = {
  debian: { git: "sudo apt install git", gh: "sudo apt install gh" },
  fedora: { git: "sudo dnf install git", gh: "sudo dnf install gh" },
  arch: { git: "sudo pacman -S git", gh: "sudo pacman -S github-cli" },
  opensuse: { git: "sudo zypper install git", gh: "sudo zypper install gh" },
  alpine: { git: "sudo apk add git", gh: "sudo apk add github-cli" },
  other: { git: "", gh: "" },
};

function SetupRequirement({ name, command, url, onOpen }: {
  name: string;
  command: string;
  url: string;
  onOpen: (url: string) => void;
}) {
  const { active: copied, show } = useTransientState();
  return <div className="github-setup-requirement w-full p-lg border border-app-border rounded-md bg-app-canvas">
    <div className="github-setup-requirement-heading flex items-center justify-between mb-sm"><strong className="text-md">{name}</strong><span className="text-app-muted text-xs">Required</span></div>
    {command && <div className="github-install-command flex items-center gap-sm"><code className="min-w-0 flex-1 wrap-anywhere text-app-text font-code text-sm leading-normal">{command}</code><Button variant="secondary" size="sm" className="flex-none py-0" onClick={() => void writeText(command).then(show).catch(() => undefined)}>{copied ? "Copied" : "Copy"}</Button></div>}
    <Button variant="ghost" size="sm" className={GITHUB_TEXT_BUTTON_SETUP} onClick={() => onOpen(url)}>Official installation instructions <ExternalLink size={14} /></Button>
  </div>;
}

export default function GithubPanel({ workspace }: { workspace: string }) {
  const [status, setStatus] = useState<GithubStatus | null>(() => githubStatusCache.get(workspace) ?? null);
  const [loading, setLoading] = useState(() => !githubLoadedWorkspaces.has(workspace) && !githubFailedWorkspaces.has(workspace));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connectionFailed, setConnectionFailed] = useState(() => githubFailedWorkspaces.has(workspace));
  const [notice, setNotice] = useState("");
  const [repoName, setRepoName] = useState(workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? "my-project");
  const [visibility, setVisibility] = useState("private");
  const [gitName, setGitName] = useState("");
  const [gitEmail, setGitEmail] = useState("");
  const [branchName, setBranchName] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [commitDescription, setCommitDescription] = useState("");
  const [authActive, setAuthActive] = useState(false);
  const [authDeviceCode, setAuthDeviceCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [platformOverride, setPlatformOverride] = useState<SetupPlatform | "">("");
  const [linuxDistro, setLinuxDistro] = useState<LinuxDistro>("debian");
  const authSession = useRef<(() => void) | null>(null);
  const requestRef = useRef(0);

  const refresh = useCallback(async (fetchRemote = false): Promise<GithubStatus | null> => {
    const requestId = ++requestRef.current;
    const isCurrent = () => requestRef.current === requestId;
    if (!isTauri()) {
      githubLoadedWorkspaces.add(workspace);
      githubFailedWorkspaces.add(workspace);
      setConnectionFailed(true);
      setLoading(false);
      return null;
    }
    setError("");
    try {
      let next = await invoke<GithubStatus>("github_status", { root: workspace });
      if (!isCurrent()) return next;
      githubStatusCache.set(workspace, next);
      githubLoadedWorkspaces.add(workspace);
      githubFailedWorkspaces.delete(workspace);
      setConnectionFailed(false);
      setStatus(next);
      setLoading(false);
      setGitName((value) => value || next.userName);
      setGitEmail((value) => value || next.userEmail);
      if (fetchRemote && next.isGithubRepo && next.authenticated) {
        try {
          await invoke("github_fetch", { root: workspace });
          next = await invoke<GithubStatus>("github_status", { root: workspace });
          if (!isCurrent()) return next;
          githubStatusCache.set(workspace, next);
          setStatus(next);
          setGitName((value) => value || next.userName);
          setGitEmail((value) => value || next.userEmail);
        } catch {
          if (isCurrent()) setError("Couldn't fetch from GitHub. Check your connection and try again.");
          return null;
        }
      }
      return next;
    } catch {
      if (isCurrent()) {
        githubLoadedWorkspaces.add(workspace);
        githubFailedWorkspaces.add(workspace);
        setError("Couldn't connect to GitHub. Check your network connection, GitHub CLI sign-in, and repository remote.");
        setConnectionFailed(true);
      }
      return null;
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [workspace]);

  const finishAuth = useCallback(async () => {
    const stop = authSession.current;
    if (!stop) return;
    authSession.current = null;
    setAuthActive(false);
    stop();
    const next = await refresh();
    if (next?.authenticated) setNotice("GitHub account connected.");
  }, [refresh]);

  useEffect(() => {
    if (!authActive) return;
    let inFlight = false;
    const interval = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void invoke<boolean>("github_auth_status", { root: workspace }).then((authenticated) => {
        if (authenticated) void finishAuth();
      }).catch(() => undefined).finally(() => {
        inFlight = false;
      });
    }, 1500);
    return () => window.clearInterval(interval);
  }, [authActive, finishAuth, workspace]);

  useEffect(() => () => {
    authSession.current?.();
    authSession.current = null;
  }, []);

  const beginAuth = async () => {
    setAuthDeviceCode("");
    setAuthError("");
    setNotice("");
    setBusy(true);
    try {
      const stop = await startGithubDeviceAuth({
        cwd: workspace || null,
        onCode: setAuthDeviceCode,
        onFailed: () => setAuthError("GitHub sign-in did not complete. Try again."),
      });
      authSession.current = stop;
      setAuthActive(true);
    } catch {
      setAuthError("GitHub sign-in could not start. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancelAuth = () => {
    const stop = authSession.current;
    if (!stop) return;
    authSession.current = null;
    setAuthActive(false);
    stop();
  };

  const checkForUpdates = useCallback(async () => {
    setBusy(true);
    setNotice("");
    try {
      const next = await refresh(true);
      if (next?.isGithubRepo && next.authenticated) {
        setNotice(next.behind > 0
          ? `${next.behind} new commit${next.behind === 1 ? "" : "s"} available to pull.`
          : "No new commits available to pull.");
      }
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  useEffect(() => {
    touchGithubWorkspace(workspace);
    let disposed = false;
    const timer = window.setTimeout(() => {
      if (disposed) return;
      setRepoName(workspace.split(/[\\/]/).filter(Boolean).at(-1) ?? "my-project");
      const cached = githubStatusCache.get(workspace) ?? null;
      const loaded = githubLoadedWorkspaces.has(workspace);
      const failed = githubFailedWorkspaces.has(workspace);
      const pending = githubPendingLoads.get(workspace);
      if (cached || loaded || failed) {
        setStatus(cached);
        setConnectionFailed(failed);
        setLoading(false);
      }
      if (pending) {
        setLoading(!cached && !loaded && !failed);
        const restoreCachedStatus = () => {
          if (disposed) return;
          setStatus(githubStatusCache.get(workspace) ?? null);
          setConnectionFailed(githubFailedWorkspaces.has(workspace));
          setLoading(false);
        };
        void pending.then(restoreCachedStatus, restoreCachedStatus);
        return;
      }
      if (disposed) return;
      setLoading(!cached && !loaded && !failed);
      const request = refresh(false).then(() => undefined);
      githubPendingLoads.set(workspace, request);
      void request.then(() => {
        if (githubPendingLoads.get(workspace) === request) githubPendingLoads.delete(workspace);
      }, () => {
        if (githubPendingLoads.get(workspace) === request) githubPendingLoads.delete(workspace);
      });
    }, 0);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [refresh, workspace]);

  const perform = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (success) setNotice(success);
      await refresh();
    } catch {
      setError("GitHub action failed. Check the repository status and try again.");
    } finally {
      setBusy(false);
    }
  };

  const createBranch = async () => {
    const name = branchName.trim();
    if (!name) {
      setError("Enter a branch name.");
      return;
    }
    await perform(async () => {
      await invoke("github_create_branch", { root: workspace, branch: name });
      setBranchName("");
    }, "Created and switched branch.");
  };

  const retryConnection = () => {
    setConnectionFailed(false);
    setLoading(true);
    void refresh();
  };

  const stageAll = async () => {
    if (!status) return;
    const shouldStage = status.changes.some((change) => !change.staged);
    await perform(() =>
      invoke(shouldStage ? "github_stage_all" : "github_unstage_all", { root: workspace }),
    );
  };

  const openLink = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      setError("Could not open the browser.");
    }
  };

  const detectedPlatform: SetupPlatform = status?.platform === "windows"
    ? "windows"
    : status?.platform === "macos" ? "macos" : "linux";
  const setupPlatform = platformOverride || detectedPlatform;
  const setupCommands = setupPlatform === "windows"
    ? { git: "winget install --id Git.Git -e", gh: "winget install --id GitHub.cli -e" }
    : setupPlatform === "macos"
      ? { git: "xcode-select --install", gh: "brew install gh" }
      : linuxCommands[linuxDistro];
  const gitInstallUrl = setupPlatform === "windows"
    ? "https://git-scm.com/download/win"
    : setupPlatform === "macos" ? "https://git-scm.com/download/mac" : "https://git-scm.com/download/linux";
  const ghInstallUrl = setupPlatform === "windows"
    ? "https://github.com/cli/cli/blob/trunk/docs/install_windows.md"
    : setupPlatform === "macos" ? "https://cli.github.com/manual/installation" : "https://github.com/cli/cli/blob/trunk/docs/install_linux.md";

  const displayedRepoName = status?.repoUrl
    ?.replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "") ?? repoName;

  return <div className="github-panel min-w-0 min-h-0 flex-1 overflow-auto bg-app-canvas text-app-text text-lg">
    <header className="github-header h-[48px] flex items-center justify-between px-xl border-b border-app-border bg-app-surface">
      <div className="github-heading min-w-0 flex items-center gap-sm overflow-hidden"><GitBranch size={17} className="flex-none text-app-secondary" /><strong className="truncate text-app-text text-lg font-medium">{displayedRepoName}</strong></div>
      <div className="github-header-actions flex items-center gap-xs">
        {status?.repoUrl && <IconButton label="Open repository in browser" onClick={() => status.repoUrl && void openLink(status.repoUrl)}><ExternalLink size={15} /></IconButton>}
        <IconButton label="Fetch and refresh repository" disabled={busy} onClick={() => void checkForUpdates()}>{busy ? <LoaderCircle size={15} className="ui-motion-spin" /> : <RefreshCw size={15} />}</IconButton>
      </div>
    </header>

    {loading ? <div className="github-loading min-h-[160px] flex items-center justify-center gap-sm text-app-secondary"><LoaderCircle size={17} className="ui-motion-spin" /> Checking GitHub setup…</div>
      : connectionFailed ? <div className="github-unavailable min-h-[220px] flex-1 flex items-center justify-center">
        <EmptyState
          error
          icon={<Frown size={20} />}
          title="Couldn't connect to GitHub"
          description="Check your network connection, GitHub CLI sign-in with gh auth status, and that this folder has a valid repository remote."
          action={<Button variant="primary" onClick={retryConnection}>Try again</Button>}
          className="max-w-[calc(var(--space-xl)*32.5)]"
        />
      </div>
        : <>
    {error && <div className={[GITHUB_FEEDBACK_BASE, GITHUB_FEEDBACK_TONE.error, "error"].join(" ")}>{error}</div>}
    {notice && <div className={[GITHUB_FEEDBACK_BASE, GITHUB_FEEDBACK_TONE.success, "success"].join(" ")}>{notice}</div>}

    {!status?.gitInstalled || !status.ghInstalled ? <section className={[GITHUB_SETUP_CARD_BASE, GITHUB_SETUP_CARD_STRETCHED, "github-setup-guide"].join(" ")}>
      <div className={`${GITHUB_SETUP_ICON} text-center`}><Github size={22} /></div>
      <h2 className={GITHUB_SETUP_HEADING}>Set up GitHub tools</h2>
      <p className={GITHUB_SETUP_COPY}>Install Git and GitHub CLI, then restart Arc. Choose your operating system for matching instructions.</p>
      <label className={`${GITHUB_FIELD_CLASSES} w-full`}><span>Operating system</span><Select value={setupPlatform} onChange={(next) => setPlatformOverride(next as SetupPlatform)} options={[{ value: "windows", label: "Windows" }, { value: "linux", label: "Linux" }, { value: "macos", label: "macOS" }]} /></label>
      {setupPlatform === "linux" && <label className={`${GITHUB_FIELD_CLASSES} w-full`}><span>Linux distribution</span><Select value={linuxDistro} onChange={(next) => setLinuxDistro(next as LinuxDistro)} options={[{ value: "debian", label: "Ubuntu / Debian" }, { value: "fedora", label: "Fedora" }, { value: "arch", label: "Arch / Manjaro" }, { value: "opensuse", label: "openSUSE" }, { value: "alpine", label: "Alpine" }, { value: "other", label: "Other distribution" }]} /></label>}
      {!status?.gitInstalled && <SetupRequirement name={setupPlatform === "windows" ? "Git for Windows" : "Git"} command={setupCommands.git} url={gitInstallUrl} onOpen={(url) => void openLink(url)} />}
      {!status?.ghInstalled && <SetupRequirement name="GitHub CLI" command={setupCommands.gh} url={ghInstallUrl} onOpen={(url) => void openLink(url)} />}
      {setupPlatform === "linux" && <span className={`${GITHUB_HELP_BASE} max-w-[340px] self-center`}>Package names and commands can vary by distribution version. Official instructions cover additional distros.</span>}
    </section> : !status.authenticated ? <section className={[GITHUB_SETUP_CARD_BASE, GITHUB_SETUP_CARD_CENTERED].join(" ")}>
      <div className={GITHUB_SETUP_ICON}><Github size={24} /></div>
      <h2 className={GITHUB_SETUP_HEADING}>Set up GitHub with Arc</h2>
      {authActive ? <div className="github-auth-flow w-full grid justify-items-center gap-lg">
        <p className="m-0 text-app-secondary leading-[calc(var(--leading-normal)*1.0667)]">{authDeviceCode ? "Enter this one-time code on GitHub:" : "Starting secure GitHub sign-in…"}</p>
        {authDeviceCode && <div className="github-device-code w-full flex items-center justify-center gap-sm"><code className="flex-1 px-lg py-sm border border-app-border rounded-sm bg-app-canvas text-app-text font-ui! text-2xl font-medium tracking-[0.15em]">{authDeviceCode}</code><Button variant="secondary" onClick={() => void writeText(authDeviceCode).then(() => setNotice("Device code copied." )).catch((error_: unknown) => setAuthError(String(error_)))}>Copy code</Button></div>}
        <span className={`${GITHUB_HELP_BASE} max-w-[360px]`}>Browser opens automatically. Arc waits here until you approve sign-in.</span>
        {authDeviceCode && <Button variant="secondary" onClick={() => void openLink("https://github.com/login/device")}><ExternalLink size={15} /> Open GitHub device page</Button>}
        {authError && <span className="github-auth-error text-app-error text-sm leading-normal wrap-anywhere">{authError}</span>}
        <Button variant="ghost" size="sm" className={GITHUB_TEXT_BUTTON_AUTH} onClick={cancelAuth}>Cancel sign-in</Button>
      </div> : <>
        <p className={GITHUB_SETUP_COPY}>Sign in once. Arc completes GitHub’s device authorization inside this panel.</p>
        <Button variant="primary" disabled={busy} onClick={() => void beginAuth()}>{busy ? <LoaderCircle size={14} className="ui-motion-spin" /> : <Github size={15} />} Sign in to GitHub</Button>
        {authError && <span className="github-auth-error text-app-error text-sm leading-normal wrap-anywhere">{authError}</span>}
      </>}
    </section> : !status.isGithubRepo ? <>
      {!status.userName || !status.userEmail ? <IdentitySetup
        name={gitName}
        email={gitEmail}
        disabled={busy}
        onName={setGitName}
        onEmail={setGitEmail}
        onSave={() => void perform(() => invoke("github_configure_identity", { name: gitName, email: gitEmail }), "Git identity saved.")}
      /> : null}
      <Card className={[GITHUB_SETUP_CARD_BASE, GITHUB_SETUP_CARD_STRETCHED, "publish-card", "[&.ui-card]:rounded-md [&.ui-card]:bg-app-raised [&_.ui-card-body]:contents"].join(" ")}>
        <div className={`${GITHUB_SETUP_ICON} text-center`}><Upload size={22} /></div>
        <h2 className={GITHUB_SETUP_HEADING}>{status.isRepo ? "Publish this repository" : "Create a GitHub repository"}</h2>
        <p className={GITHUB_SETUP_COPY}>{status.isRepo
          ? "This folder has Git history but no GitHub remote. Create a repository and connect it."
          : "Create a GitHub repository from this folder. Arc initializes Git when needed."}</p>
        <label className={GITHUB_FIELD_CLASSES}><span>Repository name</span><Input value={repoName} onChange={(event) => setRepoName(event.target.value)} placeholder="my-project" /></label>
        <label className={GITHUB_FIELD_CLASSES}><span>Visibility</span><Select value={visibility} onChange={setVisibility} options={[{ value: "private", label: "Private" }, { value: "public", label: "Public" }]} /></label>
        <Button variant="primary" className="self-stretch mt-[calc(var(--space-xs)-1px)]" disabled={busy || !repoName.trim()} onClick={() => void perform(
          () => invoke("github_create_repo", { root: workspace, name: repoName.trim(), visibility }),
          "GitHub repository created.",
        )}>{busy ? <LoaderCircle size={14} className="ui-motion-spin" /> : <Plus size={14} />} Create repository</Button>
      </Card>
    </> : <>
      {status.behind > 0 && <div className={GITHUB_INCOMING_BANNER_CLASSES}>
        <ArrowDownToLine size={15} className="flex-none" />
        <span className="flex-1 leading-normal"><strong className="font-medium">{status.behind} new commit{status.behind === 1 ? "" : "s"}</strong> available to pull from GitHub.</span>
        <Button variant="secondary" className="[@media(max-width:600px)]:ml-auto" disabled={busy} onClick={() => void perform(() => invoke("github_pull", { root: workspace }), "Pulled changes.")}>Pull now</Button>
      </div>}
      {status.ahead > 0 && <div className={[GITHUB_FEEDBACK_BASE, GITHUB_FEEDBACK_TONE.neutral].join(" ")}><ArrowUpFromLine size={14} /> <strong>{status.ahead} local commit{status.ahead === 1 ? "" : "s"}</strong> ready to push.</div>}
      {status.remote && status.ahead === 0 && status.behind === 0 && <div className={[GITHUB_FEEDBACK_BASE, GITHUB_FEEDBACK_TONE.success, "success"].join(" ")}>Branch is up to date with GitHub.</div>}

      {!status.userName || !status.userEmail ? <IdentitySetup
        name={gitName}
        email={gitEmail}
        disabled={busy}
        onName={setGitName}
        onEmail={setGitEmail}
        onSave={() => void perform(() => invoke("github_configure_identity", { name: gitName, email: gitEmail }), "Git identity saved.")}
      /> : null}

      <section className={`github-section github-branch-row ${GITHUB_SECTION_WIDTH} mt-xl grid grid-cols-[minmax(0,1fr)_minmax(calc(var(--space-3xl)*4.6875),0.65fr)] items-end gap-sm [@media(max-width:600px)]:grid-cols-1`}>
        <label className={GITHUB_FIELD_CLASSES}><span>Current branch</span><Select value={status.branch ?? ""} disabled={busy || !status.branches.length} onChange={(next) => void perform(() => invoke("github_switch_branch", { root: workspace, branch: next }))} options={[...(!status.branch ? [{ value: "", label: "No branch" }] : []), ...status.branches.map((branch) => ({ value: branch, label: branch }))]} /></label>
        <div className={GITHUB_CREATE_BRANCH_CLASSES}><Input value={branchName} invalid={error === "Enter a branch name."} onChange={(event) => { setBranchName(event.target.value); if (error === "Enter a branch name.") setError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void createBranch(); } }} placeholder="New branch" aria-label="New branch name" />
          <IconButton label="Create and switch branch" disabled={busy || !branchName.trim()} onClick={() => void createBranch()}><Plus size={15} /></IconButton></div>
      </section>
      <section className={`github-sync-row ${GITHUB_SECTION_WIDTH} mt-[calc(var(--space-sm)+2px)] grid grid-cols-2 gap-sm`}>
        <Button variant="secondary" disabled={busy || !status.remote} onClick={() => void perform(() => invoke("github_pull", { root: workspace }))}><ArrowDownToLine size={14} /> Pull</Button>
        <Button variant="primary" disabled={busy || !status.remote || !status.branch} onClick={() => void perform(() => invoke("github_push", { root: workspace }))}><ArrowUpFromLine size={14} /> Push</Button>
      </section>

      <section className="github-section github-changes w-[min(1200px,calc(100%-var(--space-3xl)))] mx-auto mt-xl [@media(max-width:600px)]:w-[calc(100%_-_var(--space-2xl))]">
        <div className="github-section-heading h-[32px] flex items-center gap-sm border-b border-app-border"><strong className="text-md">Changes</strong><span className="min-w-[calc(var(--space-xl)+2px)] px-xs py-0.5 rounded-xl bg-app-hover text-app-secondary text-xs text-center">{status.changes.length}</span>
          {status.changes.length > 0 && <Button variant="ghost" size="sm" className={GITHUB_TEXT_BUTTON_BASE} disabled={busy} onClick={() => void stageAll()}>{status.changes.every((change) => change.staged) ? "Unstage all" : "Stage all"}</Button>}
        </div>
        {status.changes.length ? <div className="github-change-list max-h-[270px] overflow-auto border border-app-border-subtle rounded-md bg-app-raised">{status.changes.map((change) => {
          const statusKey = change.status.toLowerCase();
          const statusTone = statusKey === "added" || statusKey === "untracked" ? "added" : statusKey === "deleted" ? "deleted" : "neutral";
          return <label className={GITHUB_CHANGE_CLASSES} key={change.path}>
            <span className="relative flex-none w-[14px] h-[14px] has-[:disabled]:opacity-50">
              <input type="checkbox" className="peer relative w-full h-full flex-[0_0_14px] grid place-items-center m-0 appearance-none border border-app-border rounded-xs bg-app-raised cursor-pointer checked:border-app-focus-ring checked:bg-app-muted enabled:hover:border-app-focus-ring focus-visible:outline-2 focus-visible:outline-app-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed" checked={change.staged} disabled={busy} onChange={(event) => void perform(() => invoke("github_stage", { root: workspace, path: change.path, stage: event.target.checked }))} />
              <svg viewBox="0 0 12 12" width="12" height="12" fill="none" className="pointer-events-none absolute inset-0 m-auto size-[calc(var(--space-lg)*1)] text-app-text opacity-0 peer-checked:opacity-100" aria-hidden="true">
                <path d="m2.5 6.2 2.1 2.1 4.9-5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <Badge className={["github-change-status", statusKey, GITHUB_CHANGE_STATUS_BASE, GITHUB_CHANGE_STATUS_TONE[statusTone]].join(" ")} tone={change.status === "A" ? "success" : change.status === "D" ? "danger" : change.status === "M" ? "warning" : "neutral"}>{change.status.slice(0, 1)}</Badge>
            <span className="github-change-path min-w-0 truncate">{change.path}</span>
            <span className="github-change-kind ml-auto text-app-muted text-xs">{change.staged && change.unstaged ? "Staged + modified" : change.status}</span>
          </label>;
        })}</div> : <EmptyState compact icon={<Check size={15} />} title="No local changes" className="github-empty-changes h-[64px] text-md [&.ui-empty-state]:gap-sm" />}
      </section>

      <section className={GITHUB_COMMIT_SECTION_CLASSES}>
        <Input value={commitMessage} onChange={(event) => setCommitMessage(event.target.value)} placeholder="Summary (required)" aria-label="Commit summary" />
        <textarea className={GITHUB_COMMIT_TEXTAREA_CLASSES} value={commitDescription} onChange={(event) => setCommitDescription(event.target.value)} placeholder="Description (optional)" aria-label="Commit description" rows={3} />
        <Button variant="primary" className="github-commit-button w-full" disabled={busy || !commitMessage.trim() || !status.changes.some((change) => change.staged) || !status.userName || !status.userEmail} onClick={() => void perform(async () => {
          await invoke("github_commit", { root: workspace, message: commitMessage, description: commitDescription });
          setCommitMessage("");
          setCommitDescription("");
        }, "Changes committed.")}>{busy ? <LoaderCircle size={14} className="ui-motion-spin" /> : <Check size={14} />} Commit staged changes</Button>
      </section>

    </>}
    </>}
  </div>;
}

function IdentitySetup({ name, email, disabled, onName, onEmail, onSave }: {
  name: string;
  email: string;
  disabled: boolean;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onSave: () => void;
}) {
  return <Card className={GITHUB_IDENTITY_CARD_CLASSES} header="Set up commit identity">
    <span>Git uses this name and email on your commits. Arc saves them to your global Git config.</span>
    <Input value={name} onChange={(event) => onName(event.target.value)} placeholder="Your name" aria-label="Git name" />
    <Input value={email} onChange={(event) => onEmail(event.target.value)} placeholder="you@example.com" aria-label="Git email" />
    <Button variant="secondary" className="justify-self-start" disabled={disabled || !name.trim() || !email.trim()} onClick={onSave}>Save identity</Button>
  </Card>;
}
