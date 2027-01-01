import {
  agentComputers,
  agentFolders,
  agentModelCache,
  agentModels,
  agentToolStatuses,
  agentModelsForProvider,
  agentProjects,
  agentProviders,
  agentThreadFor,
  agentThreadSummaries,
  peerAgentProviders,
  peerProviderStatus,
  githubCliStatus,
  providerAvailability,
  providerStatus,
  threadDetail,
} from "./agents";
import { githubAccount, githubProfileGist, githubRepos, githubStatus } from "./github";
import { githubIssueDetail, githubIssuePage } from "./githubIssues";
import { peerOverview, remoteStatus } from "./remote";
import { sttModels, sttStatus } from "./stt";
import { usageOverview } from "./usage";
import { FIXTURE_MARKER } from "./time";
import {
  PREVIEW_APP_DATA,
  PREVIEW_HOME,
  PREVIEW_WORKSPACE,
  fixtureExists,
  readFixtureDir,
  readFixtureFile,
} from "./workspace";

type Args = Record<string, unknown> | undefined;
type Handler = (args: Args) => unknown;

const encoder = new TextEncoder();
const text = (value: string) => Array.from(encoder.encode(value));
const arg = (args: Args, key: string) => (args && typeof args[key] === "string" ? args[key] : "");

const pathDirs = new Map<number, string>([
  [2, `${PREVIEW_HOME}/.cache`],
  [3, `${PREVIEW_HOME}/.config`],
  [4, `${PREVIEW_HOME}/.local/share`],
  [5, `${PREVIEW_HOME}/.local/share`],
  [6, `${PREVIEW_HOME}/Documents`],
  [7, `${PREVIEW_HOME}/Downloads`],
  [12, "/tmp"],
  [13, `${PREVIEW_HOME}/.config/dev.arc.ide`],
  [14, PREVIEW_APP_DATA],
  [15, PREVIEW_APP_DATA],
  [16, `${PREVIEW_HOME}/.cache/dev.arc.ide`],
  [17, `${PREVIEW_APP_DATA}/logs`],
  [18, `${PREVIEW_HOME}/Desktop`],
  [21, PREVIEW_HOME],
]);

