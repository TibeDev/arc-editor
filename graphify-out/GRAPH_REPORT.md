# Graph Report - vdb-ide  (2026-11-29)

## Corpus Check
- 113 files · ~161,307 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 24 file(s) not represented in the graph (top: .css 20, (none) 2, .icns 1)

## Summary
- 2110 nodes · 4825 edges · 100 communities (91 shown, 9 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 187 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `85551081`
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
- GitHub Panel and Terminal Output
- remote/agents/AgentComposer.tsx
- Runtime State and Mutexes
- Git and GitHub Commands
- ThemeMaker.tsx
- Settings UI and Updater
- Tauri App Configuration
- manager.rs
- dependencies
- Plugin Editor Providers
- marketplace.ts
- File Watcher Runtime
- remote/mod.rs
- App TS Config
- Arc Desktop IDE
- Terminal Spawning and Output
- package.json
- Node TS Config
- Editor Language Support
- handle_local_request
- opencode.rs
- TerminalView.tsx
- Plugin Socket and HTTP Bridge
- WebPreview.tsx
- types.rs
- auth.rs
- @codemirror/view
- MCP Bridge Client
- Arc Remote Development Plan
- provider_process.rs
- 3. Milestone 1B — OpenCode integration
- Plugin Language Providers
- Plugin Process and Language Server
- Vite Build Configuration
- Plugin Inline Widgets
- Tauri Capability Scope
- NPM Scripts
- Arc MCP Request Handling
- Arc App Icons
- Import Glob Types
- Rust Entry and Migration
- AppImage Installer Script
- HeaderMap
- Root TS References
- Arc Tailscale Remote Access and Mobile Plan
- remote/agents/AgentTranscript.tsx
- showArcDialog
- FileBrowser.tsx
- Arc Binary Target
- server.rs
- codex.rs
- Web View Panel Research
- Should fix
- AgentComposer.tsx
- ProcessManager
- fs.rs
- react
- rpc.rs
- RemotePanel.tsx
- remote/agents/AgentConversation.tsx
- acp.rs
- store.rs
- 3. Proposed Architecture
- Channel
- 7. Recommended UI/UX
- release.yml
- with
- AI Workspace Research: Multi-Agent Project Management for Arc Editor
- strategy
- 2. Milestone 1A — Foundation
- 3. T3 Code architecture analysis
- 4. Milestone 1C — Safety and reliability
- 7. Security
- AI Workspace Implementation Plan — Phase 1
- 1. Current Architecture
- 6. Agent Integration Details
- 6. Project and conversation management
- 8. Recommended technical architecture
- store.ts
- 13. Testing strategy
- 2. Existing Arc Editor architecture
- 5. Skills and MCP compatibility
- 12. Implementation roadmap
- 8. Implementation Roadmap
- 10. Security and performance considerations
- AppSettings
- 4. Provider integration comparison
- 5. Remote Interface Structure
- channel-pointer
- agent/events.rs
- arc-modern-theme-port.md

## God Nodes (most connected - your core abstractions)
1. `usePluginRuntime()` - 70 edges
2. `AgentState` - 58 edges
3. `AgentManager` - 47 edges
4. `iso_now()` - 46 edges
5. `emit()` - 42 edges
6. `react` - 40 edges
7. `App()` - 37 edges
8. `dispatch()` - 34 edges
9. `lucide-react` - 34 edges
10. `ProcessManager` - 28 edges

## Surprising Connections (you probably didn't know these)
- `1. Update `AgentSidebar.tsx`` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Chat row actions` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Project actions` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `2. Update `AgentsWorkspace.tsx`` --references--> `showArcPrompt()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Add project` --references--> `showArcPrompt()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (100 total, 9 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (89): ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders, configurationStore, contentProviders (+81 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (43): APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), decode_url_path(), directory_listing(), find_executable(), frame_check_blocks_framing_headers(), framing_allowed() (+35 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (57): prettier@^3.9.10, prettier, 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), buildCodeHighlighting(), BuildWizard (+49 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.10
Nodes (5): create(), JobHandle, prepare_command(), STOP_GRACE, terminate_job()

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.06
Nodes (45): Install and update flow, addPluginLanguageProvider(), assertSafePluginFile(), builtinPackages, configurationEntries(), configurationStorageKey(), connectPluginSocket(), currentVisibility() (+37 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.13
Nodes (28): BuilderLaunch, BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath(), BuilderTarget (+20 more)

### Community 7 - "GitHub Panel and Terminal Output"
Cohesion: 0.10
Nodes (19): GithubPanel, GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel(), githubPendingLoads, GithubStatus, githubStatusCache (+11 more)

### Community 8 - "remote/agents/AgentComposer.tsx"
Cohesion: 0.12
Nodes (26): AgentModel, invoke(), listen(), tauriTransport(), Transport, transport(), AgentBranchPicker(), BranchStatus (+18 more)

### Community 9 - "Runtime State and Mutexes"
Cohesion: 0.08
Nodes (30): local_server_info(), LocalHttpServerState, LocalServerInfo, plugin_http_respond(), plugin_http_server_stop(), plugin_local_server_start(), plugin_local_server_stop(), plugin_process_close_stdin() (+22 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.15
Nodes (31): describe_change(), external_command(), gh_command(), git_command(), git_config_value(), git_output(), github_auth_status(), github_commit() (+23 more)

### Community 11 - "ThemeMaker.tsx"
Cohesion: 0.15
Nodes (18): ThemeMaker, terminalTheme(), hexWithRgb(), hsvFromRgb(), rgbFromHex(), rgbFromHsv(), ThemeColorPicker(), sample (+10 more)

### Community 12 - "Settings UI and Updater"
Cohesion: 0.07
Nodes (34): SettingsPanel, editorFonts, fontAvailability, FontFamilySetting(), fontNameFromStack(), FontOption, fontStackFromName(), genericFonts (+26 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "manager.rs"
Cohesion: 0.07
Nodes (109): emit(), iso_now(), new_id(), acp_content_text(), acp_interrupt(), acp_launch(), acp_reader(), acp_send() (+101 more)

### Community 15 - "dependencies"
Cohesion: 0.08
Nodes (26): dependencies, @codemirror/autocomplete@^6.18.6, @codemirror/commands@^6.8.1, jszip@^3.10.2, lucide-react@^0.468.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0 (+18 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.21
Nodes (24): applyPluginWorkspaceEdit(), locationLabel(), normalizeLocation(), normalizeLocationList(), normalizeWorkspaceEdit(), openPluginLocation(), pluginCodeActions(), pluginDocumentSymbols() (+16 more)

### Community 17 - "marketplace.ts"
Cohesion: 0.07
Nodes (44): Arc Plugin Marketplace Plan, Chosen design (v1), Client flow, Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases (+36 more)

### Community 18 - "File Watcher Runtime"
Cohesion: 0.13
Nodes (19): build_local_server_filter(), build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), map_fs_event(), PLUGIN_HTTP_COUNTER, PLUGIN_PROCESS_COUNTER (+11 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.05
Nodes (72): SessionInfo, environment_id_survives_reload(), RemoteConfig, FORWARDED_EVENTS, start(), active_firewall(), address_rank(), allow_firewall() (+64 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Desktop IDE"
Cohesion: 0.08
Nodes (30): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+22 more)

### Community 22 - "Terminal Spawning and Output"
Cohesion: 0.13
Nodes (17): Item, appimage_env(), appimage_env_edits(), decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, open_external_url() (+9 more)

### Community 23 - "package.json"
Cohesion: 0.11
Nodes (21): @codemirror/language@^6.11.2, @codemirror/search@^6.5.11, @lezer/highlight@^1.2.5, qrcode.react@^4.2.0, devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4 (+13 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - "Editor Language Support"
Cohesion: 0.14
Nodes (14): @codemirror/lang-css@^6.3.1, @codemirror/lang-html@^6.4.9, @codemirror/lang-javascript@^6.2.3, @codemirror/lang-json@^6.0.2, @codemirror/lang-markdown@^6.3.2, @codemirror/lang-php@^6.0.2, @codemirror/lang-css, @codemirror/lang-html (+6 more)

### Community 26 - "handle_local_request"
Cohesion: 0.12
Nodes (20): acquire_connection_slot(), allowed_local_host(), bounds_concurrent_server_connections(), ConnectionSlot, create_local_http_server(), handle_local_request(), handle_plugin_http_connection(), HttpReply (+12 more)

### Community 27 - "opencode.rs"
Cohesion: 0.07
Nodes (45): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+37 more)

### Community 28 - "TerminalView.tsx"
Cohesion: 0.11
Nodes (23): TerminalView, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings, TerminalView(), withCellAlpha() (+15 more)

### Community 29 - "Plugin Socket and HTTP Bridge"
Cohesion: 0.19
Nodes (11): copy_directory(), now_millis(), plugin_socket_close(), plugin_socket_connect(), plugin_socket_write(), plugin_trash_path(), PluginSocketConnection, Pipe (+3 more)

### Community 30 - "WebPreview.tsx"
Cohesion: 0.40
Nodes (5): WebPreview, normalizeUrl(), PreviewTab, Props, WebPreview()

### Community 31 - "types.rs"
Cohesion: 0.15
Nodes (17): AgentApproval, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance, AgentQuestion (+9 more)

### Community 32 - "auth.rs"
Cohesion: 0.12
Nodes (15): ALL_SCOPES, AuthStore, constant_time_eq(), csrf_for(), hash_token(), hashes_tokens_and_derives_csrf(), now_ms(), PAIRING_MAX_PER_WINDOW (+7 more)

### Community 34 - "MCP Bridge Client"
Cohesion: 0.27
Nodes (11): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), exposeMcp(), handleMcpHostRequest() (+3 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.11
Nodes (17): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+9 more)

### Community 36 - "provider_process.rs"
Cohesion: 0.14
Nodes (16): spawn(), accepts_supported_versions(), identifies_foreign_credentials(), is_foreign_credential(), login_shell_lookup(), MAX_MAJOR, MIN_VERSION, parse_listening_port() (+8 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.20
Nodes (10): 3.1 Files, 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests, 3.8 Acceptance criteria (+2 more)

### Community 38 - "Plugin Language Providers"
Cohesion: 0.48
Nodes (7): activeLanguageBase(), activeLanguageContext(), languageProvidersForKind(), pluginCompletionSource(), pluginFoldingExtension, pluginHoverExtension, renderPluginHover()

### Community 39 - "Plugin Process and Language Server"
Cohesion: 0.33
Nodes (7): ensurePluginProcessBus(), pathToUri(), pluginProcessSink(), pushPendingChunk(), schedulePluginProcessSinkCleanup(), spawnPluginProcess(), startPluginLanguageServer()

### Community 40 - "Vite Build Configuration"
Cohesion: 0.33
Nodes (4): @vitejs/plugin-react@^4.4.1, vite@^6.1.0, vite, @vitejs/plugin-react

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.33
Nodes (6): scripts, build, build:remote, dev, preview, tauri

### Community 44 - "Arc MCP Request Handling"
Cohesion: 0.50
Nodes (5): handleArcMcpRequest(), mcpContentResult(), mcpExposureDefinition(), mcpExposureName(), mcpTemplateMatches()

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "HeaderMap"
Cohesion: 0.31
Nodes (18): access(), AppState, authorize(), bad_request(), bearer_token(), bootstrap(), file(), host_allowed() (+10 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "remote/agents/AgentTranscript.tsx"
Cohesion: 0.25
Nodes (16): react-markdown@^10.1.0, react-markdown, remark-gfm, AgentMarkdown(), PluginDocs, ALLOWED_HOSTS, copyText(), isAllowedExternalHref() (+8 more)

### Community 53 - "showArcDialog"
Cohesion: 0.07
Nodes (27): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Acceptance Criteria, Accessibility, Add project, Agents Chats and Projects Redesign (+19 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.13
Nodes (22): @codemirror/state@^6.5.2, @codemirror/state, ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf() (+14 more)

### Community 58 - "server.rs"
Cohesion: 0.09
Nodes (14): allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, content_type(), cors(), cors_headers(), dist_root(), host_is_allowed() (+6 more)

### Community 59 - "codex.rs"
Cohesion: 0.18
Nodes (4): CodexClient, REQUEST_TIMEOUT, spawn(), SpawnedCodex

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "AgentComposer.tsx"
Cohesion: 0.16
Nodes (20): AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), imageKey(), newAttachmentId(), pathsFromTransfer() (+12 more)

### Community 63 - "ProcessManager"
Cohesion: 0.24
Nodes (6): log(), ManagedProcess, ProcessManager, Registry, stops_the_whole_process_group(), terminate()

### Community 64 - "fs.rs"
Cohesion: 0.19
Nodes (16): Entry, FileMeta, IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES, MAX_TEXT_BYTES (+8 more)

### Community 65 - "react"
Cohesion: 0.18
Nodes (19): lucide-react, react, AgentApprovalCard(), AgentQuestionCard(), AgentStatusDot(), LABELS, AgentTranscript(), CopyButton() (+11 more)

### Community 66 - "rpc.rs"
Cohesion: 0.21
Nodes (9): add_project(), arg_bool(), arg_str(), home_dir(), model_arg(), opt_str(), project_path_allowed(), scope_for() (+1 more)

### Community 67 - "RemotePanel.tsx"
Cohesion: 0.25
Nodes (7): RemotePanel, REMOTE_CHANGED_EVENT, remoteApi, RemoteRoute, RemoteSession, RemoteStatus, TailscaleInfo

### Community 68 - "remote/agents/AgentConversation.tsx"
Cohesion: 0.16
Nodes (22): AgentSidebar(), AgentsWorkspace(), store, useAgentsStore(), DialogButton, showArcDialog(), showArcPrompt(), setTransport() (+14 more)

### Community 69 - "acp.rs"
Cohesion: 0.18
Nodes (5): AcpClient, INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), SpawnedAcp

### Community 70 - "store.rs"
Cohesion: 0.07
Nodes (24): now_millis(), ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread(), AgentRecord, Approval (+16 more)

### Community 71 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 72 - "Channel"
Cohesion: 0.15
Nodes (11): PendingUpdate, run(), update_endpoint(), UpdateDownloadEvent, Finished, Progress, Started, UpdateInfo (+3 more)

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
Cohesion: 0.18
Nodes (10): 11.1 Risk register, 11.2 Claim corrections from earlier research, 11.3 Limitations accepted for v1, 11. Technical limitations and risks, 15. Final recommendation, 1. Executive summary, AI Workspace Research: Multi-Agent Project Management for Arc Editor, Decisions needed before implementation (+2 more)

### Community 77 - "strategy"
Cohesion: 0.20
Nodes (10): runs-on, strategy, args, os, prereleaseArgs, build, include, fail-fast (+2 more)

### Community 78 - "2. Milestone 1A — Foundation"
Cohesion: 0.15
Nodes (14): 2.10 Regressions and risks, 2.1 Files, 2.2 Backend changes, 2.3 Data structures, 2.4 Persistence, 2.5 Frontend changes, 2.6 Reused Arc functionality, 2.7 Dependencies (+6 more)

### Community 79 - "3. T3 Code architecture analysis"
Cohesion: 0.20
Nodes (10): 3.1 Ownership boundaries, 3.2 Orchestration pipeline, 3.3 Provider adapter model, 3.4 ACP policy, 3.5 Sessions, idle release, process ownership, 3.6 T3 UI model, 3.7 T3 data model, simplified, 3.8 What to reuse in Arc (+2 more)

### Community 80 - "4. Milestone 1C — Safety and reliability"
Cohesion: 0.22
Nodes (9): 4.1 Files, 4.2 Backend changes, 4.3 Data structures, 4.4 Reused Arc functionality, 4.5 Dependencies, 4.6 Tests, 4.7 Acceptance criteria, 4.8 Regressions and risks (+1 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "AI Workspace Implementation Plan — Phase 1"
Cohesion: 0.25
Nodes (7): 0. Verification performed before planning, 1. Locked architecture, 5.1 Decisions fixed by this plan, 5.2 Explicit non-goals for Phase 1, 5. Cross-cutting decisions and non-goals, 6. Approval required before implementation, AI Workspace Implementation Plan — Phase 1

### Community 83 - "1. Current Architecture"
Cohesion: 0.29
Nodes (8): 1.1 Process and state ownership, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, 3.5 Shared frontend transport abstraction, subscribeAgents()

### Community 84 - "6. Agent Integration Details"
Cohesion: 0.25
Nodes (8): 6.1 RPC contract, 6.2 Dispatcher implementation, 6.3 Provider lifecycle, 6.4 Approvals and questions, 6.5 Messages and runs, 6.6 Agent project creation, 6.7 Worktrees, 6. Agent Integration Details

### Community 85 - "6. Project and conversation management"
Cohesion: 0.25
Nodes (8): 6.1 Concepts, 6.2 T3 project and conversation management, 6.3 Arc current state, 6.4 Recommended model, 6.5 Thread lifecycle, 6.6 Editor coordination, 6.7 Comparison, 6. Project and conversation management

### Community 86 - "8. Recommended technical architecture"
Cohesion: 0.25
Nodes (8): 8.1 Layers, 8.2 Responsibilities, 8.3 Command and event contract, 8.4 Sequence: send and approve, 8.5 Provider adapter boundary, 8.6 Reuse of Arc primitives, 8.7 Explicit non-goals for v1, 8. Recommended technical architecture

### Community 87 - "store.ts"
Cohesion: 0.14
Nodes (26): AgentConversation(), formatWorked(), agentsApi, AgentsEventHandlers, AgentsState, fail(), initialState, loadCatalog() (+18 more)

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "2. Existing Arc Editor architecture"
Cohesion: 0.29
Nodes (7): 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "12. Implementation roadmap"
Cohesion: 0.33
Nodes (6): 12. Implementation roadmap, Do not build in v1, Phase 0 — optional spike (1–3 days), Phase 1 — OpenCode MVP (2–3 weeks), Phase 2 — Codex + review workflow (2–3 weeks), Phase 3 — Claude/ACP + isolation (3–4 weeks)

### Community 92 - "8. Implementation Roadmap"
Cohesion: 0.25
Nodes (8): 8. Implementation Roadmap, Phase 0 — Foundations, Phase 1 — Remote server skeleton and pairing, Phase 2 — Files area, Phase 3 — Agents area, Phase 4 — Hardening and multi-device, Phase 5 — Internet access, Phase 6 — Future work

### Community 93 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 94 - "AppSettings"
Cohesion: 0.17
Nodes (12): 14. Sources and references, 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.4 Settings additions, 9.5 Data ownership, 9. Data models and state management, Arc source (+4 more)

### Community 95 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 96 - "5. Remote Interface Structure"
Cohesion: 0.40
Nodes (5): 5.1 Top-level navigation, 5.2 Files area, 5.3 Agents area, 5.4 Separation of project contexts, 5. Remote Interface Structure

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 99 - "agent/events.rs"
Cohesion: 0.15
Nodes (9): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+1 more)

## Knowledge Gaps
- **27 isolated node(s):** `Disconnected`, `arc`, `Approval`, `ApprovalResolved`, `ItemPatch` (+22 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 765 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `react` to `Plugin Runtime Core`, `App Shell and Editor`, `RemotePanel.tsx`, `remote/agents/AgentConversation.tsx`, `Agent Kit Build Wizard`, `GitHub Panel and Terminal Output`, `remote/agents/AgentComposer.tsx`, `ThemeMaker.tsx`, `Settings UI and Updater`, `dependencies`, `marketplace.ts`, `package.json`, `WebPreview.tsx`, `remote/agents/AgentTranscript.tsx`, `store.ts`, `FileBrowser.tsx`, `TerminalView.tsx`, `AgentComposer.tsx`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Disconnected`, `arc`, `Approval` to the rest of the system?**
  _27 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.022455805064500716 - nodes in this community are weakly interconnected._
- **Why does `AI Workspace Research: Multi-Agent Project Management for Arc Editor` connect `AI Workspace Research: Multi-Agent Project Management for Arc Editor` to `7. Recommended UI/UX`, `3. T3 Code architecture analysis`, `6. Project and conversation management`, `8. Recommended technical architecture`, `13. Testing strategy`, `2. Existing Arc Editor architecture`, `5. Skills and MCP compatibility`, `12. Implementation roadmap`, `10. Security and performance considerations`, `AppSettings`, `4. Provider integration comparison`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Are the 39 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 39 INFERRED edges - model-reasoned connections that need verification._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.034782608695652174 - nodes in this community are weakly interconnected._