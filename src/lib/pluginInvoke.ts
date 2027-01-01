const BLOCKED_COMMANDS = new Set([
  "workspace_grant_access",
  "workspace_allow_hidden_paths",
  "workspace_scan_files",
  "updater_check",
  "updater_install",
  "agent_provider_detect",
  "agent_computers",
  "agent_thread_create_owned",
  "agent_thread_set_instructions",
  "agent_thread_mcp_set",
  "agent_thread_mcp_clear",
  "agent_workspace_focus_set",
  "agent_workspace_focus_get",
  "agent_tool_install",
  "agent_tool_update",
  "agent_tool_rollback",
  "agent_tool_uninstall",
  "usage_overview",
  "github_account_get",
  "github_oauth_start",
  "github_oauth_poll",
  "github_oauth_cancel",
  "github_oauth_logout",
  "github_profile_gist_get",
  "github_profile_gist_save",
]);

const BLOCKED_PREFIXES = [
  "plugin_secret_",
  "remote_",
  "peer_",
  "push_",
  "stt_",
  "debug_",
];

export function isPluginCommandBlocked(command: string): boolean {
  return (
    BLOCKED_COMMANDS.has(command) ||
    BLOCKED_PREFIXES.some((prefix) => command.startsWith(prefix))
  );
}

export function assertPluginCommandAllowed(command: string): void {
  if (isPluginCommandBlocked(command))
    throw new Error(`Command ${command} is not available to plugins.`);
}
