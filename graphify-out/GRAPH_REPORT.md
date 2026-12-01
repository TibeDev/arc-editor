# Graph Report - vdb-ide  (2026-12-01)

## Corpus Check
- 163 files · ~241,770 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 36 file(s) not represented in the graph (top: .css 31, (none) 2, .icns 1)

## Summary
- 3012 nodes · 6690 edges · 174 communities (142 shown, 32 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 398 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c3c519cb`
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
- Target plugin API
- config.rs
- handoff.rs
- Agents Parity: Remote Website and Mobile App
- Implementation phases
- Arc Remote Development Plan
- 3. Milestone 1B — OpenCode integration
- check-ui.mjs
- AppHandle
- types.ts
- AgentState
- Tauri Capability Scope
- NPM Scripts
- AgentStore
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
- tailscale.rs
- Ctx
- package.json
- SettingsPanel.tsx
- devDependencies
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
- rpc.rs
- 7. Security
- PluginPanel.tsx
- 6. Agent Integration Details
- 8. Implementation Roadmap
- 6. Project and conversation management
- 8. Recommended technical architecture
- components/agents/AgentQuestionCard.tsx
- 13. Testing strategy
- ThemeColors
- 5. Skills and MCP compatibility
- agent/events.rs
- SettingsPanel
- 10. Security and performance considerations
- emitMcpEvent
- 4. Provider integration comparison
- Settings UX redesign
- channel-pointer
- Settings UX research and redesign
- session.ts
- arc-modern-theme-port.md
- Agents question prompt and subagent tree
- components/agents/AgentMarkdown.tsx
- plugin_socket_connect
- AppSettings
- Unified UI and design system plan
- Arc Plugin Marketplace Plan
- 3. Drop files and folders from the OS into the file explorer
- RemotePanel.tsx
- themeCss
- editorCompletion.ts
- 4. Milestone 1C — Safety and reliability
- store.ts
- react
- AI Workspace Implementation Plan — Phase 1
- State
- 2. Existing Arc Editor architecture
- recovery.rs
- spawnPluginProcess
- store.rs
- Implementation phases
- TerminalView.tsx
- ThemeMaker.tsx
- bootstrap
- Backend architecture
- Arc: Allo type upgrade and unslop cleanup
- Proposed design
- themeGenerator.test.ts
- Arc design system
- Type system
- Patterns
- RemoteConfig
- vite
- index.ts
- Target behaviour
- Risks and mitigations
- Implementation phases
- components/agents/OpenInEditorButton.tsx
- Implementation phases
- Frontend architecture
- 5. Remote Interface Structure
- Token contract
- Test plan
- parseManifest
- Scope
- User-visible behavior
- Implementation phases
- 1. Current Architecture
- Test and verification plan
- 15. Final recommendation
- remote/agents/EditorIcon.tsx

## God Nodes (most connected - your core abstractions)
1. `AgentState` - 87 edges
2. `usePluginRuntime()` - 79 edges
3. `react` - 54 edges
4. `iso_now()` - 52 edges
5. `AgentManager` - 48 edges
6. `lucide-react` - 44 edges
7. `App()` - 41 edges
8. `dispatch()` - 36 edges
9. `showArcDialog()` - 33 edges
10. `ProcessManager` - 32 edges

## Surprising Connections (you probably didn't know these)
- `Persistence` --references--> `AgentItem`  [INFERRED]
  plans/agents-question-prompt-and-subagent-tree.md → src/lib/agents/types.ts
- `Rust unit tests` --references--> `AgentItem`  [INFERRED]
  plans/agents-question-prompt-and-subagent-tree.md → src/lib/agents/types.ts
- `Subagents` --references--> `AgentSubagent`  [INFERRED]
  plans/agents-question-prompt-and-subagent-tree.md → src/lib/agents/types.ts
- `Color tokens` --references--> `themeCss()`  [INFERRED]
  DESIGN_SYSTEM.md → src/lib/settings.ts
- `Automated` --references--> `themeCss()`  [INFERRED]
  plans/unified-ui-design-system.md → src/lib/settings.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (174 total, 32 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (91): Phase 1: Types and language registration, ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders, configurationStore (+83 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (54): AllFeatures, APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), compares_update_versions_semantically(), decode_url_path(), disable_damage_compositing(), FeatureIdentifier (+46 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (60): prettier@^3.9.10, prettier, 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), BuildWizard, collectGroupIds() (+52 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.08
Nodes (10): create(), JobHandle, log(), ManagedProcess, prepare_command(), Registry, STOP_GRACE, stops_the_whole_process_group() (+2 more)

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.06
Nodes (45): Architecture, addPluginLanguageProvider(), configurationEntries(), configurationStorageKey(), connectPluginSocket(), currentVisibility(), editorSelectionOffsets(), extensionOf() (+37 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.14
Nodes (26): BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath(), BuilderTarget, emptyPluginAnswers() (+18 more)

### Community 7 - "Agent context usage"
Cohesion: 0.11
Nodes (17): Acceptance criteria, ACP, Agent context usage, Assumptions and unresolved decisions, Backend flow, Codex, Composer rendering, Frontend (+9 more)

### Community 8 - "remote/agents/AgentComposer.tsx"
Cohesion: 0.09
Nodes (27): Frontend, AgentPermissionMode, AgentProviderInstance, invoke(), listen(), tauriTransport(), Transport, transport() (+19 more)

### Community 9 - "AppHandle"
Cohesion: 0.13
Nodes (21): decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, local_server_info(), LocalHttpServerState, LocalServerInfo, open_external_url() (+13 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.17
Nodes (28): describe_change(), git_command(), git_config_value(), git_output(), github_commit(), github_configure_identity(), github_create_branch(), github_create_repo() (+20 more)

### Community 11 - "settings.ts"
Cohesion: 0.13
Nodes (17): APP_SETTINGS_VERSION, APP_THEME_OPTIONS, APP_THEMES, AppTheme, AppThemeDefinition, appThemeDefinition(), BUILTIN_THEMES, CODE_FONT_STACK (+9 more)

### Community 12 - "manager.rs"
Cohesion: 0.06
Nodes (56): random_hex(), acp_content_text(), acp_context_usage(), acp_launch(), acp_models(), acp_models_for_provider(), acp_options(), acp_session_thread() (+48 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "Component catalog"
Cohesion: 0.18
Nodes (11): Badge, Button, Card, Component catalog, Dialog, EmptyState, Field, IconButton (+3 more)

### Community 15 - "monacoPlugins.ts"
Cohesion: 0.06
Nodes (52): Risks and mitigations, joinWorkspacePath(), modelUri(), pathForModel(), allLanguageIds(), BridgeOptions, commandBridgeIds, completionKinds (+44 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.20
Nodes (25): Plugin API (v2), activeLanguageContext(), applyMonacoEdits(), applyPluginWorkspaceEdit(), locationLabel(), normalizeLocation(), normalizeLocationList(), normalizeWorkspaceEdit() (+17 more)

### Community 17 - "marketplace.ts"
Cohesion: 0.17
Nodes (21): Client flow, asRecord(), assertSafePath(), comparePrerelease(), compareVersions(), fetchPluginFiles(), fetchRegistryIndex(), fetchVerifiedFile() (+13 more)

### Community 18 - "File Watcher Runtime"
Cohesion: 0.12
Nodes (21): build_local_server_filter(), build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), map_fs_event(), PLUGIN_HTTP_COUNTER, PLUGIN_PROCESS_COUNTER (+13 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.25
Nodes (25): active_firewall(), allow_firewall(), command_succeeds(), lock(), remote_auto_start_set(), remote_config_get(), remote_config_set(), remote_firewall_allow() (+17 more)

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
Cohesion: 0.15
Nodes (21): AgentApproval, AgentContextUsage, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance (+13 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - ".lock"
Cohesion: 0.13
Nodes (39): acp_custom_question(), acp_interrupt(), agent_agent_list(), agent_approval_respond(), agent_command_list(), agent_project_add(), agent_project_list(), agent_project_remove() (+31 more)

### Community 26 - "handle_local_request"
Cohesion: 0.09
Nodes (27): acquire_connection_slot(), allowed_local_host(), bounds_concurrent_server_connections(), ConnectionSlot, create_local_http_server(), directory_listing(), handle_local_request(), handle_plugin_http_connection() (+19 more)

### Community 27 - "opencode.rs"
Cohesion: 0.06
Nodes (62): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+54 more)

### Community 28 - "Audit fix plan"
Cohesion: 0.06
Nodes (30): 1.1 Confine remote static assets, 1.2 Add session expiry, 1.3 Write private files atomically, 1.4 Limit pairing per client, 1.5 Restrict remote project paths, 1.6 Warn about plain HTTP on LAN, 2.1 Use semantic version comparison in the updater, 2.2 Sync transcript appends (+22 more)

### Community 29 - "now_millis"
Cohesion: 0.13
Nodes (20): copy_directory(), copy_import_directory(), destination_within_workspace(), import_destinations_skip_existing_names(), import_destinations_stay_inside_the_workspace(), import_name(), import_names_use_copy_suffixes(), import_skips_symlinks_and_special_files() (+12 more)

### Community 30 - "Target plugin API"
Cohesion: 0.18
Nodes (11): Completion items, Decorations, Diagnostics, Folding providers, Language registration, Location and edit results, Monaco access, Semantic tokens (+3 more)

### Community 31 - "config.rs"
Cohesion: 0.22
Nodes (3): PRIVATE_FILE_COUNTER, temp_path(), write_private_file()

### Community 32 - "handoff.rs"
Cohesion: 0.18
Nodes (23): build(), build_with(), compact(), compacts_tool_output_to_preview(), compose(), compose_keeps_new_text_last_and_unchanged(), excludes_reasoning(), FIRST_MESSAGE_MAX_CHARS (+15 more)

### Community 33 - "Agents Parity: Remote Website and Mobile App"
Cohesion: 0.06
Nodes (33): 2.1 `AgentsWorkspace`, 2.2 `AgentSidebar`, 2.3 `AgentConversation`, 2.5 Remaining component ports, 2.6 Agents CSS, 2.7 Remote integration, 2.8 Remote Tauri-import audit, 4.1 Shared UI primitives (+25 more)

### Community 34 - "Implementation phases"
Cohesion: 0.15
Nodes (13): Implementation phases, Phase 0: Baseline, Phase 10: Motion, Phase 11: Verification and docs, Phase 1: Font foundation, Phase 2: Spacing, Phase 3: Color, Phase 4: Icons (+5 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.12
Nodes (16): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+8 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.22
Nodes (9): 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests, 3.8 Acceptance criteria, 3.9 Regressions and risks (+1 more)

### Community 38 - "check-ui.mjs"
Cohesion: 0.11
Nodes (14): actual, baselinePath, componentsHex, counts, failures, files, hexScopeAllowlist, root (+6 more)

### Community 39 - "AppHandle"
Cohesion: 0.15
Nodes (40): iso_now(), acp_reader(), acp_thread_for_session(), active_run(), active_run_id(), append_codex_output(), append_codex_text(), append_subagent_item() (+32 more)

### Community 40 - "types.ts"
Cohesion: 0.12
Nodes (33): Dialog, Acceptance Criteria, Reference Sources, Current state (verified), Dialog theming fix, Goal, Phase 2: Primitives (3–4 days), lucide-react (+25 more)

### Community 41 - "AgentState"
Cohesion: 0.12
Nodes (33): new_id(), acp_send(), active_driver(), agent_thread_create(), agent_thread_delete(), agent_thread_open(), agent_thread_send(), agent_thread_set_model() (+25 more)

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.25
Nodes (8): scripts, build, build:remote, check:ui, dev, preview, tauri, test

### Community 44 - "AgentStore"
Cohesion: 0.20
Nodes (13): now_millis(), AgentStore, appends_and_reads_subagent_records(), appends_and_reads_transcript_records(), detects_user_items_in_transcripts(), keeps_store_under_its_root(), loads_old_items_without_subagent_id(), overwrites_an_index_without_predelete() (+5 more)

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "auth.rs"
Cohesion: 0.11
Nodes (24): ALL_SCOPES, AuthStore, constant_time_eq(), csrf_for(), distinguishes_expired_and_live_sessions(), hash_token(), hashes_tokens_and_derives_csrf(), is_expired() (+16 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "monaco.ts"
Cohesion: 0.07
Nodes (31): monaco-editor@^0.58.0, Implementation phases, Initialization and workers, Phase 0: Compatibility spike (0.5-1 day), Phase 1: Foundation modules, Phase 2: Editor pane swap, Phase 3: Parity features, Phase 4: Themes and CSS (+23 more)

### Community 53 - "showArcDialog"
Cohesion: 0.08
Nodes (25): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Accessibility, Add project, Agents Chats and Projects Redesign, Archived section (+17 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.14
Nodes (21): ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf(), fetchFile(), FileBrowser() (+13 more)

### Community 58 - "server.rs"
Cohesion: 0.09
Nodes (39): access(), allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, AppState, authorize(), bad_request(), bearer_token() (+31 more)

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
Cohesion: 0.13
Nodes (14): Acceptance criteria, Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen, Assumptions, Confirmed decisions, Data and API changes, Frontend API additions, Non-goals, Remote RPC (+6 more)

### Community 64 - "tailscale.rs"
Cohesion: 0.17
Nodes (20): cache(), CACHE, CACHE_TTL, cli_error(), detect(), disable_serve(), enable_serve(), fallback() (+12 more)

### Community 65 - "Ctx"
Cohesion: 0.12
Nodes (8): FORWARDED_EVENTS, start(), Ctx, ServerHandle, start_server(), router(), handle_text(), run()

### Community 66 - "package.json"
Cohesion: 0.10
Nodes (26): dependencies, jszip@^3.10.2, lucide-react@^0.468.0, qrcode.react@^4.2.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0, remark-gfm@^4.0.1 (+18 more)

### Community 67 - "SettingsPanel.tsx"
Cohesion: 0.12
Nodes (16): SettingsPanel, editorFonts, fontAvailability, FontOption, fontStackFromName(), genericFonts, interfaceFonts, SETTINGS_INDEX (+8 more)

### Community 68 - "devDependencies"
Cohesion: 0.20
Nodes (10): devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4, typescript@~5.7.2, vitest@^5.1.2, @tauri-apps/cli, @types/react (+2 more)

### Community 69 - "provider_process.rs"
Cohesion: 0.06
Nodes (30): AcpClient, advertises_form_elicitation_and_subagents(), client_capabilities(), INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), spawn(), SpawnedAcp (+22 more)

### Community 70 - "lucide-react"
Cohesion: 0.14
Nodes (15): AgentStatus, LABELS, AgentTranscript(), CopyButton(), formatValue(), ItemView(), ToolItem(), AgentUiStatus (+7 more)

### Community 71 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 72 - "Replace CodeMirror 6 with Monaco"
Cohesion: 0.12
Nodes (16): Architecture, Assumptions and open decisions, Current state, Editor instance and models, Editor options from settings, Feature parity matrix, Goal, Language setup (+8 more)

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
Cohesion: 0.15
Nodes (12): 11.1 Risk register, 11.2 Claim corrections from earlier research, 11.3 Limitations accepted for v1, 11. Technical limitations and risks, 12. Implementation roadmap, 1. Executive summary, AI Workspace Research: Multi-Agent Project Management for Arc Editor, Do not build in v1 (+4 more)

### Community 77 - "strategy"
Cohesion: 0.20
Nodes (10): runs-on, strategy, args, os, prereleaseArgs, build, include, fail-fast (+2 more)

### Community 78 - "2. Milestone 1A — Foundation"
Cohesion: 0.17
Nodes (13): 2.10 Regressions and risks, 2.1 Files, 2.2 Backend changes, 2.3 Data structures, 2.4 Persistence, 2.5 Frontend changes, 2.6 Reused Arc functionality, 2.7 Dependencies (+5 more)

### Community 79 - "3. T3 Code architecture analysis"
Cohesion: 0.20
Nodes (10): 3.1 Ownership boundaries, 3.2 Orchestration pipeline, 3.3 Provider adapter model, 3.4 ACP policy, 3.5 Sessions, idle release, process ownership, 3.6 T3 UI model, 3.7 T3 data model, simplified, 3.8 What to reuse in Arc (+2 more)

### Community 80 - "rpc.rs"
Cohesion: 0.22
Nodes (10): add_project(), arg_bool(), arg_str(), model_arg(), opt_str(), path_allowed(), project_path_allowed(), restricts_remote_project_paths() (+2 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "PluginPanel.tsx"
Cohesion: 0.17
Nodes (11): UI changes, PluginPanel, PluginIcon(), PluginPanel(), fetchPluginIcon(), MarketplaceEntry, MarketplaceIndex, toDataUrl() (+3 more)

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

### Community 87 - "components/agents/AgentQuestionCard.tsx"
Cohesion: 0.16
Nodes (20): Current findings, Existing UI conventions, Question support exists but is incomplete, Questions, AgentQuestionCard(), AnswerValue, displayAnswer(), empty() (+12 more)

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "ThemeColors"
Cohesion: 0.09
Nodes (31): Requirements and acceptance criteria, Scope, Acceptance criteria, App state and live preview, Architecture, Assumptions and open decisions, Build-tab handoff, Color helpers (+23 more)

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "agent/events.rs"
Cohesion: 0.13
Nodes (11): APPROVAL_REQUESTED, APPROVAL_RESOLVED, emit(), ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED (+3 more)

### Community 92 - "SettingsPanel"
Cohesion: 0.24
Nodes (20): Architecture, Category model, Files and exact touch points, Navigation behavior, Page rendering, Phase 2: Row and spacing system, Search behavior, Storage migration (+12 more)

### Community 93 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 94 - "emitMcpEvent"
Cohesion: 0.17
Nodes (16): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), exposeMcp(), handleArcMcpRequest() (+8 more)

### Community 95 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 96 - "Settings UX redesign"
Cohesion: 0.13
Nodes (14): Acceptance summary, Assumptions and open decisions, Confirmed requirements, Current findings, Goal, Implementation phases, Layout specification, Non-goals (+6 more)

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "Settings UX research and redesign"
Cohesion: 0.12
Nodes (15): 1. Information architecture, 2. Navigation behavior, 3. Layout and spacing, Acceptance checklist, Findings, Implementation phases, Out of scope (do not build now), Phase 1 — Structure (highest impact, smallest diff) (+7 more)

### Community 99 - "session.ts"
Cohesion: 0.43
Nodes (6): Bootstrap, claimAccess(), establishSession(), fetchBootstrap(), fragmentToken(), RemoteRoute

### Community 101 - "Agents question prompt and subagent tree"
Cohesion: 0.20
Nodes (9): Acceptance criteria, Agents question prompt and subagent tree, Assumptions and unresolved decisions, Data model, Events, Goal, Interfaces and commands, Persistence (+1 more)

### Community 102 - "components/agents/AgentMarkdown.tsx"
Cohesion: 0.35
Nodes (11): react-markdown@^10.1.0, react-markdown, remark-gfm, AgentMarkdown(), PluginDocs, ALLOWED_HOSTS, copyText(), isAllowedExternalHref() (+3 more)

### Community 103 - "plugin_socket_connect"
Cohesion: 0.27
Nodes (8): plugin_socket_close(), plugin_socket_connect(), plugin_socket_write(), PluginSocketConnection, Pipe, Tcp, Unix, PluginSocketState

### Community 104 - "AppSettings"
Cohesion: 0.15
Nodes (13): "Open in" split button, 14. Sources and references, 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.4 Settings additions, 9.5 Data ownership, 9. Data models and state management (+5 more)

### Community 105 - "Unified UI and design system plan"
Cohesion: 0.20
Nodes (9): Assumptions, Explicitly out of scope, Goal, In scope, Requirements and acceptance criteria, Scope, Suggested order of work, Unified UI and design system plan (+1 more)

### Community 106 - "Arc Plugin Marketplace Plan"
Cohesion: 0.15
Nodes (12): Arc Plugin Marketplace Plan, Chosen design (v1), Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases, Registry repo tooling (+4 more)

### Community 107 - "3. Drop files and folders from the OS into the file explorer"
Cohesion: 0.07
Nodes (27): 1. Immediate autocomplete and Enter-to-accept in HTML, 2. Web preview white lines while scrolling, 3. Drop files and folders from the OS into the file explorer, 4. CSS color swatch and picker, Assumptions, Backend, Current state, Diagnosis before code (+19 more)

### Community 108 - "RemotePanel.tsx"
Cohesion: 0.29
Nodes (7): RemotePanel, REMOTE_CHANGED_EVENT, remoteApi, RemoteRoute, RemoteSession, RemoteStatus, TailscaleInfo

### Community 109 - "themeCss"
Cohesion: 0.22
Nodes (10): Migration status, Current findings, Migration recipe per surface, Plugin compatibility, Primitive contract (v1), Proposed architecture, Risks and mitigations, Source of truth (+2 more)

### Community 110 - "editorCompletion.ts"
Cohesion: 0.14
Nodes (17): ArcCompletionItem, ArcCompletionKind, completionRange(), DocumentTemplate, documentTemplateFor(), htmlTagCompletionAllowed(), htmlTagCompletionItems(), htmlTags (+9 more)

### Community 111 - "4. Milestone 1C — Safety and reliability"
Cohesion: 0.22
Nodes (9): 4.1 Files, 4.2 Backend changes, 4.3 Data structures, 4.4 Reused Arc functionality, 4.5 Dependencies, 4.6 Tests, 4.7 Acceptance criteria, 4.8 Regressions and risks (+1 more)

### Community 112 - "store.ts"
Cohesion: 0.10
Nodes (47): Current project findings, Data model, Types, Rust types in `src-tauri/src/agent/types.rs`, Store in `src/lib/agents/store.ts`, Subagents are not tracked, Types and API in `src/lib/agents`, 3.1 Files (+39 more)

### Community 113 - "react"
Cohesion: 0.11
Nodes (29): Implementation phases, 2.4 `AgentComposer`, @tauri-apps/api, AddProjectDialog(), AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment (+21 more)

### Community 114 - "AI Workspace Implementation Plan — Phase 1"
Cohesion: 0.25
Nodes (7): 0. Verification performed before planning, 1. Locked architecture, 5.1 Decisions fixed by this plan, 5.2 Explicit non-goals for Phase 1, 5. Cross-cutting decisions and non-goals, 6. Approval required before implementation, AI Workspace Implementation Plan — Phase 1

### Community 115 - "State"
Cohesion: 0.07
Nodes (27): PendingUpdate, plugin_http_respond(), plugin_http_server_stop(), plugin_process_close_stdin(), plugin_process_spawn(), plugin_process_stop(), plugin_process_write(), PluginHttpServerState (+19 more)

### Community 116 - "2. Existing Arc Editor architecture"
Cohesion: 0.25
Nodes (8): Search index, 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 117 - "recovery.rs"
Cohesion: 0.38
Nodes (5): ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread()

### Community 118 - "spawnPluginProcess"
Cohesion: 0.33
Nodes (7): ensurePluginProcessBus(), pathToUri(), pluginProcessSink(), pushPendingChunk(), schedulePluginProcessSinkCleanup(), spawnPluginProcess(), startPluginLanguageServer()

### Community 119 - "store.rs"
Cohesion: 0.11
Nodes (12): AgentRecord, Approval, ApprovalResolved, ItemPatch, Question, QuestionResolved, Run, Subagent (+4 more)

### Community 120 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1 - Desktop data plumbing, Phase 2 - Desktop sidebar and conversation top bar, Phase 3 - Desktop backend commands, Phase 4 - Dialog theme + title bar fullscreen, Phase 5 - Remote SPA, Phase 6 - `arc-mobile` app, Phase 7 - Documentation and graph

### Community 121 - "TerminalView.tsx"
Cohesion: 0.08
Nodes (23): TerminalView, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings, terminalTheme(), TerminalView() (+15 more)

### Community 122 - "ThemeMaker.tsx"
Cohesion: 0.10
Nodes (23): Ordered implementation phases, Phase 1: Generator and tests, Phase 2: App live preview plumbing, Phase 3: Rewrite ThemeMaker as a floating panel, Phase 4: Render inside the app shell and remove old presentation CSS, Phase 5: Build-tab handoff, Phase 6: Verification and cleanup, ThemeMaker (+15 more)

### Community 123 - "bootstrap"
Cohesion: 0.29
Nodes (10): base_url(), build_routes(), hides_tailscale_when_disabled(), host_of(), info(), lan_comes_before_tailscale(), origin_url(), prefer_https_magic_dns_when_serve_active() (+2 more)

### Community 124 - "Backend architecture"
Cohesion: 0.17
Nodes (12): ACP, Backend architecture, Codex, Disconnect behavior, Initialization, OpenCode, Questions, Questions (+4 more)

### Community 125 - "Arc: Allo type upgrade and unslop cleanup"
Cohesion: 0.11
Nodes (18): Acceptance criteria, Arc: Allo type upgrade and unslop cleanup, Assumptions, Audit, Confirmed decisions, Credits, Current findings, Direction (+10 more)

### Community 126 - "Proposed design"
Cohesion: 0.25
Nodes (8): Category order, Direction, Navigation behavior, Page and row specification, Proposed design, Reset, Search behavior, What to delete

### Community 127 - "themeGenerator.test.ts"
Cohesion: 0.27
Nodes (8): normalizeThemeDefinition(), DEFAULT_GENERATE_OPTIONS, channels(), contrast(), isGrey(), luminance(), THEME_KEYS, ThemeGenerateOptions

### Community 128 - "Arc design system"
Cohesion: 0.29
Nodes (6): Arc design system, Checklist, Deferred items, Migration rules, Principles, Proof and verification

### Community 129 - "Type system"
Cohesion: 0.40
Nodes (5): Family, Roles, Size tokens, Spacing and density tokens, Type system

### Community 130 - "Patterns"
Cohesion: 0.29
Nodes (7): Context menu, Destructive confirmation, Form field, Page shell, Patterns, Status badge, Toolbar

### Community 131 - "RemoteConfig"
Cohesion: 0.24
Nodes (8): environment_id_survives_reload(), RemoteConfig, writes_config_with_private_permissions(), address_rank(), is_private_lan_address(), lan_addresses(), lan_route_host(), primary_lan_address()

### Community 132 - "vite"
Cohesion: 0.33
Nodes (4): @vitejs/plugin-react@^4.4.1, vite@^6.1.0, vite, @vitejs/plugin-react

### Community 133 - "index.ts"
Cohesion: 0.06
Nodes (40): react-dom, GithubCloneDialog(), GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel(), githubPendingLoads, GithubStatus (+32 more)

### Community 134 - "Target behaviour"
Cohesion: 0.29
Nodes (7): Add project menu and GitHub clone, New chat per project, Project click and chevron, Sidebar layout, Target behaviour, Title bar fullscreen, Trust dialog

### Community 135 - "Risks and mitigations"
Cohesion: 0.25
Nodes (8): ACP child requests, Child events corrupt parent state, Duplicate or late child events, Large histories, Provider version drift, Risks and mitigations, Secret leakage, Sidebar density

### Community 136 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 1: Shared types, persistence, and tests, Phase 2: Unified question handling, Phase 3: Sticky question dock UI, Phase 4: OpenCode subagent tracking, Phase 5: Codex and ACP subagent tracking, Phase 6: Subagent tree and transcript UI, Phase 7: Documentation and final verification

### Community 137 - "components/agents/OpenInEditorButton.tsx"
Cohesion: 0.38
Nodes (5): COLORS, EditorIcon(), PATHS, LABELS, OpenInEditorButton()

### Community 138 - "Implementation phases"
Cohesion: 0.25
Nodes (8): Implementation phases, Phase 0: Confirm baseline, Phase 2: Core providers, Phase 3: Editing providers, Phase 4: Editor features, Phase 5: Decorations, diagnostics, language, keys, Phase 6: Delete CodeMirror, Phase 7: Verify

### Community 139 - "Frontend architecture"
Cohesion: 0.33
Nodes (6): Conversation subview in `src/components/agents/AgentConversation.tsx`, CSS in `src/components/agents/AgentsWorkspace.css`, Frontend architecture, Question dock in `src/components/agents`, Remote parity, Sidebar tree in `src/components/agents/AgentSidebar.tsx`

### Community 140 - "5. Remote Interface Structure"
Cohesion: 0.40
Nodes (5): 5.1 Top-level navigation, 5.2 Files area, 5.3 Agents area, 5.4 Separation of project contexts, 5. Remote Interface Structure

### Community 141 - "Token contract"
Cohesion: 0.33
Nodes (6): Color tokens, Radius, control, motion, z-index, Space tokens, Token contract, Type family, Type tokens

### Community 142 - "Test plan"
Cohesion: 0.50
Nodes (4): Frontend checks, Manual provider matrix, Rust unit tests, Test plan

### Community 143 - "parseManifest"
Cohesion: 0.50
Nodes (4): Install and update flow, assertSafePluginFile(), builtinPackages, parseManifest()

### Community 144 - "Scope"
Cohesion: 0.67
Nodes (3): In scope, Out of scope, Scope

### Community 145 - "User-visible behavior"
Cohesion: 0.67
Nodes (3): Pending question prompt, Subagent tree, User-visible behavior

### Community 146 - "Implementation phases"
Cohesion: 0.33
Nodes (6): Implementation phases, Phase 0: Baseline and guardrails (0.5 day), Phase 1: Token consolidation (1–2 days), Phase 3: Surface migration (4–6 days), Phase 4: Reference and enforcement (1–2 days), Phase 5: Cleanup (0.5–1 day)

### Community 147 - "1. Current Architecture"
Cohesion: 0.40
Nodes (5): 1.2 How the current editor project works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture

### Community 148 - "Test and verification plan"
Cohesion: 0.50
Nodes (4): Automated, Manual matrix, Per-surface completion criteria, Test and verification plan

### Community 149 - "15. Final recommendation"
Cohesion: 0.50
Nodes (4): 15. Final recommendation, Decisions needed before implementation, Why not the alternatives, Why this is the best approach for Arc

## Knowledge Gaps
- **28 isolated node(s):** `Finished`, `Progress`, `Started`, `Approval`, `ApprovalResolved` (+23 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1185 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **32 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AI Workspace Research: Multi-Agent Project Management for Arc Editor` connect `AI Workspace Research: Multi-Agent Project Management for Arc Editor` to `AppSettings`, `7. Recommended UI/UX`, `3. T3 Code architecture analysis`, `2. Existing Arc Editor architecture`, `15. Final recommendation`, `6. Project and conversation management`, `8. Recommended technical architecture`, `13. Testing strategy`, `5. Skills and MCP compatibility`, `10. Security and performance considerations`, `4. Provider integration comparison`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Finished`, `Progress`, `Started` to the rest of the system?**
  _28 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.02460582895365504 - nodes in this community are weakly interconnected._
- **Why does `themeCss()` connect `themeCss` to `TerminalView.tsx`, `App Shell and Editor`, `index.ts`, `types.ts`, `Replace CodeMirror 6 with Monaco`, `settings.ts`, `Token contract`, `Implementation phases`, `Test and verification plan`, `ThemeColors`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Are the 45 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 45 INFERRED edges - model-reasoned connections that need verification._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.02969187675070028 - nodes in this community are weakly interconnected._