export const fixtureHandlers: Record<string, Handler> = { // eslint-disable-line quality/no-known-value-widening -- commands are looked up by their string id.
  startup_screen_check: () => {
    try {
      return localStorage.getItem("arc.preview.startupChooser") === "true";
    } catch {
      return false;
    }
  },
  startup_screen_confirm: () => {
    try {
      localStorage.removeItem("arc.preview.startupChooser");
    } catch {
      // The preview can run without storage.
    }
    return null;
  },
  workspace_access_allowed: () => true,
  workspace_grant_access: () => true,
  workspace_set_current: () => null,
  workspace_pick: () => PREVIEW_WORKSPACE,
  workspace_read_file: (args) => {
    const path = arg(args, "path");
    const content = readFixtureFile(path);
    if (content === null) throw new Error(`Could not read ${path}: file not found`);
    return { size: encoder.encode(content).length, content };
  },
  workspace_scan_files: (args) => {
    const root = arg(args, "root");
    const includeHidden = Boolean(args?.includeHidden);
    const ignored = new Set(["node_modules", ".git", "dist", "build", ".next", "target", "__pycache__", ".venv", "venv", ".cache"]);
    const files: { name: string; path: string; kind: "directory" | "file" }[] = [];
    const hiddenGrants: { path: string; directory: boolean }[] = [];
    const pending = [{ folder: root, prefix: "" }];
    while (pending.length && files.length < 5000) {
      const current = pending.pop();
      if (!current) break;
      for (const entry of readFixtureDir(current.folder)) {
        if (ignored.has(entry.name)) continue;
        if (entry.name.startsWith(".")) {
          if (!includeHidden) continue;
          hiddenGrants.push({ path: `${current.folder}/${entry.name}`, directory: entry.isDirectory });
        }
        const relative = current.prefix ? `${current.prefix}/${entry.name}` : entry.name;
        files.push({ name: entry.name, path: relative, kind: entry.isDirectory ? "directory" : "file" });
        if (entry.isDirectory) pending.push({ folder: `${current.folder}/${entry.name}`, prefix: relative });
      }
    }
    return { files, hiddenGrants, reachedLimit: false };
  },
  watch_project: () => null,
  unwatch_project: () => null,
  updater_check: () => null,
  github_status: () => githubStatus,
  github_auth_status: () => true,
  github_cli_status: () => githubCliStatus,
  github_account_get: () => githubAccount,
  github_oauth_start: () => ({
    attemptId: 1,
    userCode: "ABCD-1234",
    verificationUri: "https://github.com/login/device",
    expiresIn: 900,
    intervalSeconds: 5,
  }),
  github_oauth_poll: () => ({ status: "pending", intervalSeconds: 5, account: null }),
  github_oauth_cancel: () => null,
  github_oauth_logout: () => null,
  github_profile_gist_get: () => null,
  github_profile_gist_save: (args) => ({
    ...githubProfileGist,
    content: typeof args?.content === "string" ? args.content : "",
  }),
  github_list_repos: () => githubRepos,
  github_list_issues: (args) =>
    githubIssuePage(Number(args?.page ?? 1) || 1, Number(args?.perPage ?? 30) || 30),
  github_issue_detail: () => githubIssueDetail,
  github_fetch: () => null,
  remote_status: () => remoteStatus,
  peer_overview: () => peerOverview,
  peer_request: () => null,
  peer_approve: () => null,
  peer_reject: () => null,
  peer_join: () => null,
  peer_disconnect: () => null,
  peer_hide: () => null,
  agent_computers: () => agentComputers,
  push_status: () => ({ webSubscriptions: 1 }),
  stt_models: () => sttModels,
  stt_status: () => sttStatus,
  usage_overview: (args) => {
    const ids = args?.providerIds;
    if (!Array.isArray(ids)) return usageOverview;
    const allowed = new Set(ids.filter((id): id is string => typeof id === "string"));
    return {
      ...usageOverview,
      providers: usageOverview.providers.filter((provider) => allowed.has(provider.providerId)),
    };
  },
  agent_project_list: () => agentProjects,
  agent_folder_list: (args) => {
    const projectId = arg(args, "projectId");
    return projectId
      ? agentFolders.filter((folder) => folder.projectId === projectId)
      : agentFolders;
  },
  agent_folder_create: (args) => ({
    id: "folder-preview-new",
    projectId: arg(args, "projectId"),
    name: arg(args, "name") || "New folder",
    sortOrder: -1024,
    createdAt: "",
    updatedAt: "",
  }),
  agent_folder_rename: (args) => {
    const folder =
      agentFolders.find((entry) => entry.id === arg(args, "folderId")) ??
      agentFolders[0];
    return { ...folder, name: arg(args, "name") || folder.name };
  },
  agent_folder_delete: () => null,
  agent_sidebar_order: () => null,
  agent_provider_list: (args) =>
    arg(args, "source") === "env-peer"
      ? peerAgentProviders.filter((provider) => provider.sourceId === "env-peer")
      : arg(args, "source") === "env-indirect"
        ? peerAgentProviders.filter((provider) => provider.sourceId === "env-indirect")
        : agentProviders,
  agent_provider_status: (args) =>
    arg(args, "source") === "env-peer"
      ? peerProviderStatus
      : arg(args, "source") === "env-indirect"
        ? { ...peerProviderStatus, instanceId: "peer:env-indirect:opencode-default", sourceId: "env-indirect" }
        : providerStatus,
  agent_provider_start: () => providerStatus,
  agent_provider_detect: () => providerAvailability,
  agent_thread_list: (args) => {
    const projectId = arg(args, "projectId");
    return projectId ? agentThreadSummaries.filter((thread) => thread.projectId === projectId) : agentThreadSummaries;
  },
  agent_thread_open: (args) => threadDetail(arg(args, "threadId")),
  agent_thread_set_model: (args) => ({
    ...agentThreadFor(arg(args, "threadId")),
    model:
      args?.model && typeof args.model === "object"
        ? (args.model as {
            providerID: string;
            modelID: string;
            variant?: string;
          })
        : undefined,
  }),
  agent_thread_set_permission_mode: (args) => ({
    ...agentThreadFor(arg(args, "threadId")),
    permissionMode: arg(args, "mode") || "supervised",
  }),
  agent_thread_set_provider: (args) => ({
    ...agentThreadFor(arg(args, "threadId")),
    providerInstanceId: arg(args, "providerInstanceId"),
  }),
  agent_model_list: (args) =>
    agentModelsForProvider(arg(args, "providerInstanceId")),
  agent_model_cache: (args) =>
    arg(args, "source") === "env-peer"
      ? { "peer:env-peer:opencode-default": agentModels }
      : arg(args, "source") === "env-indirect"
        ? { "peer:env-indirect:opencode-default": agentModels }
        : agentModelCache(),
  agent_agent_list: () => [{ id: "build", name: "build" }, { id: "plan", name: "plan" }],
  agent_command_list: () => [{ name: "init", description: "Create an AGENTS.md" }],
  agent_skill_list: () => [],
  agent_reconcile: () => null,
  agent_active_thread_set: () => null,
  agent_notification_prefs_set: () => null,
  agent_efficiency_prefs_set: (args) => args?.prefs ?? {},
  agent_tools_status: () => agentToolStatuses,
  agent_tool_set_enabled: (args) => agentToolStatuses.map((tool) => tool.id === arg(args, "toolId") ? { ...tool, enabled: Boolean(args?.enabled) } : tool),
  agent_tool_install: (args) => agentToolStatuses.find((tool) => tool.id === arg(args, "toolId")) ?? agentToolStatuses[0],
  agent_tool_update: (args) => agentToolStatuses.find((tool) => tool.id === arg(args, "toolId")) ?? agentToolStatuses[0],
  agent_tool_rollback: (args) => agentToolStatuses.find((tool) => tool.id === arg(args, "toolId")) ?? agentToolStatuses[0],
  agent_tool_uninstall: (args) => agentToolStatuses.find((tool) => tool.id === arg(args, "toolId")) ?? agentToolStatuses[0],
  agent_workspace_focus_set: () => null,
  agent_workspace_focus_get: () => ({ filePath: `${PREVIEW_WORKSPACE}/src/App.tsx`, line: 42, gitRoot: PREVIEW_WORKSPACE, selectionText: null }),
  agent_thread_policy_set: (args) => ({ ...agentThreadFor(arg(args, "threadId")), freshModeOverride: args?.freshModeOverride ?? undefined, freshThresholdOverride: args?.freshThresholdOverride ?? undefined }),
  agent_thread_fresh_session: (args) => ({ ...agentThreadFor(arg(args, "threadId")), freshSessionPending: true, handoffPending: true }),
  debug_breakpoints_load: () => [],
  debug_breakpoints_save: () => null,
  "plugin:app|version": () => "0.0.0-preview",
  "plugin:app|name": () => "Arc",
  "plugin:path|resolve_directory": (args) => pathDirs.get(Number(args?.directory)) ?? PREVIEW_HOME,
  "plugin:path|resolve": (args) => (Array.isArray(args?.paths) ? (args.paths as string[]).join("/") : ""),
  "plugin:path|join": (args) => (Array.isArray(args?.paths) ? (args.paths as string[]).join("/").replaceAll(/\/+/g, "/") : ""),
  "plugin:path|dirname": (args) => arg(args, "path").replace(/\/[^/]*$/, "") || "/",
  "plugin:path|basename": (args) => arg(args, "path").split("/").pop() ?? "",
  "plugin:fs|exists": (args) => fixtureExists(arg(args, "path")),
  "plugin:fs|read_dir": (args) => readFixtureDir(arg(args, "path")),
  "plugin:fs|read_text_file": (args) => {
    const content = readFixtureFile(arg(args, "path"));
    if (content === null) throw new Error(`No such file: ${arg(args, "path")}`);
    return text(content);
  },
  "plugin:fs|read_file": (args) => text(readFixtureFile(arg(args, "path")) ?? ""),
  "plugin:fs|mkdir": () => null,
  "plugin:fs|remove": () => null,
  "plugin:webview|set_webview_zoom": () => null,
  "plugin:window|set_decorations": () => null,
  "plugin:fs|write_text_file": () => null,
  "plugin:fs|write_file": () => null,
  "plugin:fs|stat": (args) => ({
    isFile: readFixtureFile(arg(args, "path")) !== null,
    isDirectory: readFixtureFile(arg(args, "path")) === null,
    isSymlink: false,
    size: (readFixtureFile(arg(args, "path")) ?? "").length,
    mtime: null,
    atime: null,
    birthtime: null,
    readonly: false,
  }),
  "plugin:window|is_maximized": () => false,
  "plugin:window|is_fullscreen": () => false,
  "plugin:window|is_focused": () => true,
  "plugin:window|scale_factor": () => 1,
  "plugin:window|theme": () => "dark",
};

export const fixtureMarker = FIXTURE_MARKER;
