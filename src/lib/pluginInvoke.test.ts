import { describe, expect, it } from "vitest";
import { assertPluginCommandAllowed, isPluginCommandBlocked } from "./pluginInvoke";

describe("plugin invoke denylist", () => {
  it("blocks host-only commands", () => {
    for (const command of [
      "workspace_grant_access",
      "workspace_allow_hidden_paths",
      "workspace_scan_files",
      "updater_check",
      "updater_install",
      "plugin_secret_get",
      "plugin_secret_set",
      "preview_webview_navigate",
      "remote_start",
      "remote_link_reset",
      "push_web_subscribe",
      "stt_start",
      "stt_stop",
      "stt_model_install",
      "agent_provider_detect",
      "agent_thread_create_owned",
      "agent_thread_set_instructions",
      "agent_thread_mcp_set",
      "agent_thread_mcp_clear",
      "usage_overview",
      "github_account_get",
      "github_oauth_start",
      "github_oauth_poll",
      "github_oauth_cancel",
      "github_oauth_logout",
      "github_profile_gist_get",
      "github_profile_gist_save",
      "debug_start",
      "debug_stop",
      "debug_restart",
      "debug_request",
      "debug_breakpoints_load",
      "debug_breakpoints_save",
    ])
      expect(isPluginCommandBlocked(command)).toBe(true);
    expect(() => assertPluginCommandAllowed("workspace_grant_access")).toThrow(
      "Command workspace_grant_access is not available to plugins.",
    );
  });

  it("allows plugin commands", () => {
    for (const command of ["plugin_process_spawn", "github_status", "terminal_write"])
      expect(isPluginCommandBlocked(command)).toBe(false);
  });
});
