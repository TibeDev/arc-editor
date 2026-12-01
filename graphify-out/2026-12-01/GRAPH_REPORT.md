# Graph Report - vdb-ide  (2026-12-01)

## Corpus Check
- 173 files · ~253,724 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 36 file(s) not represented in the graph (top: .css 31, (none) 2, .icns 1)

## Summary
- 3204 nodes · 6962 edges · 195 communities (147 shown, 48 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 416 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e236eb0a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Plugin Runtime Core
- Rust Backend Commands
- App Shell and Editor
- Managed Process Registry
- steps
- Plugin Hook Surface
- Agent Kit Build Wizard
- Agent context usage
- remote/agents/AgentComposer.tsx
- AppHandle
- Git and GitHub Commands
- settings.ts
- manager.rs
- Tauri App Configuration
- Component catalog
- monacoPlugins.ts
- Plugin Editor Providers
- PluginPanel.tsx
- File Watcher Runtime
- remote/mod.rs
- App TS Config
- Arc Plugin API Reference
- themeGenerator.ts
- types.rs
- Node TS Config
- .lock
- handle_local_request
- opencode.rs
- Audit fix plan
- Mobile Agent Notifications via Direct Connection
- Target plugin API
- push/store.rs
- handoff.rs
- Agents Parity: Remote Website and Mobile App
- push/store.rs
- Arc Remote Development Plan
- 3. Milestone 1B — OpenCode integration
- check-ui.mjs
- AppHandle
- types.ts
- iso_now
- Tauri Capability Scope
- NPM Scripts
- Theme Maker: Floating Panel and Generated Themes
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
- gh_command
- Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen
- Agent Completion Notifications
- ProcessManager
- package.json
- index.ts
- tailscale.rs
- provider_process.rs
- lucide-react
- AgentStore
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
- 8. Recommended technical architecture
- remote/agents/AgentQuestionCard.tsx
- 13. Testing strategy
- themeGenerator.test.ts
- 5. Skills and MCP compatibility
- agent/events.rs
- Architecture
- Implementation phases
- emitMcpEvent
- updater_check
- Settings UX redesign
- channel-pointer
- Settings UX research and redesign
- build_routes
- arc-modern-theme-port.md
- Background Agents and Tray
- components/agents/AgentMarkdown.tsx
- plugin_socket_connect
- 14. Sources and references
- Unified UI and design system plan
- lib/transport.ts
- 3. Drop files and folders from the OS into the file explorer
- RemotePanel.tsx
- src/main.tsx
- editorCompletion.ts
- Agents question prompt and subagent tree
- store.ts
- react
- 3. Proposed Architecture
- State
- 2. Existing Arc Editor architecture
- 9. Data models and state management
- super
- agent/store.rs
- 4. Milestone 1C — Safety and reliability
- TerminalBuffer
- Risks and mitigations
- Implementation phases
- Backend architecture
- Arc: Allo type upgrade and unslop cleanup
- AI Workspace Implementation Plan — Phase 1
- components/agents/AgentQuestionCard.tsx
- components/agents/OpenInEditorButton.tsx
- 12. Implementation roadmap
- Implementation phases
- Type system
- vite
- GithubPanel.tsx
- AppSettings
- themeCss
- 10. Security and performance considerations
- web.rs
- Frontend architecture
- Test plan
- 1. Current Architecture
- rpc.rs
- Scope
- vitest
- RemoteApp
- recovery.rs
- Implementation phases
- Arc design system
- Patterns
- Target behaviour
- session.ts
- Token contract
- Implementation phases
- WebPreview.tsx
- 5. Remote Interface Structure
- Test and verification plan
- remote/agents/EditorIcon.tsx

## God Nodes (most connected - your core abstractions)
1. `AgentState` - 87 edges
2. `usePluginRuntime()` - 79 edges
3. `react` - 54 edges
4. `iso_now()` - 54 edges
5. `AgentManager` - 50 edges
6. `lucide-react` - 44 edges
7. `App()` - 41 edges
8. `showArcDialog()` - 33 edges
9. `ProcessManager` - 32 edges
10. `save_threads()` - 30 edges

## Surprising Connections (you probably didn't know these)
- `Phase 2 — Row and spacing system` --references--> `SettingRow()`  [INFERRED]
  research/settings-ux-redesign.md → src/components/SettingsPanel.tsx
- `Agent runs` --references--> `AgentThread`  [INFERRED]
  plans/agent-completion-notifications.md → src/lib/agents/types.ts
- `Subagents` --references--> `AgentSubagent`  [INFERRED]
  plans/agents-question-prompt-and-subagent-tree.md → src/lib/agents/types.ts
- `Rust unit tests` --references--> `AgentItem`  [INFERRED]
  plans/agents-question-prompt-and-subagent-tree.md → src/lib/agents/types.ts
- `6.1 Remove FCM only` --references--> `PushStatus`  [INFERRED]
  plans/mobile-agent-notifications-direct.md → src/lib/agents/types.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (195 total, 48 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (96): Phase 1: Types and language registration, ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders, configurationStore (+88 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (61): AllFeatures, APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), copy_import_directory(), decode_url_path(), destination_within_workspace(), FeatureIdentifier (+53 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (50): 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), BuildWizard, collectGroupIds(), confirmDialog(), contentFingerprint() (+42 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.09
Nodes (10): create(), JobHandle, log(), ManagedProcess, prepare_command(), Registry, STOP_GRACE, stops_the_whole_process_group() (+2 more)

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.05
Nodes (48): Architecture, Install and update flow, addPluginLanguageProvider(), assertSafePluginFile(), builtinPackages, configurationEntries(), configurationStorageKey(), connectPluginSocket() (+40 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.12
Nodes (31): BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, hexWithRgb(), hsvFromRgb(), rgbFromHex() (+23 more)

### Community 7 - "Agent context usage"
Cohesion: 0.11
Nodes (17): Acceptance criteria, ACP, Agent context usage, Assumptions and unresolved decisions, Backend flow, Codex, Composer rendering, Frontend (+9 more)

### Community 8 - "remote/agents/AgentComposer.tsx"
Cohesion: 0.11
Nodes (22): Implementation phases, 2.4 `AgentComposer`, AgentContextUsage, AgentPermissionMode, AgentProviderInstance, AgentBranchPicker(), BranchStatus, AgentComposer() (+14 more)

### Community 9 - "AppHandle"
Cohesion: 0.11
Nodes (17): emit(), app_hide_to_tray(), app_quit(), decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, open_external_url() (+9 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.17
Nodes (28): describe_change(), git_command(), git_config_value(), git_output(), github_commit(), github_configure_identity(), github_create_branch(), github_create_repo() (+20 more)

### Community 11 - "settings.ts"
Cohesion: 0.09
Nodes (27): TerminalView, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings, terminalTheme(), withCellAlpha() (+19 more)

### Community 12 - "manager.rs"
Cohesion: 0.06
Nodes (58): random_hex(), acp_content_text(), acp_context_usage(), acp_launch(), acp_models(), acp_models_for_provider(), acp_options(), acp_session_thread() (+50 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "Component catalog"
Cohesion: 0.18
Nodes (11): Badge, Button, Card, Component catalog, Dialog, EmptyState, Field, IconButton (+3 more)

### Community 15 - "monacoPlugins.ts"
Cohesion: 0.06
Nodes (53): Risks and mitigations, getModel(), joinWorkspacePath(), modelUri(), pathForModel(), allLanguageIds(), BridgeOptions, commandBridgeIds (+45 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.17
Nodes (28): Plugin API (v2), activeLanguageContext(), applyMonacoEdits(), applyPluginWorkspaceEdit(), languageProvidersForKind(), locationLabel(), normalizeLocation(), normalizeLocationList() (+20 more)

### Community 17 - "PluginPanel.tsx"
Cohesion: 0.06
Nodes (43): Arc Plugin Marketplace Plan, Chosen design (v1), Client flow, Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases (+35 more)

### Community 18 - "File Watcher Runtime"
Cohesion: 0.13
Nodes (20): build_local_server_filter(), build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), local_file_signature(), map_fs_event(), PLUGIN_HTTP_COUNTER (+12 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.21
Nodes (28): SessionInfo, active_firewall(), allow_firewall(), command_succeeds(), lock(), remote_auto_start_set(), remote_config_get(), remote_config_set() (+20 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Plugin API Reference"
Cohesion: 0.08
Nodes (32): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+24 more)

### Community 22 - "themeGenerator.ts"
Cohesion: 0.10
Nodes (35): Palette rules, ThemeMaker, cloneTheme(), COLOR_LABELS(), optionsForTheme(), Segmented(), ThemeMaker(), channelHex() (+27 more)

### Community 23 - "types.rs"
Cohesion: 0.14
Nodes (21): AgentApproval, AgentContextUsage, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance (+13 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - ".lock"
Cohesion: 0.13
Nodes (29): acp_custom_question(), acp_interrupt(), agent_active_thread_set(), agent_agent_list(), agent_approval_respond(), agent_command_list(), agent_notification_prefs_set(), agent_project_add() (+21 more)

### Community 26 - "handle_local_request"
Cohesion: 0.12
Nodes (21): acquire_connection_slot(), allowed_local_host(), bounds_concurrent_server_connections(), ConnectionSlot, create_local_http_server(), directory_listing(), handle_local_request(), handle_plugin_http_connection() (+13 more)

### Community 27 - "opencode.rs"
Cohesion: 0.08
Nodes (49): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+41 more)

### Community 28 - "Audit fix plan"
Cohesion: 0.06
Nodes (30): 1.1 Confine remote static assets, 1.2 Add session expiry, 1.3 Write private files atomically, 1.4 Limit pairing per client, 1.5 Restrict remote project paths, 1.6 Warn about plain HTTP on LAN, 2.1 Use semantic version comparison in the updater, 2.2 Sync transcript appends (+22 more)

### Community 29 - "Mobile Agent Notifications via Direct Connection"
Cohesion: 0.07
Nodes (28): 10. Risks and edge cases, 11. Acceptance criteria, 12. Assumptions and open decisions, 1. Goal, 2. Non-goals, 3. Why not a relay, 4. Current project findings, 5.1 Data flow (+20 more)

### Community 30 - "Target plugin API"
Cohesion: 0.18
Nodes (11): Completion items, Decorations, Diagnostics, Folding providers, Language registration, Location and edit results, Monaco access, Semantic tokens (+3 more)

### Community 31 - "push/store.rs"
Cohesion: 0.18
Nodes (5): environment_id_survives_reload(), PRIVATE_FILE_COUNTER, temp_path(), write_private_file(), writes_config_with_private_permissions()

### Community 32 - "handoff.rs"
Cohesion: 0.18
Nodes (23): build(), build_with(), compact(), compacts_tool_output_to_preview(), compose(), compose_keeps_new_text_last_and_unchanged(), excludes_reasoning(), FIRST_MESSAGE_MAX_CHARS (+15 more)

### Community 33 - "Agents Parity: Remote Website and Mobile App"
Cohesion: 0.06
Nodes (33): 2.1 `AgentsWorkspace`, 2.2 `AgentSidebar`, 2.3 `AgentConversation`, 2.5 Remaining component ports, 2.6 Agents CSS, 2.7 Remote integration, 2.8 Remote Tauri-import audit, 4.1 Shared UI primitives (+25 more)

### Community 34 - "push/store.rs"
Cohesion: 0.12
Nodes (14): caps_web_subscriptions(), is_allowed_push_endpoint(), LEGACY_FCM_FILE_NAME, loads_v1_store_and_removes_legacy_secret(), MAX_ENDPOINT_BYTES, MAX_WEB_SUBSCRIPTIONS, pruning_removes_endpoint(), PushState (+6 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.14
Nodes (13): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+5 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.22
Nodes (9): 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests, 3.8 Acceptance criteria, 3.9 Regressions and risks (+1 more)

### Community 38 - "check-ui.mjs"
Cohesion: 0.11
Nodes (14): actual, baselinePath, componentsHex, counts, failures, files, hexScopeAllowlist, root (+6 more)

### Community 39 - "AppHandle"
Cohesion: 0.17
Nodes (30): acp_tool_item(), acp_tool_status(), AgentState, append_codex_output(), append_codex_text(), append_subagent_item(), append_subagent_output(), append_subagent_text() (+22 more)

### Community 40 - "types.ts"
Cohesion: 0.13
Nodes (29): Dialog, Acceptance Criteria, Reference Sources, Current state (verified), Dialog theming fix, Goal, lucide-react, react (+21 more)

### Community 41 - "iso_now"
Cohesion: 0.22
Nodes (29): iso_now(), new_id(), acp_send(), active_run_id(), agent_thread_create(), agent_thread_interrupt(), agent_thread_open(), agent_thread_send() (+21 more)

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.25
Nodes (8): scripts, build, build:remote, check:ui, dev, preview, tauri, test

### Community 44 - "Theme Maker: Floating Panel and Generated Themes"
Cohesion: 0.05
Nodes (45): Architecture, Assumptions and open decisions, Current state, Editor instance and models, Editor options from settings, Feature parity matrix, Goal, Language setup (+37 more)

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "auth.rs"
Cohesion: 0.13
Nodes (22): ALL_SCOPES, AuthStore, constant_time_eq(), csrf_for(), distinguishes_expired_and_live_sessions(), hash_token(), hashes_tokens_and_derives_csrf(), is_expired() (+14 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "monaco.ts"
Cohesion: 0.06
Nodes (39): monaco-editor@^0.58.0, Implementation phases, Initialization and workers, Phase 0: Compatibility spike (0.5-1 day), Phase 1: Foundation modules, Phase 2: Editor pane swap, Phase 3: Parity features, Phase 4: Themes and CSS (+31 more)

### Community 53 - "showArcDialog"
Cohesion: 0.08
Nodes (25): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Accessibility, Add project, Agents Chats and Projects Redesign, Archived section (+17 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.14
Nodes (21): ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf(), fetchFile(), FileBrowser() (+13 more)

### Community 58 - "server.rs"
Cohesion: 0.09
Nodes (40): access(), allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, AppState, authorize(), bad_request(), bearer_token() (+32 more)

### Community 59 - "fs.rs"
Cohesion: 0.18
Nodes (16): Entry, FileMeta, IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES, MAX_TEXT_BYTES (+8 more)

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "gh_command"
Cohesion: 0.15
Nodes (15): Item, appimage_env(), appimage_env_edits(), clone_target(), editor_program(), external_command(), gh_command(), github_auth_status() (+7 more)

### Community 63 - "Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen"
Cohesion: 0.14
Nodes (13): Acceptance criteria, Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen, Assumptions, Confirmed decisions, Data and API changes, Non-goals, Remote RPC, Risks and mitigations (+5 more)

### Community 64 - "Agent Completion Notifications"
Cohesion: 0.08
Nodes (24): 10. Firebase setup (manual, Phase 3), 1. Goal, 2. Non-goals, 3. Current project findings, 4.1 One completion gate, three transports, 4.2 Desktop notification library, 4.3 Active-thread and preference state, 4.4 Remote browser push (+16 more)

### Community 65 - "ProcessManager"
Cohesion: 0.14
Nodes (26): spawn(), acp_reader(), active_run(), agent_provider_restart(), agent_provider_stop(), codex_reader(), consume_events(), expire_question() (+18 more)

### Community 66 - "package.json"
Cohesion: 0.09
Nodes (28): dependencies, jszip@^3.10.2, lucide-react@^0.468.0, prettier@^3.9.10, qrcode.react@^4.2.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0 (+20 more)

### Community 67 - "index.ts"
Cohesion: 0.16
Nodes (9): BadgeProps, ButtonProps, CardProps, DialogProps, firstFocusable(), EmptyStateProps, FieldProps, IconButtonProps (+1 more)

### Community 68 - "tailscale.rs"
Cohesion: 0.18
Nodes (20): cache(), CACHE, CACHE_TTL, cli_error(), detect(), disable_serve(), enable_serve(), fallback() (+12 more)

### Community 69 - "provider_process.rs"
Cohesion: 0.06
Nodes (29): AcpClient, advertises_form_elicitation_and_subagents(), client_capabilities(), INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), SpawnedAcp, CodexClient (+21 more)

### Community 70 - "lucide-react"
Cohesion: 0.14
Nodes (15): AgentStatus, LABELS, AgentTranscript(), CopyButton(), formatValue(), ItemView(), ToolItem(), AgentUiStatus (+7 more)

### Community 71 - "AgentStore"
Cohesion: 0.20
Nodes (13): now_millis(), AgentStore, appends_and_reads_subagent_records(), appends_and_reads_transcript_records(), detects_user_items_in_transcripts(), keeps_store_under_its_root(), loads_old_items_without_subagent_id(), overwrites_an_index_without_predelete() (+5 more)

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
Cohesion: 0.18
Nodes (11): with, args, cache, fetch-depth, generateReleaseNotes, node-version, prerelease, releaseName (+3 more)

### Community 76 - "AI Workspace Research: Multi-Agent Project Management for Arc Editor"
Cohesion: 0.12
Nodes (15): 11.1 Risk register, 11.2 Claim corrections from earlier research, 11.3 Limitations accepted for v1, 11. Technical limitations and risks, 15. Final recommendation, 1. Executive summary, 4.1 Integration shapes, 4.2 Comparison (+7 more)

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
Cohesion: 0.08
Nodes (28): body_for(), CompletionNotification, disabled_never_notifies(), finished_main_run_notifies(), focused_active_thread_is_silent(), focused_agents_tab_hidden_notifies(), focused_other_thread_notifies(), hidden_notifies() (+20 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "Ctx"
Cohesion: 0.12
Nodes (7): FORWARDED_EVENTS, start(), bootstrap(), Ctx, ServerHandle, handle_text(), run()

### Community 83 - "6. Agent Integration Details"
Cohesion: 0.25
Nodes (8): 6.1 RPC contract, 6.2 Dispatcher implementation, 6.3 Provider lifecycle, 6.4 Approvals and questions, 6.5 Messages and runs, 6.6 Agent project creation, 6.7 Worktrees, 6. Agent Integration Details

### Community 84 - "8. Implementation Roadmap"
Cohesion: 0.25
Nodes (8): 8. Implementation Roadmap, Phase 0 — Foundations, Phase 1 — Remote server skeleton and pairing, Phase 2 — Files area, Phase 3 — Agents area, Phase 4 — Hardening and multi-device, Phase 5 — Internet access, Phase 6 — Future work

### Community 85 - "6. Project and conversation management"
Cohesion: 0.25
Nodes (8): 6.1 Concepts, 6.2 T3 project and conversation management, 6.3 Arc current state, 6.4 Recommended model, 6.5 Thread lifecycle, 6.6 Editor coordination, 6.7 Comparison, 6. Project and conversation management

### Community 86 - "8. Recommended technical architecture"
Cohesion: 0.25
Nodes (8): 8.1 Layers, 8.2 Responsibilities, 8.3 Command and event contract, 8.4 Sequence: send and approve, 8.5 Provider adapter boundary, 8.6 Reuse of Arc primitives, 8.7 Explicit non-goals for v1, 8. Recommended technical architecture

### Community 87 - "remote/agents/AgentQuestionCard.tsx"
Cohesion: 0.54
Nodes (7): AgentQuestionCard(), AnswerValue, displayAnswer(), empty(), initialAnswers(), promptError(), promptKind()

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "themeGenerator.test.ts"
Cohesion: 0.16
Nodes (17): Current project findings, applyMonacoTheme(), buildMonacoTheme(), colorHash(), monacoThemeBase(), monacoThemeId(), darkTheme, lightTheme (+9 more)

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "agent/events.rs"
Cohesion: 0.15
Nodes (10): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+2 more)

### Community 92 - "Architecture"
Cohesion: 0.24
Nodes (19): Architecture, Category model, Files and exact touch points, Navigation behavior, Page rendering, Phase 2: Row and spacing system, Search behavior, Storage migration (+11 more)

### Community 93 - "Implementation phases"
Cohesion: 0.15
Nodes (13): Implementation phases, Phase 0: Baseline, Phase 10: Motion, Phase 11: Verification and docs, Phase 1: Font foundation, Phase 2: Spacing, Phase 3: Color, Phase 4: Icons (+5 more)

### Community 94 - "emitMcpEvent"
Cohesion: 0.17
Nodes (16): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), ensurePluginProcessBus(), exposeMcp() (+8 more)

### Community 95 - "updater_check"
Cohesion: 0.11
Nodes (15): compares_update_versions_semantically(), disable_damage_compositing(), PendingUpdate, run(), symbol(), update_endpoint(), update_is_newer(), UpdateDownloadEvent (+7 more)

### Community 96 - "Settings UX redesign"
Cohesion: 0.13
Nodes (14): Acceptance summary, Assumptions and open decisions, Confirmed requirements, Current findings, Goal, Implementation phases, Layout specification, Non-goals (+6 more)

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "Settings UX research and redesign"
Cohesion: 0.11
Nodes (18): 1. Information architecture, 2. Navigation behavior, 3. Layout and spacing, 4. State and correctness, Acceptance checklist, Category order, Direction, Findings (+10 more)

### Community 99 - "build_routes"
Cohesion: 0.18
Nodes (16): RemoteConfig, address_rank(), base_url(), build_routes(), hides_tailscale_when_disabled(), host_of(), info(), is_private_lan_address() (+8 more)

### Community 101 - "Background Agents and Tray"
Cohesion: 0.15
Nodes (12): 10. Assumptions and open decisions, 1. Goal, 2. Non-goals, 5. Implementation phases, 6. Test and verification plan, 7. Risks and edge cases, 8. Optional polish (only if requested), 9. Acceptance criteria (+4 more)

### Community 102 - "components/agents/AgentMarkdown.tsx"
Cohesion: 0.31
Nodes (12): react-markdown@^10.1.0, remark-gfm@^4.0.1, react-markdown, remark-gfm, AgentMarkdown(), PluginDocs, ALLOWED_HOSTS, copyText() (+4 more)

### Community 103 - "plugin_socket_connect"
Cohesion: 0.14
Nodes (16): copy_directory(), import_skips_symlinks_and_special_files(), now_millis(), plugin_socket_close(), plugin_socket_connect(), plugin_socket_write(), plugin_trash_path(), plugin_trash_prunes_entries_older_than_seven_days() (+8 more)

### Community 104 - "14. Sources and references"
Cohesion: 0.40
Nodes (5): 14. Sources and references, Arc source, Evidence quality note, Official documentation, T3 Code source and docs

### Community 105 - "Unified UI and design system plan"
Cohesion: 0.20
Nodes (9): Assumptions, Explicitly out of scope, Goal, In scope, Requirements and acceptance criteria, Scope, Suggested order of work, Unified UI and design system plan (+1 more)

### Community 106 - "lib/transport.ts"
Cohesion: 0.17
Nodes (14): Frontend API additions, 3.5 Shared frontend transport abstraction, 9. File-Level Change Map, Backend, Docs, Frontend, invoke(), listen() (+6 more)

### Community 107 - "3. Drop files and folders from the OS into the file explorer"
Cohesion: 0.07
Nodes (27): 1. Immediate autocomplete and Enter-to-accept in HTML, 2. Web preview white lines while scrolling, 3. Drop files and folders from the OS into the file explorer, 4. CSS color swatch and picker, Assumptions, Backend, Current state, Diagnosis before code (+19 more)

### Community 108 - "RemotePanel.tsx"
Cohesion: 0.29
Nodes (7): RemotePanel, REMOTE_CHANGED_EVENT, remoteApi, RemoteRoute, RemoteSession, RemoteStatus, TailscaleInfo

### Community 110 - "editorCompletion.ts"
Cohesion: 0.14
Nodes (17): ArcCompletionItem, ArcCompletionKind, completionRange(), DocumentTemplate, documentTemplateFor(), htmlTagCompletionAllowed(), htmlTagCompletionItems(), htmlTags (+9 more)

### Community 111 - "Agents question prompt and subagent tree"
Cohesion: 0.20
Nodes (9): Acceptance criteria, Agents question prompt and subagent tree, Assumptions and unresolved decisions, Goal, Interfaces and commands, Pending question prompt, Sources, Subagent tree (+1 more)

### Community 112 - "store.ts"
Cohesion: 0.09
Nodes (48): Current project findings, Data model, Types, Data model, Events, Persistence, Rust types in `src-tauri/src/agent/types.rs`, Store in `src/lib/agents/store.ts` (+40 more)

### Community 113 - "react"
Cohesion: 0.12
Nodes (24): @tauri-apps/api, AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), formatCompactTokens(), imageKey() (+16 more)

### Community 114 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 115 - "State"
Cohesion: 0.09
Nodes (29): local_server_info(), LocalHttpServerState, LocalServerInfo, plugin_http_respond(), plugin_http_server_stop(), plugin_local_server_start(), plugin_local_server_stop(), plugin_process_close_stdin() (+21 more)

### Community 116 - "2. Existing Arc Editor architecture"
Cohesion: 0.25
Nodes (8): Search index, 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 117 - "9. Data models and state management"
Cohesion: 0.40
Nodes (5): 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.5 Data ownership, 9. Data models and state management

### Community 118 - "super"
Cohesion: 0.18
Nodes (13): classifies_permission_modes(), has_token(), PERMISSION_MODE_SMART, PERMISSION_MODE_SUPERVISED, PERMISSION_MODE_YOLO, should_auto_approve(), SUPERVISED_ACTIONS, supervised_ruleset() (+5 more)

### Community 119 - "agent/store.rs"
Cohesion: 0.11
Nodes (12): AgentRecord, Approval, ApprovalResolved, ItemPatch, Question, QuestionResolved, Run, Subagent (+4 more)

### Community 120 - "4. Milestone 1C — Safety and reliability"
Cohesion: 0.22
Nodes (9): 4.1 Files, 4.2 Backend changes, 4.3 Data structures, 4.4 Reused Arc functionality, 4.5 Dependencies, 4.6 Tests, 4.7 Acceptance criteria, 4.8 Regressions and risks (+1 more)

### Community 121 - "TerminalBuffer"
Cohesion: 0.18
Nodes (3): BufferedChunk, BufferedOutput, TerminalBuffer

### Community 122 - "Risks and mitigations"
Cohesion: 0.25
Nodes (8): ACP child requests, Child events corrupt parent state, Duplicate or late child events, Large histories, Provider version drift, Risks and mitigations, Secret leakage, Sidebar density

### Community 123 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1: Shared types, persistence, and tests, Phase 2: Unified question handling, Phase 3: Sticky question dock UI, Phase 4: OpenCode subagent tracking, Phase 5: Codex and ACP subagent tracking, Phase 6: Subagent tree and transcript UI, Phase 7: Documentation and final verification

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

### Community 128 - "components/agents/OpenInEditorButton.tsx"
Cohesion: 0.38
Nodes (5): COLORS, EditorIcon(), PATHS, LABELS, OpenInEditorButton()

### Community 129 - "12. Implementation roadmap"
Cohesion: 0.33
Nodes (6): 12. Implementation roadmap, Do not build in v1, Phase 0 — optional spike (1–3 days), Phase 1 — OpenCode MVP (2–3 weeks), Phase 2 — Codex + review workflow (2–3 weeks), Phase 3 — Claude/ACP + isolation (3–4 weeks)

### Community 130 - "Implementation phases"
Cohesion: 0.33
Nodes (6): Implementation phases, Out of scope (do not build now), Phase 1 — Structure (highest impact, smallest diff), Phase 2 — Row and spacing system, Phase 3 — Search, Phase 4 — Cleanup and verification

### Community 131 - "Type system"
Cohesion: 0.40
Nodes (5): Family, Roles, Size tokens, Spacing and density tokens, Type system

### Community 132 - "vite"
Cohesion: 0.33
Nodes (4): @vitejs/plugin-react@^4.4.1, vite@^6.1.0, vite, @vitejs/plugin-react

### Community 133 - "GithubPanel.tsx"
Cohesion: 0.08
Nodes (45): Phase 2: Primitives (3–4 days), GithubPanel, AddProjectDialog(), GithubCloneDialog(), GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel() (+37 more)

### Community 134 - "AppSettings"
Cohesion: 0.14
Nodes (14): "Open in" split button, 3. Current project findings, 4.1 Tray module, 4.2 Single instance is required, 4.3 Close-to-tray, 4.4 Resync after spending time hidden, 4.5 Remote server, 4.6 Settings UI (+6 more)

### Community 135 - "themeCss"
Cohesion: 0.22
Nodes (10): Migration status, Current findings, Migration recipe per surface, Plugin compatibility, Primitive contract (v1), Proposed architecture, Risks and mitigations, Source of truth (+2 more)

### Community 136 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 138 - "web.rs"
Cohesion: 0.18
Nodes (7): Snapshot, WebSubscription, Delivery, Failed, Gone, Sent, send()

### Community 139 - "Frontend architecture"
Cohesion: 0.33
Nodes (6): Conversation subview in `src/components/agents/AgentConversation.tsx`, CSS in `src/components/agents/AgentsWorkspace.css`, Frontend architecture, Question dock in `src/components/agents`, Remote parity, Sidebar tree in `src/components/agents/AgentSidebar.tsx`

### Community 146 - "Test plan"
Cohesion: 0.50
Nodes (4): Frontend checks, Manual provider matrix, Rust unit tests, Test plan

### Community 147 - "1. Current Architecture"
Cohesion: 0.33
Nodes (7): 1.1 Process and state ownership, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, subscribeAgents()

### Community 148 - "rpc.rs"
Cohesion: 0.27
Nodes (12): add_project(), arg_bool(), arg_str(), csrf_ok(), dispatch(), model_arg(), opt_str(), path_allowed() (+4 more)

### Community 149 - "Scope"
Cohesion: 0.67
Nodes (3): In scope, Out of scope, Scope

### Community 173 - "vitest"
Cohesion: 0.18
Nodes (11): devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4, typescript@~5.7.2, vitest@^5.1.2, @tauri-apps/cli, @types/react (+3 more)

### Community 174 - "RemoteApp"
Cohesion: 0.31
Nodes (10): setTransport(), base64UrlToBytes(), bytesToBase64Url(), disablePush(), enablePush(), PushAvailability, pushAvailability(), pushSupported() (+2 more)

### Community 175 - "recovery.rs"
Cohesion: 0.38
Nodes (5): ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread()

### Community 176 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1 - Desktop data plumbing, Phase 2 - Desktop sidebar and conversation top bar, Phase 3 - Desktop backend commands, Phase 4 - Dialog theme + title bar fullscreen, Phase 5 - Remote SPA, Phase 6 - `arc-mobile` app, Phase 7 - Documentation and graph

### Community 177 - "Arc design system"
Cohesion: 0.29
Nodes (6): Arc design system, Checklist, Deferred items, Migration rules, Principles, Proof and verification

### Community 178 - "Patterns"
Cohesion: 0.29
Nodes (7): Context menu, Destructive confirmation, Form field, Page shell, Patterns, Status badge, Toolbar

### Community 179 - "Target behaviour"
Cohesion: 0.29
Nodes (7): Add project menu and GitHub clone, New chat per project, Project click and chevron, Sidebar layout, Target behaviour, Title bar fullscreen, Trust dialog

### Community 180 - "session.ts"
Cohesion: 0.43
Nodes (6): Bootstrap, claimAccess(), establishSession(), fetchBootstrap(), fragmentToken(), RemoteRoute

### Community 181 - "Token contract"
Cohesion: 0.33
Nodes (6): Color tokens, Radius, control, motion, z-index, Space tokens, Token contract, Type family, Type tokens

### Community 182 - "Implementation phases"
Cohesion: 0.33
Nodes (6): Implementation phases, Phase 0: Baseline and guardrails (0.5 day), Phase 1: Token consolidation (1–2 days), Phase 3: Surface migration (4–6 days), Phase 4: Reference and enforcement (1–2 days), Phase 5: Cleanup (0.5–1 day)

### Community 183 - "WebPreview.tsx"
Cohesion: 0.40
Nodes (5): WebPreview, normalizeUrl(), PreviewTab, Props, WebPreview()

### Community 184 - "5. Remote Interface Structure"
Cohesion: 0.40
Nodes (5): 5.1 Top-level navigation, 5.2 Files area, 5.3 Agents area, 5.4 Separation of project contexts, 5. Remote Interface Structure

### Community 185 - "Test and verification plan"
Cohesion: 0.50
Nodes (4): Automated, Manual matrix, Per-surface completion criteria, Test and verification plan

## Knowledge Gaps
- **30 isolated node(s):** `arc`, `Started`, `Progress`, `Finished`, `Approval` (+25 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1275 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **48 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `types.ts` to `components/agents/OpenInEditorButton.tsx`, `Plugin Runtime Core`, `App Shell and Editor`, `GithubPanel.tsx`, `Agent Kit Build Wizard`, `remote/agents/AgentComposer.tsx`, `settings.ts`, `PluginPanel.tsx`, `themeGenerator.ts`, `FileBrowser.tsx`, `WebPreview.tsx`, `package.json`, `index.ts`, `lucide-react`, `SettingsPanel.tsx`, `remote/agents/AgentQuestionCard.tsx`, `RemotePanel.tsx`, `src/main.tsx`, `react`, `components/agents/AgentQuestionCard.tsx`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `arc`, `Started`, `Progress` to the rest of the system?**
  _30 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.024269759450171822 - nodes in this community are weakly interconnected._
- **Why does `AppSettings` connect `AppSettings` to `Plugin Runtime Core`, `App Shell and Editor`, `Background Agents and Tray`, `Agent Kit Build Wizard`, `14. Sources and references`, `SettingsPanel.tsx`, `settings.ts`, `themeGenerator.ts`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Are the 46 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 46 INFERRED edges - model-reasoned connections that need verification._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.029463171036204744 - nodes in this community are weakly interconnected._