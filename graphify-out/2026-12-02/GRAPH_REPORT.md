# Graph Report - vdb-ide  (2026-12-02)

## Corpus Check
- 174 files · ~258,627 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 35 file(s) not represented in the graph (top: .css 30, (none) 2, .icns 1)

## Summary
- 3418 nodes · 7641 edges · 155 communities (145 shown, 10 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 509 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b6151977`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Plugin Runtime Core
- lib.rs
- App Shell and Editor
- Managed Process Registry
- steps
- Plugin Hook Surface
- Agent Kit Build Wizard
- Agent context usage
- github.rs
- codex.rs
- react
- settings.ts
- manager.rs
- Tauri App Configuration
- Component catalog
- monacoPlugins.ts
- Plugin Editor Providers
- PluginPanel.tsx
- preview.rs
- remote/mod.rs
- App TS Config
- Arc Plugin API Reference
- themeGenerator.ts
- types.rs
- Node TS Config
- .lock
- with
- opencode.rs
- Audit fix plan
- Mobile Agent Notifications via Direct Connection
- Plugin API on Monaco
- config.rs
- handoff.rs
- Agents Parity: Remote Website and Mobile App
- push/store.rs
- Arc Remote Development Plan
- plugin/process.rs
- 3. Milestone 1B — OpenCode integration
- check-ui.mjs
- AgentState
- types.ts
- iso_now
- Tauri Capability Scope
- NPM Scripts
- ThemeColors
- Arc App Icons
- Import Glob Types
- Rust Entry and Migration
- AppImage Installer Script
- auth.rs
- Root TS References
- Arc Tailscale Remote Access and Mobile Plan
- monaco.ts
- showArcDialog
- FileBrowser.tsx
- Arc Binary Target
- server.rs
- fs.rs
- Web View Panel Research
- Should fix
- find_executable
- Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen
- Agent Completion Notifications
- DesktopAgentsWorkspace.tsx
- package.json
- AgentComposer.tsx
- tailscale.rs
- acp.rs
- ProcessManager
- provider_process.rs
- SettingsPanel.tsx
- 7. Recommended UI/UX
- release.yml
- with
- AI Workspace Research: Multi-Agent Project Management for Arc Editor
- strategy
- 2. Milestone 1A — Foundation
- 3. T3 Code architecture analysis
- notify.rs
- 7. Security
- Ctx
- 6. Agent Integration Details
- 8. Implementation Roadmap
- 6. Project and conversation management
- updater.rs
- auth.rs
- 13. Testing strategy
- types.ts
- 5. Skills and MCP compatibility
- agent/events.rs
- Architecture
- Implementation phases
- emitMcpEvent
- ThemeMaker.tsx
- Settings UX redesign
- channel-pointer
- Settings UX research and redesign
- remote/mod.rs
- arc-modern-theme-port.md
- Background Agents and Tray
- PluginPanel.tsx
- workspace.rs
- AppSettings
- themeCss
- lib/transport.ts
- 3. Drop files and folders from the OS into the file explorer
- RemotePanel.tsx
- Terminal providers in Agents: FreePi and Freebuff
- editorCompletion.ts
- web.rs
- components/agents/AgentTranscript.tsx
- push/mod.rs
- 3. Proposed Architecture
- terminal.rs
- 2. Existing Arc Editor architecture
- 9. Data models and state management
- ws.rs
- agent/store.rs
- 4. Milestone 1C — Safety and reliability
- TerminalBuffer
- tray.rs
- Agents question prompt and subagent tree
- Backend architecture
- Arc: Allo type upgrade and unslop cleanup
- AI Workspace Implementation Plan — Phase 1
- components/agents/AgentQuestionCard.tsx
- src/main.tsx
- 12. Implementation roadmap
- Risks and mitigations
- Type system
- Implementation phases
- GithubPanel.tsx
- net.rs
- Arc Plugin Marketplace Plan
- 10. Security and performance considerations
- Implementation phases
- Frontend architecture
- 1. Current Architecture
- Target behaviour
- Design
- spawnPluginProcess
- ThemeDefinition
- 4. Architecture
- Implementation phases
- 4. Provider integration comparison
- rpc.rs
- pluginInvoke.ts
- Test plan
- Scope
- vitest
- PushState

## God Nodes (most connected - your core abstractions)
1. `AgentState` - 99 edges
2. `usePluginRuntime()` - 81 edges
3. `iso_now()` - 55 edges
4. `AgentManager` - 53 edges
5. `emit()` - 50 edges
6. `react` - 44 edges
7. `Button()` - 44 edges
8. `App()` - 43 edges
9. `Ctx` - 37 edges
10. `dispatch()` - 37 edges

## Surprising Connections (you probably didn't know these)
- `1.2 How the current editor project works` --references--> `requestWorkspaceAccess()`  [INFERRED]
  plans/remote-development-plan.md → src/App.tsx
- `4.3 Active-thread and preference state` --references--> `EditorPane()`  [INFERRED]
  plans/agent-completion-notifications.md → src/App.tsx
- `Phase 1 - Desktop notifications (this repo)` --references--> `EditorPane()`  [INFERRED]
  plans/agent-completion-notifications.md → src/App.tsx
- `Phase 5: Decorations, diagnostics, language, keys` --references--> `EditorPane()`  [INFERRED]
  plans/plugin-api-monaco.md → src/App.tsx
- `Phase 2 — Row and spacing system` --references--> `SettingRow()`  [INFERRED]
  research/settings-ux-redesign.md → src/components/SettingsPanel.tsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (155 total, 10 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (99): 4.3 Close-to-tray, Phase 1: Types and language registration, ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders (+91 more)

### Community 1 - "lib.rs"
Cohesion: 0.04
Nodes (21): Item, AllFeatures, app_hide_to_tray(), app_quit(), appimage_env(), appimage_env_edits(), APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS (+13 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.04
Nodes (68): prettier@^3.10.1, File changes, prettier, 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), BuildWizard (+60 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.09
Nodes (10): create(), JobHandle, log(), ManagedProcess, prepare_command(), Registry, STOP_GRACE, stops_the_whole_process_group() (+2 more)

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.05
Nodes (47): Install and update flow, addPluginLanguageProvider(), assertSafePluginFile(), builtinPackages, configurationEntries(), configurationStorageKey(), confirmPluginInstall(), currentVisibility() (+39 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.14
Nodes (26): BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath(), BuilderTarget, emptyPluginAnswers() (+18 more)

### Community 7 - "Agent context usage"
Cohesion: 0.11
Nodes (18): Acceptance criteria, ACP, Agent context usage, Assumptions and unresolved decisions, Backend flow, Codex, Composer rendering, Frontend (+10 more)

### Community 8 - "github.rs"
Cohesion: 0.14
Nodes (42): clone_target(), describe_change(), gh_command(), git_command(), git_commands_disable_terminal_prompts(), git_config_value(), git_output(), github_auth_status() (+34 more)

### Community 9 - "codex.rs"
Cohesion: 0.20
Nodes (3): CodexClient, REQUEST_TIMEOUT, SpawnedCodex

### Community 10 - "react"
Cohesion: 0.12
Nodes (18): react, AgentBranchPicker(), BranchStatus, AgentModePicker(), MODES, usePopoverMaxHeight(), BadgeProps, ButtonProps (+10 more)

### Community 11 - "settings.ts"
Cohesion: 0.10
Nodes (26): Phase 2: Remote Development security, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings, terminalTheme(), TerminalView() (+18 more)

### Community 12 - "manager.rs"
Cohesion: 0.05
Nodes (59): acp_context_usage(), acp_options(), acp_session_thread(), AcpRuntime, ACTIVE_RUN_STATES, advances_terminal_session_ids(), agent_notification_test(), agent_project_pick() (+51 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "Component catalog"
Cohesion: 0.08
Nodes (25): Arc design system, Badge, Button, Card, Checklist, Component catalog, Context menu, Deferred items (+17 more)

### Community 15 - "monacoPlugins.ts"
Cohesion: 0.07
Nodes (48): allLanguageIds(), BridgeOptions, commandBridgeIds, completionKinds, diagnosticToMarker(), documentSymbol(), encodeSemanticTokens(), foldingKinds (+40 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.20
Nodes (25): Plugin API (v2), activeLanguageContext(), applyMonacoEdits(), applyPluginWorkspaceEdit(), locationLabel(), normalizeLocation(), normalizeLocationList(), normalizeWorkspaceEdit() (+17 more)

### Community 17 - "PluginPanel.tsx"
Cohesion: 0.17
Nodes (22): asRecord(), assertSafePath(), comparePrerelease(), compareVersions(), fetchPluginFiles(), fetchPluginIcon(), fetchRegistryIndex(), fetchVerifiedFile() (+14 more)

### Community 18 - "preview.rs"
Cohesion: 0.05
Nodes (52): request(), request_with_host(), build_local_server_filter(), check_frame_headers(), create_local_http_server(), decode_url_path(), directory_listing(), frame_check_blocks_framing_headers() (+44 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.26
Nodes (20): lock(), remote_auto_start_set(), remote_config_get(), remote_config_set(), remote_firewall_allow(), remote_lan_set(), remote_link_reset(), remote_session_revoke() (+12 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Plugin API Reference"
Cohesion: 0.08
Nodes (32): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+24 more)

### Community 22 - "themeGenerator.ts"
Cohesion: 0.11
Nodes (33): Palette rules, normalizeThemeDefinition(), channelHex(), clamp(), colorOr(), contrastRatio(), DEFAULT_GENERATE_OPTIONS, ensureContrast() (+25 more)

### Community 23 - "types.rs"
Cohesion: 0.15
Nodes (21): AgentApproval, AgentContextUsage, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance (+13 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - ".lock"
Cohesion: 0.12
Nodes (41): emit(), acp_interrupt(), agent_active_thread_set(), agent_agent_list(), agent_approval_respond(), agent_command_list(), agent_notification_prefs_set(), agent_project_add() (+33 more)

### Community 26 - "with"
Cohesion: 0.09
Nodes (26): run, runs-on, steps, jobs, frontend, rust, name, on (+18 more)

### Community 27 - "opencode.rs"
Cohesion: 0.05
Nodes (66): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+58 more)

### Community 28 - "Audit fix plan"
Cohesion: 0.06
Nodes (30): 1.1 Confine remote static assets, 1.2 Add session expiry, 1.3 Write private files atomically, 1.4 Limit pairing per client, 1.5 Restrict remote project paths, 1.6 Warn about plain HTTP on LAN, 2.1 Use semantic version comparison in the updater, 2.2 Sync transcript appends (+22 more)

### Community 29 - "Mobile Agent Notifications via Direct Connection"
Cohesion: 0.07
Nodes (28): 10. Risks and edge cases, 11. Acceptance criteria, 12. Assumptions and open decisions, 1. Goal, 2. Non-goals, 3. Why not a relay, 4. Current project findings, 5.1 Data flow (+20 more)

### Community 30 - "Plugin API on Monaco"
Cohesion: 0.07
Nodes (29): Acceptance criteria, Architecture, Assumptions, Completion items, Decorations, Diagnostics, Folding providers, Goal (+21 more)

### Community 31 - "config.rs"
Cohesion: 0.14
Nodes (7): DEFAULT_ACCESS_TOKEN_TTL_DAYS, environment_id_survives_reload(), old_configs_load_with_lan_off_and_expiring_tokens(), PRIVATE_FILE_COUNTER, temp_path(), write_private_file(), writes_config_with_private_permissions()

### Community 32 - "handoff.rs"
Cohesion: 0.18
Nodes (23): build(), build_with(), compact(), compacts_tool_output_to_preview(), compose(), compose_keeps_new_text_last_and_unchanged(), excludes_reasoning(), FIRST_MESSAGE_MAX_CHARS (+15 more)

### Community 33 - "Agents Parity: Remote Website and Mobile App"
Cohesion: 0.06
Nodes (30): 2.1 `AgentsWorkspace`, 2.2 `AgentSidebar`, 2.3 `AgentConversation`, 2.5 Remaining component ports, 2.6 Agents CSS, 2.7 Remote integration, 2.8 Remote Tauri-import audit, 4.1 Shared UI primitives (+22 more)

### Community 34 - "push/store.rs"
Cohesion: 0.17
Nodes (12): caps_web_subscriptions(), is_allowed_push_endpoint(), LEGACY_FCM_FILE_NAME, loads_v1_store_and_removes_legacy_secret(), MAX_ENDPOINT_BYTES, MAX_WEB_SUBSCRIPTIONS, pruning_removes_endpoint(), PushStatus (+4 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.09
Nodes (21): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+13 more)

### Community 36 - "plugin/process.rs"
Cohesion: 0.13
Nodes (14): plugin_process_close_stdin(), PLUGIN_PROCESS_COUNTER, plugin_process_exec(), plugin_process_spawn(), plugin_process_stop(), plugin_process_write(), PluginProcess, PluginProcessErrorEvent (+6 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.22
Nodes (9): 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests, 3.8 Acceptance criteria, 3.9 Regressions and risks (+1 more)

### Community 38 - "check-ui.mjs"
Cohesion: 0.11
Nodes (14): actual, baselinePath, componentsHex, counts, failures, files, hexScopeAllowlist, root (+6 more)

### Community 39 - "AgentState"
Cohesion: 0.10
Nodes (61): acp_content_text(), acp_fallback_item_id(), acp_reader(), acp_runs_without_message_ids_get_separate_items(), acp_thread_for_session(), acp_tool_item(), acp_tool_status(), AcpApprovalRequest (+53 more)

### Community 40 - "types.ts"
Cohesion: 0.12
Nodes (39): Dialog, Acceptance Criteria, Reference Sources, Phase 1: Make the shared desktop surface client-safe, Current state (verified), Dialog theming fix, Goal, Phase 2: Primitives (3–4 days) (+31 more)

### Community 41 - "iso_now"
Cohesion: 0.24
Nodes (23): iso_now(), new_id(), acp_send(), active_run_id(), agent_terminal_launch(), agent_thread_send(), agent_thread_set_provider(), build_pending_handoff() (+15 more)

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.22
Nodes (9): scripts, build, build:remote, check:ui, dev, dev:lan, preview, tauri (+1 more)

### Community 44 - "ThemeColors"
Cohesion: 0.09
Nodes (30): Architecture, Assumptions and open decisions, Current state, Editor instance and models, Editor options from settings, Feature parity matrix, Goal, Language setup (+22 more)

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "auth.rs"
Cohesion: 0.19
Nodes (13): AuthStore, distinguishes_expired_and_live_sessions(), is_expired(), limits_pairing_per_client_and_globally(), now_ms(), pairing_window_drops_old_attempts(), pruning_expired_sessions_persists_across_reload(), random_token() (+5 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "monaco.ts"
Cohesion: 0.09
Nodes (24): monaco-editor@^0.58.0, Implementation phases, Initialization and workers, Phase 0: Compatibility spike (0.5-1 day), Phase 1: Foundation modules, Phase 2: Editor pane swap, Phase 3: Parity features, Phase 4: Themes and CSS (+16 more)

### Community 53 - "showArcDialog"
Cohesion: 0.08
Nodes (25): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Accessibility, Add project, Agents Chats and Projects Redesign, Archived section (+17 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.14
Nodes (21): ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf(), fetchFile(), FileBrowser() (+13 more)

### Community 58 - "server.rs"
Cohesion: 0.08
Nodes (50): access(), access_token_valid(), allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, AppState, authorize(), bad_request() (+42 more)

### Community 59 - "fs.rs"
Cohesion: 0.19
Nodes (18): Entry, FileMeta, has_hidden_component(), IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES (+10 more)

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "find_executable"
Cohesion: 0.40
Nodes (5): github_cli_status(), GithubCliStatus, run_with_timeout_stops_slow_commands(), find_executable(), plugin_process_which()

### Community 63 - "Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen"
Cohesion: 0.13
Nodes (14): Acceptance criteria, Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen, Assumptions, Confirmed decisions, Data and API changes, Frontend API additions, Non-goals, Remote RPC (+6 more)

### Community 64 - "Agent Completion Notifications"
Cohesion: 0.08
Nodes (24): 10. Firebase setup (manual, Phase 3), 1. Goal, 2. Non-goals, 3. Current project findings, 4.1 One completion gate, three transports, 4.2 Desktop notification library, 4.3 Active-thread and preference state, 4.4 Remote browser push (+16 more)

### Community 65 - "DesktopAgentsWorkspace.tsx"
Cohesion: 0.14
Nodes (19): DesktopAgentsWorkspace(), desktopFiles, startGithubAuth(), useDesktopAgentsHost(), AgentsHost, AgentsHostContext, AgentsHostFiles, AgentTerminalPaneProps (+11 more)

### Community 66 - "package.json"
Cohesion: 0.09
Nodes (29): dependencies, jszip@^3.10.2, lucide-react@^0.468.0, qrcode.react@^4.2.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0, remark-gfm@^4.0.1 (+21 more)

### Community 67 - "AgentComposer.tsx"
Cohesion: 0.25
Nodes (14): 2.4 `AgentComposer`, AgentComposer(), Attachment, fileName(), formatCompactTokens(), imageKey(), newAttachmentId(), pathsFromTransfer() (+6 more)

### Community 68 - "tailscale.rs"
Cohesion: 0.17
Nodes (20): cache(), CACHE, CACHE_TTL, cli_error(), detect(), disable_serve(), enable_serve(), fallback() (+12 more)

### Community 69 - "acp.rs"
Cohesion: 0.16
Nodes (7): AcpClient, advertises_form_elicitation_and_subagents(), client_capabilities(), INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), SpawnedAcp

### Community 70 - "ProcessManager"
Cohesion: 0.14
Nodes (29): spawn(), spawn(), random_hex(), acp_custom_question(), acp_launch(), acp_models(), acp_models_for_provider(), AcpLaunch (+21 more)

### Community 71 - "provider_process.rs"
Cohesion: 0.13
Nodes (14): accepts_supported_versions(), extracts_version_token_from_prefixed_output(), identifies_foreign_credentials(), is_foreign_credential(), login_shell_lookup(), MAX_MAJOR, MIN_VERSION, parse_listening_port() (+6 more)

### Community 72 - "SettingsPanel.tsx"
Cohesion: 0.12
Nodes (15): SettingsPanel, editorFonts, fontAvailability, FontOption, genericFonts, interfaceFonts, SETTINGS_INDEX, SETTINGS_NAV_GROUPS (+7 more)

### Community 73 - "7. Recommended UI/UX"
Cohesion: 0.17
Nodes (12): 7.10 Why this UI wins, 7.11 Unresolved UI questions, 7.1 Decision, 7.2 Main wireframe, 7.3 Empty states, 7.4 Project group and thread row anatomy, 7.5 Chat header and actions, 7.6 Composer (+4 more)

### Community 74 - "release.yml"
Cohesion: 0.18
Nodes (10): jobs, strip-signatures, name, on, push, permissions, contents, tags (+2 more)

### Community 75 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, generateReleaseNotes, node-version, prerelease, releaseName (+4 more)

### Community 76 - "AI Workspace Research: Multi-Agent Project Management for Arc Editor"
Cohesion: 0.11
Nodes (18): 11.1 Risk register, 11.2 Claim corrections from earlier research, 11.3 Limitations accepted for v1, 11. Technical limitations and risks, 15. Final recommendation, 1. Executive summary, 8.1 Layers, 8.2 Responsibilities (+10 more)

### Community 77 - "strategy"
Cohesion: 0.20
Nodes (10): runs-on, strategy, args, os, prereleaseArgs, build, include, fail-fast (+2 more)

### Community 78 - "2. Milestone 1A — Foundation"
Cohesion: 0.15
Nodes (14): 2.10 Regressions and risks, 2.1 Files, 2.2 Backend changes, 2.3 Data structures, 2.4 Persistence, 2.5 Frontend changes, 2.6 Reused Arc functionality, 2.7 Dependencies (+6 more)

### Community 79 - "3. T3 Code architecture analysis"
Cohesion: 0.20
Nodes (10): 3.1 Ownership boundaries, 3.2 Orchestration pipeline, 3.3 Provider adapter model, 3.4 ACP policy, 3.5 Sessions, idle release, process ownership, 3.6 T3 UI model, 3.7 T3 data model, simplified, 3.8 What to reuse in Arc (+2 more)

### Community 80 - "notify.rs"
Cohesion: 0.21
Nodes (16): body_for(), CompletionNotification, disabled_never_notifies(), finished_main_run_notifies(), focused_active_thread_is_silent(), focused_agents_tab_hidden_notifies(), focused_other_thread_notifies(), hidden_notifies() (+8 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "Ctx"
Cohesion: 0.14
Nodes (11): FORWARDED_EVENTS, start(), Ctx, next_generation(), restart_if_running(), ServerHandle, start_locked(), start_server() (+3 more)

### Community 83 - "6. Agent Integration Details"
Cohesion: 0.25
Nodes (8): 6.1 RPC contract, 6.2 Dispatcher implementation, 6.3 Provider lifecycle, 6.4 Approvals and questions, 6.5 Messages and runs, 6.6 Agent project creation, 6.7 Worktrees, 6. Agent Integration Details

### Community 84 - "8. Implementation Roadmap"
Cohesion: 0.25
Nodes (8): 8. Implementation Roadmap, Phase 0 — Foundations, Phase 1 — Remote server skeleton and pairing, Phase 2 — Files area, Phase 3 — Agents area, Phase 4 — Hardening and multi-device, Phase 5 — Internet access, Phase 6 — Future work

### Community 85 - "6. Project and conversation management"
Cohesion: 0.25
Nodes (8): 6.1 Concepts, 6.2 T3 project and conversation management, 6.3 Arc current state, 6.4 Recommended model, 6.5 Thread lifecycle, 6.6 Editor coordination, 6.7 Comparison, 6. Project and conversation management

### Community 86 - "updater.rs"
Cohesion: 0.15
Nodes (12): compares_update_versions_semantically(), PendingUpdate, update_endpoint(), update_is_newer(), UpdateDownloadEvent, Finished, Progress, Started (+4 more)

### Community 87 - "auth.rs"
Cohesion: 0.14
Nodes (13): ALL_SCOPES, constant_time_eq(), csrf_for(), hash_token(), hashes_tokens_and_derives_csrf(), MAX_SESSIONS, PAIRING_MAX_GLOBAL_PER_WINDOW, PAIRING_MAX_PER_WINDOW (+5 more)

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "types.ts"
Cohesion: 0.08
Nodes (58): Current project findings, Data model, Types, Data model, Events, Persistence, Rust types in `src-tauri/src/agent/types.rs`, Store in `src/lib/agents/store.ts` (+50 more)

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "agent/events.rs"
Cohesion: 0.14
Nodes (10): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+2 more)

### Community 92 - "Architecture"
Cohesion: 0.24
Nodes (19): Architecture, Category model, Files and exact touch points, Navigation behavior, Page rendering, Phase 2: Row and spacing system, Search behavior, Storage migration (+11 more)

### Community 93 - "Implementation phases"
Cohesion: 0.15
Nodes (13): Implementation phases, Phase 0: Baseline, Phase 10: Motion, Phase 11: Verification and docs, Phase 1: Font foundation, Phase 2: Spacing, Phase 3: Color, Phase 4: Icons (+5 more)

### Community 94 - "emitMcpEvent"
Cohesion: 0.27
Nodes (11): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), exposeMcp(), handleMcpHostRequest() (+3 more)

### Community 95 - "ThemeMaker.tsx"
Cohesion: 0.18
Nodes (16): ThemeMaker, hexWithRgb(), hsvFromRgb(), rgbFromHex(), rgbFromHsv(), ThemeColorPicker(), cloneTheme(), COLOR_LABELS() (+8 more)

### Community 96 - "Settings UX redesign"
Cohesion: 0.13
Nodes (14): Acceptance summary, Assumptions and open decisions, Confirmed requirements, Current findings, Goal, Implementation phases, Layout specification, Non-goals (+6 more)

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "Settings UX research and redesign"
Cohesion: 0.11
Nodes (18): 1. Information architecture, 2. Navigation behavior, 3. Layout and spacing, 4. State and correctness, Acceptance checklist, Category order, Direction, Findings (+10 more)

### Community 99 - "remote/mod.rs"
Cohesion: 0.12
Nodes (29): RemoteConfig, active_firewall(), address_rank(), allow_firewall(), base_url(), bind_addresses(), binds_loopback_and_tailscale_unless_lan_enabled(), bootstrap() (+21 more)

### Community 101 - "Background Agents and Tray"
Cohesion: 0.12
Nodes (16): 10. Assumptions and open decisions, 1. Goal, 2. Non-goals, 3. Current project findings, 5. Implementation phases, 6. Test and verification plan, 7. Risks and edge cases, 8. Optional polish (only if requested) (+8 more)

### Community 102 - "PluginPanel.tsx"
Cohesion: 0.14
Nodes (12): react-markdown@^10.1.0, UI changes, react-markdown, PluginPanel, PluginDocs, PluginIcon(), PluginPanel(), MarketplaceEntry (+4 more)

### Community 103 - "workspace.rs"
Cohesion: 0.08
Nodes (47): now_millis(), test_dir(), confirm_workspace_access(), copy_directory(), copy_directory_does_not_follow_symlinked_directories(), copy_import_directory(), copy_symlink(), destination_within_workspace() (+39 more)

### Community 104 - "AppSettings"
Cohesion: 0.13
Nodes (14): "Open in" split button, Conventions to follow, Full project review fixes, Goal, Order and commits, Risks, Scope, Verification (+6 more)

### Community 105 - "themeCss"
Cohesion: 0.07
Nodes (34): Color tokens, Radius, control, motion, z-index, Space tokens, Token contract, Type family, Type tokens, Assumptions, Automated (+26 more)

### Community 106 - "lib/transport.ts"
Cohesion: 0.09
Nodes (36): Architecture, Capability rules, Findings and required changes, Phase 1: data loss, Phase 3: agent persistence and providers, Phase 4: cross-platform and blocking, Phase 6: shared agents UI (M8), Phase 7: CI, dependencies, docs, cleanup (+28 more)

### Community 107 - "3. Drop files and folders from the OS into the file explorer"
Cohesion: 0.07
Nodes (27): 1. Immediate autocomplete and Enter-to-accept in HTML, 2. Web preview white lines while scrolling, 3. Drop files and folders from the OS into the file explorer, 4. CSS color swatch and picker, Assumptions, Backend, Current state, Diagnosis before code (+19 more)

### Community 108 - "RemotePanel.tsx"
Cohesion: 0.29
Nodes (7): RemotePanel, REMOTE_CHANGED_EVENT, remoteApi, RemoteRoute, RemoteSession, RemoteStatus, TailscaleInfo

### Community 109 - "Terminal providers in Agents: FreePi and Freebuff"
Cohesion: 0.15
Nodes (12): Acceptance criteria, Assumptions, Existing code to reuse, Findings that shape the design, Goal, Implementation phases, Neither CLI has a machine protocol (verified 2026-12-01), Risks and edge cases (+4 more)

### Community 110 - "editorCompletion.ts"
Cohesion: 0.15
Nodes (16): ArcCompletionItem, ArcCompletionKind, completionRange(), DocumentTemplate, documentTemplateFor(), htmlTagCompletionAllowed(), htmlTagCompletionItems(), htmlTags (+8 more)

### Community 111 - "web.rs"
Cohesion: 0.18
Nodes (8): Snapshot, WebSubscription, Delivery, Failed, Gone, Sent, payload(), send()

### Community 112 - "components/agents/AgentTranscript.tsx"
Cohesion: 0.22
Nodes (15): AgentMarkdown(), AgentStatus, AgentStatusDot(), LABELS, AgentTranscript(), CopyButton(), formatValue(), ItemView() (+7 more)

### Community 113 - "push/mod.rs"
Cohesion: 0.29
Nodes (8): body_for(), body_never_includes_prompt_or_error_text(), deliver(), notify_finished(), push_status(), push_test(), Report, test()

### Community 114 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 115 - "terminal.rs"
Cohesion: 0.16
Nodes (14): decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), read_terminal_output(), terminal_close(), terminal_resize(), terminal_spawn(), terminal_write() (+6 more)

### Community 116 - "2. Existing Arc Editor architecture"
Cohesion: 0.25
Nodes (8): Search index, 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 117 - "9. Data models and state management"
Cohesion: 0.33
Nodes (6): 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.4 Settings additions, 9.5 Data ownership, 9. Data models and state management

### Community 118 - "ws.rs"
Cohesion: 0.15
Nodes (6): generation_change_wakes_waiters(), generation_changed(), handle_text(), MAX_CONCURRENT_REQUESTS, request_id(), run()

### Community 119 - "agent/store.rs"
Cohesion: 0.07
Nodes (42): now_millis(), ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread(), AgentRecord, Approval (+34 more)

### Community 120 - "4. Milestone 1C — Safety and reliability"
Cohesion: 0.22
Nodes (9): 4.1 Files, 4.2 Backend changes, 4.3 Data structures, 4.4 Reused Arc functionality, 4.5 Dependencies, 4.6 Tests, 4.7 Acceptance criteria, 4.8 Regressions and risks (+1 more)

### Community 121 - "TerminalBuffer"
Cohesion: 0.15
Nodes (5): vitest@^5.1.2, vitest, BufferedChunk, BufferedOutput, TerminalBuffer

### Community 122 - "tray.rs"
Cohesion: 0.19
Nodes (5): request_permission(), run(), setup(), show_main_window(), TRAY_ID

### Community 123 - "Agents question prompt and subagent tree"
Cohesion: 0.20
Nodes (9): Acceptance criteria, Agents question prompt and subagent tree, Assumptions and unresolved decisions, Goal, Interfaces and commands, Pending question prompt, Sources, Subagent tree (+1 more)

### Community 124 - "Backend architecture"
Cohesion: 0.17
Nodes (12): ACP, Backend architecture, Codex, Disconnect behavior, Initialization, OpenCode, Questions, Questions (+4 more)

### Community 125 - "Arc: Allo type upgrade and unslop cleanup"
Cohesion: 0.11
Nodes (18): Acceptance criteria, Arc: Allo type upgrade and unslop cleanup, Assumptions, Audit, Confirmed decisions, Credits, Current findings, Direction (+10 more)

### Community 126 - "AI Workspace Implementation Plan — Phase 1"
Cohesion: 0.25
Nodes (7): 0. Verification performed before planning, 1. Locked architecture, 5.1 Decisions fixed by this plan, 5.2 Explicit non-goals for Phase 1, 5. Cross-cutting decisions and non-goals, 6. Approval required before implementation, AI Workspace Implementation Plan — Phase 1

### Community 127 - "components/agents/AgentQuestionCard.tsx"
Cohesion: 0.23
Nodes (13): Current findings, Existing UI conventions, Question support exists but is incomplete, Questions, AgentQuestionCard(), AnswerValue, displayAnswer(), empty() (+5 more)

### Community 129 - "12. Implementation roadmap"
Cohesion: 0.33
Nodes (6): 12. Implementation roadmap, Do not build in v1, Phase 0 — optional spike (1–3 days), Phase 1 — OpenCode MVP (2–3 weeks), Phase 2 — Codex + review workflow (2–3 weeks), Phase 3 — Claude/ACP + isolation (3–4 weeks)

### Community 130 - "Risks and mitigations"
Cohesion: 0.25
Nodes (8): ACP child requests, Child events corrupt parent state, Duplicate or late child events, Large histories, Provider version drift, Risks and mitigations, Secret leakage, Sidebar density

### Community 131 - "Type system"
Cohesion: 0.40
Nodes (5): Family, Roles, Size tokens, Spacing and density tokens, Type system

### Community 132 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1: Shared types, persistence, and tests, Phase 2: Unified question handling, Phase 3: Sticky question dock UI, Phase 4: OpenCode subagent tracking, Phase 5: Codex and ACP subagent tracking, Phase 6: Subagent tree and transcript UI, Phase 7: Documentation and final verification

### Community 133 - "GithubPanel.tsx"
Cohesion: 0.12
Nodes (23): GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel(), githubPendingLoads, GithubStatus, githubStatusCache, githubWorkspaceOrder (+15 more)

### Community 134 - "net.rs"
Cohesion: 0.06
Nodes (45): acquire_connection_slot(), allowed_local_host(), bounds_concurrent_server_connections(), ConnectionSlot, http_reason(), HttpReply, HttpRequestParts, maps_http_reason_phrases() (+37 more)

### Community 135 - "Arc Plugin Marketplace Plan"
Cohesion: 0.14
Nodes (13): Arc Plugin Marketplace Plan, Chosen design (v1), Client flow, Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases (+5 more)

### Community 136 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 138 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1 - Desktop data plumbing, Phase 2 - Desktop sidebar and conversation top bar, Phase 3 - Desktop backend commands, Phase 4 - Dialog theme + title bar fullscreen, Phase 5 - Remote SPA, Phase 6 - `arc-mobile` app, Phase 7 - Documentation and graph

### Community 139 - "Frontend architecture"
Cohesion: 0.33
Nodes (6): Conversation subview in `src/components/agents/AgentConversation.tsx`, CSS in `src/components/agents/AgentsWorkspace.css`, Frontend architecture, Question dock in `src/components/agents`, Remote parity, Sidebar tree in `src/components/agents/AgentSidebar.tsx`

### Community 140 - "1. Current Architecture"
Cohesion: 0.29
Nodes (8): 1.1 Process and state ownership, 1.2 How the current editor project works, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, subscribeAgents()

### Community 141 - "Target behaviour"
Cohesion: 0.29
Nodes (7): Add project menu and GitHub clone, New chat per project, Project click and chevron, Sidebar layout, Target behaviour, Title bar fullscreen, Trust dialog

### Community 142 - "Design"
Cohesion: 0.29
Nodes (7): Design, Frontend (desktop), New command: `agent_terminal_launch`, Notifications, Provider kind (Rust owns it), Remote and mobile, Rust guards

### Community 143 - "spawnPluginProcess"
Cohesion: 0.33
Nodes (7): ensurePluginProcessBus(), pathToUri(), pluginProcessSink(), pushPendingChunk(), schedulePluginProcessSinkCleanup(), spawnPluginProcess(), startPluginLanguageServer()

### Community 144 - "ThemeDefinition"
Cohesion: 0.08
Nodes (25): Acceptance criteria, App state and live preview, Architecture, Assumptions and open decisions, Build-tab handoff, Color helpers, Decisions already made with the user, Floating panel placement (+17 more)

### Community 145 - "4. Architecture"
Cohesion: 0.33
Nodes (6): 4.1 Tray module, 4.2 Single instance is required, 4.4 Resync after spending time hidden, 4.5 Remote server, 4.6 Settings UI, 4. Architecture

### Community 146 - "Implementation phases"
Cohesion: 0.33
Nodes (6): Implementation phases, Out of scope (do not build now), Phase 1 — Structure (highest impact, smallest diff), Phase 2 — Row and spacing system, Phase 3 — Search, Phase 4 — Cleanup and verification

### Community 147 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 148 - "rpc.rs"
Cohesion: 0.20
Nodes (13): add_project(), allowed_project_path(), arg_bool(), arg_str(), blocking(), canonicalize(), model_arg(), opt_str() (+5 more)

### Community 149 - "pluginInvoke.ts"
Cohesion: 0.53
Nodes (4): assertPluginCommandAllowed(), BLOCKED_COMMANDS, BLOCKED_PREFIXES, isPluginCommandBlocked()

### Community 150 - "Test plan"
Cohesion: 0.50
Nodes (4): Frontend checks, Manual provider matrix, Rust unit tests, Test plan

### Community 151 - "Scope"
Cohesion: 0.67
Nodes (3): In scope, Out of scope, Scope

### Community 173 - "vitest"
Cohesion: 0.14
Nodes (13): devDependencies, @tauri-apps/cli@~2.12.4, @types/react@^19.3.3, @types/react-dom@^19.0.4, typescript@~5.7.2, vite@^6.4.6, @vitejs/plugin-react@^4.7.0, @tauri-apps/cli (+5 more)

### Community 192 - "PushState"
Cohesion: 0.25
Nodes (3): PushState, PushStore, revoked_sessions_lose_their_subscriptions()

## Knowledge Gaps
- **33 isolated node(s):** `arc`, `Disconnected`, `Run`, `ItemPatch`, `Approval` (+28 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1317 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `scripts` connect `NPM Scripts` to `package.json`?**
  _High betweenness centrality (0.431) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `arc`, `Disconnected`, `Run` to the rest of the system?**
  _33 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.023636363636363636 - nodes in this community are weakly interconnected._
- **Why does `preview` connect `NPM Scripts` to `lib.rs`?**
  _High betweenness centrality (0.430) - this node is a cross-community bridge._
- **Are the 47 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 47 INFERRED edges - model-reasoned connections that need verification._
- **Should `lib.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.036210317460317464 - nodes in this community are weakly interconnected._