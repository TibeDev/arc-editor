# Graph Report - vdb-ide  (2026-11-29)

## Corpus Check
- 103 files · ~158,032 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 23 file(s) not represented in the graph (top: .css 19, (none) 2, .icns 1)

## Summary
- 2079 nodes · 4700 edges · 105 communities (90 shown, 15 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 190 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f76718a7`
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
- Rust Test Suite
- Runtime State and Mutexes
- Git and GitHub Commands
- Theme and Font Settings
- Settings UI and Updater
- Tauri App Configuration
- manager.rs
- dependencies
- Plugin Editor Providers
- marketplace.ts
- File Watcher Runtime
- tailscale.rs
- App TS Config
- Arc Desktop IDE
- Terminal Spawning and Output
- Dev Dependencies
- Node TS Config
- Editor Language Support
- handle_local_request
- opencode.rs
- TerminalView.tsx
- Plugin Socket and HTTP Bridge
- WebPreview.tsx
- types.rs
- store.rs
- package.json
- MCP Bridge Client
- Arc Remote Development Plan
- Ctx
- types.ts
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
- Workspace Edit Diff Overlay
- Root TS References
- Arc Tailscale Remote Access and Mobile Plan
- react-markdown
- showArcDialog
- Arc Binary Target
- server.rs
- bootstrap
- Web View Panel Research
- Should fix
- AgentComposer.tsx
- acp.rs
- fs.rs
- AgentTranscript.tsx
- provider_process.rs
- session.ts
- FileBrowser.tsx
- codex.rs
- AgentStore
- remote/mod.rs
- Channel
- 7. Recommended UI/UX
- release.yml
- with
- AI Workspace Research: Multi-Agent Project Management for Arc Editor
- strategy
- 3. Proposed Architecture
- 3. T3 Code architecture analysis
- rpc.rs
- acp.rs
- AgentRecord
- lock
- jszip
- 6. Project and conversation management
- 8. Recommended technical architecture
- store.ts
- 13. Testing strategy
- 2. Existing Arc Editor architecture
- 5. Skills and MCP compatibility
- 12. Implementation roadmap
- qrcode.react
- 10. Security and performance considerations
- 14. Sources and references
- 4. Provider integration comparison
- 9. Data models and state management
- channel-pointer
- parseManifest
- agent/events.rs
- arc-modern-theme-port.md
- recovery.rs
- ThemeColorPicker
- @tauri-apps/plugin-dialog
- @tauri-apps/plugin-fs

## God Nodes (most connected - your core abstractions)
1. `usePluginRuntime()` - 69 edges
2. `AgentState` - 58 edges
3. `AgentManager` - 47 edges
4. `iso_now()` - 46 edges
5. `emit()` - 42 edges
6. `App()` - 36 edges
7. `dispatch()` - 34 edges
8. `activate()` - 30 edges
9. `react` - 29 edges
10. `ProcessManager` - 28 edges

## Surprising Connections (you probably didn't know these)
- `Arc source` --references--> `AppSettings`  [INFERRED]
  research/ai-workspace-research.md → src/lib/settings.ts
- `1.2 How the current editor project works` --references--> `requestWorkspaceAccess()`  [INFERRED]
  plans/remote-development-plan.md → src/App.tsx
- `9.4 Settings additions` --references--> `AppSettings`  [INFERRED]
  research/ai-workspace-research.md → src/lib/settings.ts
- `UI changes` --references--> `PluginPanel()`  [INFERRED]
  plans/plugin-marketplace-plan.md → src/components/PluginPanel.tsx
- `Client flow` --references--> `fetchRegistryIndex()`  [INFERRED]
  plans/plugin-marketplace-plan.md → src/lib/marketplace.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (105 total, 15 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (86): ActivePlugin, arcMcpToken, authProviders, configurationStore, contentProviders, customEditors, debugAdapters, decorationTypes (+78 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (43): APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), decode_url_path(), directory_listing(), find_executable(), frame_check_blocks_framing_headers(), framing_allowed() (+35 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (54): prettier@^3.9.10, prettier, 2.2 Current render tree, AgentsWorkspace, App(), buildCodeHighlighting(), collectGroupIds(), contentFingerprint() (+46 more)

### Community 3 - "Managed Process Registry"
Cohesion: 0.08
Nodes (10): create(), JobHandle, log(), ManagedProcess, prepare_command(), Registry, STOP_GRACE, stops_the_whole_process_group() (+2 more)

### Community 4 - "steps"
Cohesion: 0.18
Nodes (14): steps, steps, GH_TOKEN, GITHUB_TOKEN, RELEASE_TAG, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, env (+6 more)

### Community 5 - "Plugin Hook Surface"
Cohesion: 0.06
Nodes (41): addPluginLanguageProvider(), assertSafePluginFile(), configurationEntries(), configurationStorageKey(), connectPluginSocket(), currentVisibility(), extensionOf(), getConfigurationValue() (+33 more)

### Community 6 - "Agent Kit Build Wizard"
Cohesion: 0.12
Nodes (30): BuildWizard, BuilderLaunch, BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath() (+22 more)

### Community 7 - "GitHub Panel and Terminal Output"
Cohesion: 0.10
Nodes (19): GithubPanel, GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel(), githubPendingLoads, GithubStatus, githubStatusCache (+11 more)

### Community 8 - "Rust Test Suite"
Cohesion: 0.21
Nodes (29): activate(), cleanupTests(), closeDiffOverlay(), dataTests(), detailText(), editorTests(), ensureTemp(), expect() (+21 more)

### Community 9 - "Runtime State and Mutexes"
Cohesion: 0.08
Nodes (30): local_server_info(), LocalHttpServerState, LocalServerInfo, plugin_http_respond(), plugin_http_server_stop(), plugin_local_server_start(), plugin_local_server_stop(), plugin_process_close_stdin() (+22 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.15
Nodes (31): describe_change(), external_command(), gh_command(), git_command(), git_config_value(), git_output(), github_auth_status(), github_commit() (+23 more)

### Community 11 - "Theme and Font Settings"
Cohesion: 0.09
Nodes (28): 9.4 Settings additions, ThemeMaker, terminalTheme(), sample, ThemeMaker(), ResizeDirection, resizeHandles, TitleBar() (+20 more)

### Community 12 - "Settings UI and Updater"
Cohesion: 0.09
Nodes (27): RemotePanel, SettingsPanel, editorFonts, fontAvailability, FontFamilySetting(), fontNameFromStack(), FontOption, fontStackFromName() (+19 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "manager.rs"
Cohesion: 0.07
Nodes (110): emit(), iso_now(), new_id(), acp_content_text(), acp_interrupt(), acp_launch(), acp_reader(), acp_send() (+102 more)

### Community 15 - "dependencies"
Cohesion: 0.11
Nodes (18): dependencies, @codemirror/language@^6.11.2, @codemirror/state@^6.5.2, @lezer/highlight@^1.2.5, lucide-react@^0.468.0, react@^19.0.0, react-icons@^5.7.0, rioterm@^0.1.8 (+10 more)

### Community 16 - "Plugin Editor Providers"
Cohesion: 0.26
Nodes (21): applyPluginWorkspaceEdit(), locationLabel(), normalizeLocation(), normalizeLocationList(), openPluginLocation(), pluginCodeActions(), pluginDocumentSymbols(), pluginExpandSelection() (+13 more)

### Community 17 - "marketplace.ts"
Cohesion: 0.07
Nodes (41): Arc Plugin Marketplace Plan, Chosen design (v1), Client flow, Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases (+33 more)

### Community 18 - "File Watcher Runtime"
Cohesion: 0.13
Nodes (19): build_local_server_filter(), build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), map_fs_event(), PLUGIN_HTTP_COUNTER, PLUGIN_PROCESS_COUNTER (+11 more)

### Community 19 - "tailscale.rs"
Cohesion: 0.17
Nodes (20): cache(), CACHE, CACHE_TTL, cli_error(), detect(), disable_serve(), enable_serve(), fallback() (+12 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Desktop IDE"
Cohesion: 0.08
Nodes (30): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+22 more)

### Community 22 - "Terminal Spawning and Output"
Cohesion: 0.13
Nodes (17): Item, appimage_env(), appimage_env_edits(), decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, open_external_url() (+9 more)

### Community 23 - "Dev Dependencies"
Cohesion: 0.22
Nodes (9): devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4, typescript@~5.7.2, @tauri-apps/cli, @types/react, @types/react-dom (+1 more)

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
Nodes (46): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+38 more)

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

### Community 32 - "store.rs"
Cohesion: 0.16
Nodes (10): appends_and_reads_transcript_records(), INDEX_VERSION, keeps_store_under_its_root(), ProjectsIndex, ProvidersIndex, quarantines_a_corrupt_index(), sample_project(), temp_root() (+2 more)

### Community 33 - "package.json"
Cohesion: 0.13
Nodes (14): @codemirror/autocomplete@^6.18.6, @codemirror/commands@^6.8.1, @codemirror/search@^6.5.11, @codemirror/view@^6.38.6, react-dom@^19.0.0, name, private, type (+6 more)

### Community 34 - "MCP Bridge Client"
Cohesion: 0.27
Nodes (11): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), exposeMcp(), handleMcpHostRequest() (+3 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.04
Nodes (46): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+38 more)

### Community 36 - "Ctx"
Cohesion: 0.13
Nodes (7): FORWARDED_EVENTS, start(), Ctx, ServerHandle, router(), handle_text(), run()

### Community 37 - "types.ts"
Cohesion: 0.14
Nodes (22): 3.1 Files, AgentConversation(), formatWorked(), AgentSidebar(), AgentStatusDot(), LABELS, agentsApi, AgentsEventHandlers (+14 more)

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

### Community 49 - "Workspace Edit Diff Overlay"
Cohesion: 0.67
Nodes (3): normalizeWorkspaceEdit(), showDiffOverlay(), uriToPath()

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "react-markdown"
Cohesion: 0.40
Nodes (5): react-markdown@^10.1.0, remark-gfm@^4.0.1, react-markdown, remark-gfm, PluginDocs

### Community 53 - "showArcDialog"
Cohesion: 0.07
Nodes (32): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Acceptance Criteria, Accessibility, Add project, Agents Chats and Projects Redesign (+24 more)

### Community 58 - "server.rs"
Cohesion: 0.06
Nodes (47): ALL_SCOPES, AuthStore, constant_time_eq(), csrf_for(), hash_token(), hashes_tokens_and_derives_csrf(), now_ms(), PAIRING_MAX_PER_WINDOW (+39 more)

### Community 59 - "bootstrap"
Cohesion: 0.24
Nodes (4): environment_id_survives_reload(), RemoteConfig, bootstrap(), server_port()

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "AgentComposer.tsx"
Cohesion: 0.15
Nodes (21): AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), imageKey(), newAttachmentId(), pathsFromTransfer() (+13 more)

### Community 64 - "fs.rs"
Cohesion: 0.17
Nodes (16): Entry, FileMeta, IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES, MAX_TEXT_BYTES (+8 more)

### Community 65 - "AgentTranscript.tsx"
Cohesion: 0.23
Nodes (15): lucide-react, AgentApprovalCard(), AgentMarkdown(), AgentQuestionCard(), AgentTranscript(), CopyButton(), formatValue(), ToolItem() (+7 more)

### Community 66 - "provider_process.rs"
Cohesion: 0.17
Nodes (13): accepts_supported_versions(), identifies_foreign_credentials(), is_foreign_credential(), MAX_MAJOR, MIN_VERSION, parse_listening_port(), parse_version(), parses_listening_urls() (+5 more)

### Community 67 - "session.ts"
Cohesion: 0.43
Nodes (6): Bootstrap, claimAccess(), establishSession(), fetchBootstrap(), fragmentToken(), RemoteRoute

### Community 68 - "FileBrowser.tsx"
Cohesion: 0.13
Nodes (25): 3.5 Shared frontend transport abstraction, Frontend, react, @tauri-apps/api, AgentsWorkspace(), store, useAgentsStore(), invoke() (+17 more)

### Community 69 - "codex.rs"
Cohesion: 0.21
Nodes (5): CodexClient, REQUEST_TIMEOUT, spawn(), SpawnedCodex, strip_foreign_credentials()

### Community 71 - "remote/mod.rs"
Cohesion: 0.19
Nodes (20): active_firewall(), address_rank(), allow_firewall(), base_url(), build_routes(), command_succeeds(), hides_tailscale_when_disabled(), host_of() (+12 more)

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

### Community 78 - "3. Proposed Architecture"
Cohesion: 0.04
Nodes (48): 0. Verification performed before planning, 1. Locked architecture, 2.10 Regressions and risks, 2.1 Files, 2.2 Backend changes, 2.3 Data structures, 2.4 Persistence, 2.5 Frontend changes (+40 more)

### Community 79 - "3. T3 Code architecture analysis"
Cohesion: 0.20
Nodes (10): 3.1 Ownership boundaries, 3.2 Orchestration pipeline, 3.3 Provider adapter model, 3.4 ACP policy, 3.5 Sessions, idle release, process ownership, 3.6 T3 UI model, 3.7 T3 data model, simplified, 3.8 What to reuse in Arc (+2 more)

### Community 80 - "rpc.rs"
Cohesion: 0.23
Nodes (9): add_project(), arg_bool(), arg_str(), home_dir(), model_arg(), opt_str(), project_path_allowed(), scope_for() (+1 more)

### Community 81 - "acp.rs"
Cohesion: 0.18
Nodes (4): INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, spawn(), SpawnedAcp

### Community 82 - "AgentRecord"
Cohesion: 0.17
Nodes (7): AgentRecord, Approval, ApprovalResolved, ItemPatch, Question, QuestionResolved, Run

### Community 83 - "lock"
Cohesion: 0.24
Nodes (21): SessionInfo, lock(), remote_auto_start_set(), remote_config_get(), remote_config_set(), remote_firewall_allow(), remote_link_reset(), remote_session_revoke() (+13 more)

### Community 85 - "6. Project and conversation management"
Cohesion: 0.25
Nodes (8): 6.1 Concepts, 6.2 T3 project and conversation management, 6.3 Arc current state, 6.4 Recommended model, 6.5 Thread lifecycle, 6.6 Editor coordination, 6.7 Comparison, 6. Project and conversation management

### Community 86 - "8. Recommended technical architecture"
Cohesion: 0.25
Nodes (8): 8.1 Layers, 8.2 Responsibilities, 8.3 Command and event contract, 8.4 Sequence: send and approve, 8.5 Provider adapter boundary, 8.6 Reuse of Arc primitives, 8.7 Explicit non-goals for v1, 8. Recommended technical architecture

### Community 87 - "store.ts"
Cohesion: 0.15
Nodes (22): 1.1 Process and state ownership, 1.2 How the current editor project works, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, subscribeAgents() (+14 more)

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

### Community 93 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 94 - "14. Sources and references"
Cohesion: 0.40
Nodes (5): 14. Sources and references, Arc source, Evidence quality note, Official documentation, T3 Code source and docs

### Community 95 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 96 - "9. Data models and state management"
Cohesion: 0.40
Nodes (5): 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.5 Data ownership, 9. Data models and state management

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "parseManifest"
Cohesion: 0.67
Nodes (3): Install and update flow, builtinPackages, parseManifest()

### Community 99 - "agent/events.rs"
Cohesion: 0.17
Nodes (9): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+1 more)

### Community 101 - "recovery.rs"
Cohesion: 0.38
Nodes (5): ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread()

### Community 102 - "ThemeColorPicker"
Cohesion: 0.60
Nodes (5): hexWithRgb(), hsvFromRgb(), rgbFromHex(), rgbFromHsv(), ThemeColorPicker()

## Knowledge Gaps
- **27 isolated node(s):** `Disconnected`, `Approval`, `ApprovalResolved`, `ItemPatch`, `Question` (+22 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 755 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AI Workspace Research: Multi-Agent Project Management for Arc Editor` connect `AI Workspace Research: Multi-Agent Project Management for Arc Editor` to `9. Data models and state management`, `7. Recommended UI/UX`, `3. T3 Code architecture analysis`, `6. Project and conversation management`, `8. Recommended technical architecture`, `13. Testing strategy`, `2. Existing Arc Editor architecture`, `5. Skills and MCP compatibility`, `12. Implementation roadmap`, `10. Security and performance considerations`, `14. Sources and references`, `4. Provider integration comparison`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Disconnected`, `Approval`, `ApprovalResolved` to the rest of the system?**
  _27 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.02323799795709908 - nodes in this community are weakly interconnected._
- **Why does `react` connect `FileBrowser.tsx` to `Plugin Runtime Core`, `AgentTranscript.tsx`, `package.json`, `App Shell and Editor`, `types.ts`, `Agent Kit Build Wizard`, `GitHub Panel and Terminal Output`, `ThemeColorPicker`, `Theme and Font Settings`, `Settings UI and Updater`, `dependencies`, `marketplace.ts`, `WebPreview.tsx`, `TerminalView.tsx`, `AgentComposer.tsx`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Are the 39 inferred relationships involving `iso_now()` (e.g. with `spawn()` and `spawn()`) actually correct?**
  _`iso_now()` has 39 INFERRED edges - model-reasoned connections that need verification._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.034782608695652174 - nodes in this community are weakly interconnected._