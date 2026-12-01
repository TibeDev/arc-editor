# Graph Report - vdb-ide  (2026-12-01)

## Corpus Check
- 162 files · ~238,308 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 36 file(s) not represented in the graph (top: .css 31, (none) 2, .icns 1)

## Summary
- 2950 nodes · 6759 edges · 142 communities (135 shown, 7 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 397 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9f8c79bf`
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
- SettingsPanel.tsx
- manager.rs
- Tauri App Configuration
- Component catalog
- monacoPlugins.ts
- Plugin Editor Providers
- marketplace.ts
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
- now_millis
- monaco.ts
- config.rs
- handoff.rs
- themeCss
- Arc: Allo type upgrade and unslop cleanup
- Arc Remote Development Plan
- AppHandle
- 3. Milestone 1B — OpenCode integration
- check-ui.mjs
- AgentState
- showArcDialog
- iso_now
- Tauri Capability Scope
- NPM Scripts
- provider_process.rs
- Arc App Icons
- Import Glob Types
- Rust Entry and Migration
- AppImage Installer Script
- AuthStore
- Root TS References
- Arc Tailscale Remote Access and Mobile Plan
- RemoteApp.tsx
- showArcDialog
- FileBrowser.tsx
- Arc Binary Target
- server.rs
- create_local_http_server
- Web View Panel Research
- Should fix
- PluginPanel.tsx
- Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen
- fs.rs
- auth.rs
- package.json
- lucide-react
- store.ts
- provider_process.rs
- lucide-react
- 3. Proposed Architecture
- Replace CodeMirror 6 with Monaco
- 7. Recommended UI/UX
- release.yml
- with
- AI Workspace Research: Multi-Agent Project Management for Arc Editor
- strategy
- 2. Milestone 1A — Foundation
- 3. T3 Code architecture analysis
- Target plugin API
- 7. Security
- SettingsPanel.tsx
- 6. Agent Integration Details
- 8. Implementation Roadmap
- 6. Project and conversation management
- 8. Recommended technical architecture
- remote/agents/AgentQuestionCard.tsx
- 13. Testing strategy
- ThemeColors
- 5. Skills and MCP compatibility
- agent/events.rs
- SettingsPanel
- 10. Security and performance considerations
- emitMcpEvent
- 4. Provider integration comparison
- Channel
- channel-pointer
- Settings UX research and redesign
- Arc Plugin Marketplace Plan
- arc-modern-theme-port.md
- Settings UX redesign
- Implementation phases
- plugin_socket_connect
- AppSettings
- Unified UI and design system plan
- remote/agents/OpenInEditorButton.tsx
- 3. Drop files and folders from the OS into the file explorer
- RemotePanel.tsx
- 1. Current Architecture
- editorCompletion.ts
- 4. Milestone 1C — Safety and reliability
- Implementation phases
- react
- AI Workspace Implementation Plan — Phase 1
- State
- 2. Existing Arc Editor architecture
- Arc design system
- spawnPluginProcess
- store.rs
- Backend architecture
- Target behaviour
- ThemeMaker.tsx
- Implementation phases
- Agents question prompt and subagent tree
- devDependencies
- Type system
- themeGenerator.test.ts
- Risks and mitigations
- Implementation phases
- components/agents/AgentQuestionCard.tsx
- Arc design system
- Proposed design
- TerminalView.tsx
- vite
- Frontend architecture
- Proposed architecture
- 5. Remote Interface Structure
- TitleBar.tsx
- Test plan
- Test and verification plan
- Scope

## God Nodes (most connected - your core abstractions)
1. `AgentState` - 86 edges
2. `usePluginRuntime()` - 79 edges
3. `react` - 54 edges
4. `iso_now()` - 52 edges
5. `AgentManager` - 48 edges
6. `emit()` - 48 edges
7. `lucide-react` - 44 edges
8. `App()` - 41 edges
9. `Button()` - 41 edges
10. `dispatch()` - 36 edges

## Surprising Connections (you probably didn't know these)
- `1.2 How the current editor project works` --references--> `requestWorkspaceAccess()`  [INFERRED]
  plans/remote-development-plan.md → src/App.tsx
- `Phase 5: Decorations, diagnostics, language, keys` --references--> `EditorPane()`  [INFERRED]
  plans/plugin-api-monaco.md → src/App.tsx
- `Requirements and acceptance criteria` --references--> `ThemeColors`  [INFERRED]
  plans/codemirror-to-monaco.md → src/lib/settings.ts
- `Automated` --references--> `themeCss()`  [INFERRED]
  plans/unified-ui-design-system.md → src/lib/settings.ts
- `Source of truth` --references--> `themeCss()`  [INFERRED]
  plans/unified-ui-design-system.md → src/lib/settings.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (142 total, 7 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (94): Phase 1: Types and language registration, ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders, configurationStore (+86 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (55): Item, AllFeatures, appimage_env(), appimage_env_edits(), APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), compares_update_versions_semantically() (+47 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (62): prettier@^3.9.10, prettier, 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), BuildWizard, collectGroupIds() (+54 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.08
Nodes (10): create(), JobHandle, log(), ManagedProcess, prepare_command(), Registry, STOP_GRACE, stops_the_whole_process_group() (+2 more)

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.06
Nodes (44): Install and update flow, addPluginLanguageProvider(), assertSafePluginFile(), builtinPackages, configurationEntries(), configurationStorageKey(), connectPluginSocket(), currentVisibility() (+36 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.14
Nodes (26): BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath(), BuilderTarget, emptyPluginAnswers() (+18 more)

### Community 7 - "Agent context usage"
Cohesion: 0.11
Nodes (17): Acceptance criteria, ACP, Agent context usage, Assumptions and unresolved decisions, Backend flow, Codex, Composer rendering, Frontend (+9 more)

### Community 8 - "remote/agents/AgentComposer.tsx"
Cohesion: 0.16
Nodes (20): 3.5 Shared frontend transport abstraction, invoke(), AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), imageKey() (+12 more)

### Community 9 - "AppHandle"
Cohesion: 0.18
Nodes (12): decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, open_external_url(), read_terminal_output(), save_builder_prompt(), stream_process_output() (+4 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.13
Nodes (33): describe_change(), external_command(), gh_command(), git_command(), git_config_value(), git_output(), github_auth_status(), github_commit() (+25 more)

### Community 11 - "SettingsPanel.tsx"
Cohesion: 0.14
Nodes (16): APP_SETTINGS_VERSION, APP_THEME_OPTIONS, APP_THEMES, AppTheme, AppThemeDefinition, appThemeDefinition(), BUILTIN_THEMES, CODE_FONT_STACK (+8 more)

### Community 12 - "manager.rs"
Cohesion: 0.07
Nodes (33): acp_content_text(), acp_context_usage(), acp_session_thread(), AcpRuntime, active_driver(), ACTIVE_RUN_STATES, agent_project_pick(), answer_label() (+25 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "Component catalog"
Cohesion: 0.18
Nodes (11): Badge, Button, Card, Component catalog, Dialog, EmptyState, Field, IconButton (+3 more)

### Community 15 - "monacoPlugins.ts"
Cohesion: 0.06
Nodes (52): monaco-editor@^0.58.0, Risks and mitigations, monaco-editor, pathForModel(), allLanguageIds(), BridgeOptions, commandBridgeIds, completionKinds (+44 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.17
Nodes (28): Plugin API (v2), activeLanguageContext(), applyMonacoEdits(), applyPluginWorkspaceEdit(), languageProvidersForKind(), locationLabel(), normalizeLocation(), normalizeLocationList() (+20 more)

### Community 17 - "marketplace.ts"
Cohesion: 0.17
Nodes (21): Client flow, asRecord(), assertSafePath(), comparePrerelease(), compareVersions(), fetchPluginFiles(), fetchRegistryIndex(), fetchVerifiedFile() (+13 more)

### Community 18 - "File Watcher Runtime"
Cohesion: 0.19
Nodes (13): build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), map_fs_event(), relative_watch_path(), run_local_server_watcher(), unwatch_project() (+5 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.06
Nodes (70): RemoteConfig, FORWARDED_EVENTS, start(), active_firewall(), address_rank(), allow_firewall(), base_url(), bootstrap() (+62 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Plugin API Reference"
Cohesion: 0.08
Nodes (32): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+24 more)

### Community 22 - "themeGenerator.ts"
Cohesion: 0.16
Nodes (25): Palette rules, channelHex(), clamp(), colorOr(), contrastRatio(), ensureContrast(), generateThemeColors(), Hsl (+17 more)

### Community 23 - "types.rs"
Cohesion: 0.14
Nodes (21): AgentApproval, AgentContextUsage, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance (+13 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - ".lock"
Cohesion: 0.11
Nodes (32): acp_custom_question(), acp_interrupt(), agent_agent_list(), agent_command_list(), agent_project_add(), agent_project_list(), agent_project_remove(), agent_project_set_trust() (+24 more)

### Community 26 - "handle_local_request"
Cohesion: 0.12
Nodes (22): encodes_directory_paths(), percent_encode_path(), allowed_local_host(), decode_url_path(), directory_listing(), handle_local_request(), handle_plugin_http_connection(), hex_value() (+14 more)

### Community 27 - "opencode.rs"
Cohesion: 0.06
Nodes (57): base64(), civil_from_days(), encode_hex(), encodes_base64(), formats_iso_timestamps(), iso_from_millis(), random_hex(), random_ids_are_unique() (+49 more)

### Community 28 - "Audit fix plan"
Cohesion: 0.07
Nodes (29): 1.1 Confine remote static assets, 1.2 Add session expiry, 1.3 Write private files atomically, 1.4 Limit pairing per client, 1.5 Restrict remote project paths, 1.6 Warn about plain HTTP on LAN, 2.1 Use semantic version comparison in the updater, 2.2 Sync transcript appends (+21 more)

### Community 29 - "now_millis"
Cohesion: 0.10
Nodes (26): clone_target(), copy_directory(), copy_import_directory(), destination_within_workspace(), editor_program(), github_clone_repo(), import_destinations_skip_existing_names(), import_destinations_stay_inside_the_workspace() (+18 more)

### Community 30 - "monaco.ts"
Cohesion: 0.07
Nodes (32): Initialization and workers, Phase 1: Foundation modules, Phase 2: Editor pane swap, Acceptance criteria, Architecture, Assumptions, Current findings, Decisions (+24 more)

### Community 31 - "config.rs"
Cohesion: 0.17
Nodes (5): environment_id_survives_reload(), PRIVATE_FILE_COUNTER, temp_path(), write_private_file(), writes_config_with_private_permissions()

### Community 32 - "handoff.rs"
Cohesion: 0.18
Nodes (23): build(), build_with(), compact(), compacts_tool_output_to_preview(), compose(), compose_keeps_new_text_last_and_unchanged(), excludes_reasoning(), FIRST_MESSAGE_MAX_CHARS (+15 more)

### Community 33 - "themeCss"
Cohesion: 0.22
Nodes (10): Color tokens, Migration status, Radius, control, motion, z-index, Space tokens, Token contract, Type family, Type tokens, Current findings (+2 more)

### Community 34 - "Arc: Allo type upgrade and unslop cleanup"
Cohesion: 0.11
Nodes (18): Acceptance criteria, Arc: Allo type upgrade and unslop cleanup, Assumptions, Audit, Confirmed decisions, Credits, Current findings, Direction (+10 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.14
Nodes (13): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+5 more)

### Community 36 - "AppHandle"
Cohesion: 0.17
Nodes (19): acp_options(), acp_reader(), acp_thread_for_session(), active_run(), backfill_opencode_subagents(), codex_reader(), expire_question(), handle_acp_custom_question() (+11 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.20
Nodes (10): 3.1 Files, 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests, 3.8 Acceptance criteria (+2 more)

### Community 38 - "check-ui.mjs"
Cohesion: 0.11
Nodes (14): actual, baselinePath, componentsHex, counts, failures, files, hexScopeAllowlist, root (+6 more)

### Community 39 - "AgentState"
Cohesion: 0.12
Nodes (43): acp_tool_item(), acp_tool_status(), AcpApprovalRequest, AgentState, append_codex_output(), append_codex_text(), append_subagent_item(), append_subagent_output() (+35 more)

### Community 40 - "showArcDialog"
Cohesion: 0.16
Nodes (20): Add project, Reference Sources, Goal, AgentConversation(), formatWorked(), AgentsWorkspace(), GithubCloneDialog(), ensureProjectTrusted() (+12 more)

### Community 41 - "iso_now"
Cohesion: 0.21
Nodes (32): emit(), iso_now(), new_id(), acp_send(), active_run_id(), agent_approval_respond(), agent_thread_archive(), agent_thread_create() (+24 more)

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.25
Nodes (8): scripts, build, build:remote, check:ui, dev, preview, tauri, test

### Community 44 - "provider_process.rs"
Cohesion: 0.09
Nodes (41): spawn(), spawn(), acp_launch(), acp_models(), acp_models_for_provider(), agent_model_list(), agent_provider_restart(), agent_provider_start() (+33 more)

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "AuthStore"
Cohesion: 0.21
Nodes (12): AuthStore, distinguishes_expired_and_live_sessions(), is_expired(), limits_pairing_per_client_and_globally(), now_ms(), pairing_window_drops_old_attempts(), pruning_expired_sessions_persists_across_reload(), random_token() (+4 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "RemoteApp.tsx"
Cohesion: 0.10
Nodes (22): 9. File-Level Change Map, Backend, Docs, Frontend, react-dom, migrateStorageNamespace(), listen(), setTransport() (+14 more)

### Community 53 - "showArcDialog"
Cohesion: 0.08
Nodes (25): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Acceptance Criteria, Accessibility, Agents Chats and Projects Redesign, Archived section (+17 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.14
Nodes (21): ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf(), fetchFile(), FileBrowser() (+13 more)

### Community 58 - "server.rs"
Cohesion: 0.09
Nodes (39): access(), allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, AppState, authorize(), bad_request(), bearer_token() (+31 more)

### Community 59 - "create_local_http_server"
Cohesion: 0.13
Nodes (15): acquire_connection_slot(), bounds_concurrent_server_connections(), build_local_server_filter(), ConnectionSlot, create_local_http_server(), local_file_signature(), LocalHttpServer, PLUGIN_HTTP_COUNTER (+7 more)

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "PluginPanel.tsx"
Cohesion: 0.14
Nodes (14): react-markdown@^10.1.0, UI changes, react-markdown, PluginPanel, PluginDocs, PluginIcon(), PluginPanel(), fetchPluginIcon() (+6 more)

### Community 63 - "Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen"
Cohesion: 0.12
Nodes (15): Acceptance criteria, Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen, Assumptions, Confirmed decisions, Current state (verified), Data and API changes, Frontend API additions, Non-goals (+7 more)

### Community 64 - "fs.rs"
Cohesion: 0.19
Nodes (16): Entry, FileMeta, IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES, MAX_TEXT_BYTES (+8 more)

### Community 65 - "auth.rs"
Cohesion: 0.15
Nodes (12): ALL_SCOPES, constant_time_eq(), csrf_for(), hash_token(), hashes_tokens_and_derives_csrf(), PAIRING_MAX_GLOBAL_PER_WINDOW, PAIRING_MAX_PER_WINDOW, PAIRING_WINDOW_MS (+4 more)

### Community 66 - "package.json"
Cohesion: 0.10
Nodes (25): dependencies, jszip@^3.10.2, lucide-react@^0.468.0, qrcode.react@^4.2.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0, remark-gfm@^4.0.1 (+17 more)

### Community 67 - "lucide-react"
Cohesion: 0.07
Nodes (39): 3.4 Make terminal history eviction linear, lucide-react, 2. Navigation behavior, AddProjectDialog(), COLORS, EditorIcon(), PATHS, LABELS (+31 more)

### Community 68 - "store.ts"
Cohesion: 0.09
Nodes (53): Current project findings, Data model, Types, Data model, Events, Persistence, Rust types in `src-tauri/src/agent/types.rs`, Store in `src/lib/agents/store.ts` (+45 more)

### Community 69 - "provider_process.rs"
Cohesion: 0.09
Nodes (10): AcpClient, advertises_form_elicitation_and_subagents(), client_capabilities(), INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), SpawnedAcp, CodexClient (+2 more)

### Community 70 - "lucide-react"
Cohesion: 0.15
Nodes (24): remark-gfm, AgentMarkdown(), AgentStatus, AgentStatusDot(), LABELS, AgentTranscript(), CopyButton(), formatValue() (+16 more)

### Community 71 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 72 - "Replace CodeMirror 6 with Monaco"
Cohesion: 0.07
Nodes (26): Architecture, Assumptions and open decisions, Current state, Editor instance and models, Editor options from settings, Feature parity matrix, Goal, Implementation phases (+18 more)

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
Nodes (16): 11.1 Risk register, 11.2 Claim corrections from earlier research, 11.3 Limitations accepted for v1, 11. Technical limitations and risks, 12. Implementation roadmap, 15. Final recommendation, 1. Executive summary, AI Workspace Research: Multi-Agent Project Management for Arc Editor (+8 more)

### Community 77 - "strategy"
Cohesion: 0.20
Nodes (10): runs-on, strategy, args, os, prereleaseArgs, build, include, fail-fast (+2 more)

### Community 78 - "2. Milestone 1A — Foundation"
Cohesion: 0.17
Nodes (13): 2.10 Regressions and risks, 2.1 Files, 2.2 Backend changes, 2.3 Data structures, 2.4 Persistence, 2.5 Frontend changes, 2.6 Reused Arc functionality, 2.7 Dependencies (+5 more)

### Community 79 - "3. T3 Code architecture analysis"
Cohesion: 0.20
Nodes (10): 3.1 Ownership boundaries, 3.2 Orchestration pipeline, 3.3 Provider adapter model, 3.4 ACP policy, 3.5 Sessions, idle release, process ownership, 3.6 T3 UI model, 3.7 T3 data model, simplified, 3.8 What to reuse in Arc (+2 more)

### Community 80 - "Target plugin API"
Cohesion: 0.18
Nodes (11): Completion items, Decorations, Diagnostics, Folding providers, Language registration, Location and edit results, Monaco access, Semantic tokens (+3 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "SettingsPanel.tsx"
Cohesion: 0.12
Nodes (16): SettingsPanel, editorFonts, fontAvailability, FontOption, fontStackFromName(), genericFonts, interfaceFonts, SETTINGS_INDEX (+8 more)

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
Cohesion: 0.23
Nodes (13): Current findings, Existing UI conventions, Question support exists but is incomplete, Questions, AgentQuestionOption, AgentQuestionPrompt, AgentQuestionCard(), AnswerValue (+5 more)

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "ThemeColors"
Cohesion: 0.10
Nodes (29): Acceptance criteria, App state and live preview, Architecture, Assumptions and open decisions, Build-tab handoff, Color helpers, Current project findings, Decisions already made with the user (+21 more)

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "agent/events.rs"
Cohesion: 0.14
Nodes (10): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+2 more)

### Community 92 - "SettingsPanel"
Cohesion: 0.23
Nodes (21): Architecture, Category model, Files and exact touch points, Navigation behavior, Page rendering, Phase 2: Row and spacing system, Search behavior, Storage migration (+13 more)

### Community 93 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 94 - "emitMcpEvent"
Cohesion: 0.27
Nodes (11): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), exposeMcp(), handleMcpHostRequest() (+3 more)

### Community 95 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 96 - "Channel"
Cohesion: 0.15
Nodes (9): disable_damage_compositing(), PendingUpdate, run(), symbol(), UpdateDownloadEvent, Finished, Progress, Started (+1 more)

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "Settings UX research and redesign"
Cohesion: 0.13
Nodes (14): 1. Information architecture, 3. Layout and spacing, Acceptance checklist, Findings, Implementation phases, Out of scope (do not build now), Phase 1 — Structure (highest impact, smallest diff), Phase 2 — Row and spacing system (+6 more)

### Community 99 - "Arc Plugin Marketplace Plan"
Cohesion: 0.15
Nodes (12): Arc Plugin Marketplace Plan, Chosen design (v1), Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases, Registry repo tooling (+4 more)

### Community 101 - "Settings UX redesign"
Cohesion: 0.13
Nodes (14): Acceptance summary, Assumptions and open decisions, Confirmed requirements, Current findings, Goal, Implementation phases, Layout specification, Non-goals (+6 more)

### Community 102 - "Implementation phases"
Cohesion: 0.15
Nodes (13): Implementation phases, Phase 0: Baseline, Phase 10: Motion, Phase 11: Verification and docs, Phase 1: Font foundation, Phase 2: Spacing, Phase 3: Color, Phase 4: Icons (+5 more)

### Community 103 - "plugin_socket_connect"
Cohesion: 0.27
Nodes (8): plugin_socket_close(), plugin_socket_connect(), plugin_socket_write(), PluginSocketConnection, Pipe, Tcp, Unix, PluginSocketState

### Community 104 - "AppSettings"
Cohesion: 0.15
Nodes (13): "Open in" split button, 14. Sources and references, 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.4 Settings additions, 9.5 Data ownership, 9. Data models and state management (+5 more)

### Community 105 - "Unified UI and design system plan"
Cohesion: 0.20
Nodes (9): Assumptions, Explicitly out of scope, Goal, In scope, Requirements and acceptance criteria, Scope, Suggested order of work, Unified UI and design system plan (+1 more)

### Community 106 - "remote/agents/OpenInEditorButton.tsx"
Cohesion: 0.38
Nodes (5): COLORS, EditorIcon(), PATHS, LABELS, OpenInEditorButton()

### Community 107 - "3. Drop files and folders from the OS into the file explorer"
Cohesion: 0.07
Nodes (27): 1. Immediate autocomplete and Enter-to-accept in HTML, 2. Web preview white lines while scrolling, 3. Drop files and folders from the OS into the file explorer, 4. CSS color swatch and picker, Assumptions, Backend, Current state, Diagnosis before code (+19 more)

### Community 108 - "RemotePanel.tsx"
Cohesion: 0.29
Nodes (7): RemotePanel, REMOTE_CHANGED_EVENT, remoteApi, RemoteRoute, RemoteSession, RemoteStatus, TailscaleInfo

### Community 109 - "1. Current Architecture"
Cohesion: 0.29
Nodes (8): 1.1 Process and state ownership, 1.2 How the current editor project works, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, subscribeAgents()

### Community 110 - "editorCompletion.ts"
Cohesion: 0.15
Nodes (16): ArcCompletionItem, ArcCompletionKind, completionRange(), DocumentTemplate, documentTemplateFor(), htmlTagCompletionAllowed(), htmlTagCompletionItems(), htmlTags (+8 more)

### Community 111 - "4. Milestone 1C — Safety and reliability"
Cohesion: 0.22
Nodes (9): 4.1 Files, 4.2 Backend changes, 4.3 Data structures, 4.4 Reused Arc functionality, 4.5 Dependencies, 4.6 Tests, 4.7 Acceptance criteria, 4.8 Regressions and risks (+1 more)

### Community 112 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1 - Desktop data plumbing, Phase 2 - Desktop sidebar and conversation top bar, Phase 3 - Desktop backend commands, Phase 4 - Dialog theme + title bar fullscreen, Phase 5 - Remote SPA, Phase 6 - `arc-mobile` app, Phase 7 - Documentation and graph

### Community 113 - "react"
Cohesion: 0.09
Nodes (33): @tauri-apps/api@^2.8.0, Implementation phases, react, @tauri-apps/api, AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment (+25 more)

### Community 114 - "AI Workspace Implementation Plan — Phase 1"
Cohesion: 0.25
Nodes (7): 0. Verification performed before planning, 1. Locked architecture, 5.1 Decisions fixed by this plan, 5.2 Explicit non-goals for Phase 1, 5. Cross-cutting decisions and non-goals, 6. Approval required before implementation, AI Workspace Implementation Plan — Phase 1

### Community 115 - "State"
Cohesion: 0.08
Nodes (30): local_server_info(), LocalHttpServerState, LocalServerInfo, plugin_http_respond(), plugin_http_server_stop(), plugin_local_server_start(), plugin_local_server_stop(), plugin_process_close_stdin() (+22 more)

### Community 116 - "2. Existing Arc Editor architecture"
Cohesion: 0.25
Nodes (8): Search index, 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 117 - "Arc design system"
Cohesion: 0.25
Nodes (8): Context menu, Destructive confirmation, Dialog, Form field, Page shell, Patterns, Status badge, Toolbar

### Community 118 - "spawnPluginProcess"
Cohesion: 0.33
Nodes (7): ensurePluginProcessBus(), pathToUri(), pluginProcessSink(), pushPendingChunk(), schedulePluginProcessSinkCleanup(), spawnPluginProcess(), startPluginLanguageServer()

### Community 119 - "store.rs"
Cohesion: 0.07
Nodes (30): now_millis(), ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread(), AgentRecord, Approval (+22 more)

### Community 120 - "Backend architecture"
Cohesion: 0.17
Nodes (12): ACP, Backend architecture, Codex, Disconnect behavior, Initialization, OpenCode, Questions, Questions (+4 more)

### Community 121 - "Target behaviour"
Cohesion: 0.25
Nodes (8): Add project menu and GitHub clone, Dialog theming fix, New chat per project, Project click and chevron, Sidebar layout, Target behaviour, Title bar fullscreen, Trust dialog

### Community 122 - "ThemeMaker.tsx"
Cohesion: 0.10
Nodes (23): Ordered implementation phases, Phase 1: Generator and tests, Phase 2: App live preview plumbing, Phase 3: Rewrite ThemeMaker as a floating panel, Phase 4: Render inside the app shell and remove old presentation CSS, Phase 5: Build-tab handoff, Phase 6: Verification and cleanup, ThemeMaker (+15 more)

### Community 123 - "Implementation phases"
Cohesion: 0.29
Nodes (7): Implementation phases, Phase 0: Baseline and guardrails (0.5 day), Phase 1: Token consolidation (1–2 days), Phase 2: Primitives (3–4 days), Phase 3: Surface migration (4–6 days), Phase 4: Reference and enforcement (1–2 days), Phase 5: Cleanup (0.5–1 day)

### Community 124 - "Agents question prompt and subagent tree"
Cohesion: 0.20
Nodes (9): Acceptance criteria, Agents question prompt and subagent tree, Assumptions and unresolved decisions, Goal, Interfaces and commands, Pending question prompt, Sources, Subagent tree (+1 more)

### Community 125 - "devDependencies"
Cohesion: 0.20
Nodes (10): devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4, typescript@~5.7.2, vitest@^5.1.2, @tauri-apps/cli, @types/react (+2 more)

### Community 126 - "Type system"
Cohesion: 0.40
Nodes (5): Family, Roles, Size tokens, Spacing and density tokens, Type system

### Community 127 - "themeGenerator.test.ts"
Cohesion: 0.27
Nodes (8): normalizeThemeDefinition(), DEFAULT_GENERATE_OPTIONS, channels(), contrast(), isGrey(), luminance(), THEME_KEYS, ThemeGenerateOptions

### Community 128 - "Risks and mitigations"
Cohesion: 0.25
Nodes (8): ACP child requests, Child events corrupt parent state, Duplicate or late child events, Large histories, Provider version drift, Risks and mitigations, Secret leakage, Sidebar density

### Community 129 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1: Shared types, persistence, and tests, Phase 2: Unified question handling, Phase 3: Sticky question dock UI, Phase 4: OpenCode subagent tracking, Phase 5: Codex and ACP subagent tracking, Phase 6: Subagent tree and transcript UI, Phase 7: Documentation and final verification

### Community 130 - "components/agents/AgentQuestionCard.tsx"
Cohesion: 0.54
Nodes (7): AgentQuestionCard(), AnswerValue, displayAnswer(), empty(), initialAnswers(), promptError(), promptKind()

### Community 131 - "Arc design system"
Cohesion: 0.29
Nodes (6): Arc design system, Checklist, Deferred items, Migration rules, Principles, Proof and verification

### Community 132 - "Proposed design"
Cohesion: 0.25
Nodes (8): Category order, Direction, Navigation behavior, Page and row specification, Proposed design, Reset, Search behavior, What to delete

### Community 133 - "TerminalView.tsx"
Cohesion: 0.09
Nodes (23): vitest, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings, terminalTheme(), TerminalView() (+15 more)

### Community 134 - "vite"
Cohesion: 0.33
Nodes (4): @vitejs/plugin-react@^4.4.1, vite@^6.1.0, vite, @vitejs/plugin-react

### Community 135 - "Frontend architecture"
Cohesion: 0.33
Nodes (6): Conversation subview in `src/components/agents/AgentConversation.tsx`, CSS in `src/components/agents/AgentsWorkspace.css`, Frontend architecture, Question dock in `src/components/agents`, Remote parity, Sidebar tree in `src/components/agents/AgentSidebar.tsx`

### Community 136 - "Proposed architecture"
Cohesion: 0.33
Nodes (6): Migration recipe per surface, Plugin compatibility, Primitive contract (v1), Proposed architecture, Source of truth, Token decisions

### Community 137 - "5. Remote Interface Structure"
Cohesion: 0.40
Nodes (5): 5.1 Top-level navigation, 5.2 Files area, 5.3 Agents area, 5.4 Separation of project contexts, 5. Remote Interface Structure

### Community 138 - "TitleBar.tsx"
Cohesion: 0.50
Nodes (4): ResizeDirection, resizeHandles, TitleBar(), withWindow()

### Community 139 - "Test plan"
Cohesion: 0.50
Nodes (4): Frontend checks, Manual provider matrix, Rust unit tests, Test plan

### Community 140 - "Test and verification plan"
Cohesion: 0.50
Nodes (4): Automated, Manual matrix, Per-surface completion criteria, Test and verification plan

### Community 141 - "Scope"
Cohesion: 0.67
Nodes (3): In scope, Out of scope, Scope

## Knowledge Gaps
- **28 isolated node(s):** `Finished`, `Progress`, `Started`, `Approval`, `ApprovalResolved` (+23 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1126 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `react` to `Plugin Runtime Core`, `App Shell and Editor`, `components/agents/AgentQuestionCard.tsx`, `TerminalView.tsx`, `Agent Kit Build Wizard`, `remote/agents/AgentComposer.tsx`, `TitleBar.tsx`, `showArcDialog`, `RemoteApp.tsx`, `FileBrowser.tsx`, `PluginPanel.tsx`, `package.json`, `lucide-react`, `store.ts`, `lucide-react`, `SettingsPanel.tsx`, `remote/agents/AgentQuestionCard.tsx`, `remote/agents/OpenInEditorButton.tsx`, `RemotePanel.tsx`, `ThemeMaker.tsx`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Finished`, `Progress`, `Started` to the rest of the system?**
  _28 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.02463605823068309 - nodes in this community are weakly interconnected._
- **Why does `AI Workspace Research: Multi-Agent Project Management for Arc Editor` connect `AI Workspace Research: Multi-Agent Project Management for Arc Editor` to `AppSettings`, `7. Recommended UI/UX`, `3. T3 Code architecture analysis`, `2. Existing Arc Editor architecture`, `6. Project and conversation management`, `8. Recommended technical architecture`, `13. Testing strategy`, `5. Skills and MCP compatibility`, `10. Security and performance considerations`, `4. Provider integration comparison`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Are the 45 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 45 INFERRED edges - model-reasoned connections that need verification._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.029546758462421115 - nodes in this community are weakly interconnected._