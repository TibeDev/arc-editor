# Graph Report - vdb-ide  (2026-11-30)

## Corpus Check
- 154 files · ~204,388 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 33 file(s) not represented in the graph (top: .css 29, (none) 2, .icns 1)

## Summary
- 2632 nodes · 6060 edges · 113 communities (106 shown, 7 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 309 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `018fccbe`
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
- RemotePanel.tsx
- Tauri App Configuration
- Component catalog
- monacoPlugins.ts
- Plugin Editor Providers
- marketplace.ts
- File Watcher Runtime
- remote/mod.rs
- App TS Config
- Arc Plugin API Reference
- gh_command
- types.rs
- Node TS Config
- manager.rs
- handle_local_request
- opencode.rs
- Audit fix plan
- now_millis
- EditorPane
- config.rs
- handoff.rs
- themeCss
- provider_process.rs
- Arc Remote Development Plan
- AgentStore
- 3. Milestone 1B — OpenCode integration
- check-ui.mjs
- codex.rs
- 1. Current Architecture
- PluginPanel.tsx
- Tauri Capability Scope
- NPM Scripts
- Arc Plugin Marketplace Plan
- Arc App Icons
- Import Glob Types
- Rust Entry and Migration
- AppImage Installer Script
- AuthStore
- Root TS References
- Arc Tailscale Remote Access and Mobile Plan
- 2. Existing Arc Editor architecture
- showArcDialog
- FileBrowser.tsx
- Arc Binary Target
- server.rs
- lucide-react
- Web View Panel Research
- Should fix
- Arc Plugin API Reference
- Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen
- fs.rs
- devDependencies
- package.json
- GithubPanel.tsx
- store.ts
- acp.rs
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
- Button
- 13. Testing strategy
- monaco.ts
- 5. Skills and MCP compatibility
- vite
- TerminalBuffer
- 10. Security and performance considerations
- emitMcpEvent
- 4. Provider integration comparison
- 12. Implementation roadmap
- channel-pointer
- 14. Sources and references
- agent/events.rs
- arc-modern-theme-port.md
- 5. Remote Interface Structure
- lib/transport.ts
- plugin_socket_connect
- 9. Data models and state management
- recovery.rs
- remote/agents/OpenInEditorButton.tsx
- 3. Drop files and folders from the OS into the file explorer
- remote/agents/AgentTranscript.tsx
- editorCompletion.ts
- react
- State
- store.rs

## God Nodes (most connected - your core abstractions)
1. `usePluginRuntime()` - 79 edges
2. `AgentState` - 62 edges
3. `react` - 54 edges
4. `AgentManager` - 47 edges
5. `iso_now()` - 46 edges
6. `emit()` - 44 edges
7. `lucide-react` - 43 edges
8. `App()` - 43 edges
9. `dispatch()` - 35 edges
10. `Button()` - 35 edges

## Surprising Connections (you probably didn't know these)
- `Phase 1 - Desktop data plumbing` --references--> `upsertThread()`  [INFERRED]
  plans/agents-tab-projects-chats-and-open-in.md → src/lib/agents/store.ts
- `1. Update `AgentSidebar.tsx`` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Chat row actions` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Project actions` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-chats-projects-redesign.md → src/lib/dialog.ts
- `Trust dialog` --references--> `showArcDialog()`  [INFERRED]
  plans/agents-tab-projects-chats-and-open-in.md → src/lib/dialog.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Arc Desktop App Icon Family (5 sizes, same artwork)** — src_tauri_icons_128x128_arc_app_icon_128, src_tauri_icons_128x128_2x_arc_app_icon_256, src_tauri_icons_32x32_arc_app_icon_32, src_tauri_icons_64x64_arc_app_icon_64, src_tauri_icons_icon_arc_app_icon_master [EXTRACTED 1.00]
- **Arc Plugin Extension Pipeline** — arc_agent_kit_plugin_anatomy, arc_agent_kit_validation, plugin_api_namespaces, plugin_api_ui_contributions, agents_plugin_runtime [INFERRED 0.85]

## Communities (113 total, 7 thin omitted)

### Community 0 - "Plugin Runtime Core"
Cohesion: 0.02
Nodes (94): Phase 1: Types and language registration, ActivePlugin, arcMcpToken, authProviders, builtinIconLoaders, builtinManifestSources, builtinPluginSourceLoaders, configurationStore (+86 more)

### Community 1 - "Rust Backend Commands"
Cohesion: 0.03
Nodes (54): AllFeatures, APPIMAGE_ENV_REMOVE, APPIMAGE_PATH_LISTS, check_frame_headers(), compares_update_versions_semantically(), decode_url_path(), disable_damage_compositing(), FeatureIdentifier (+46 more)

### Community 2 - "App Shell and Editor"
Cohesion: 0.05
Nodes (52): prettier@^3.9.10, prettier, 2.2 Current render tree, AgentsWorkspace, App(), askDirtyChoice(), BuildWizard, collectGroupIds() (+44 more)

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
Cohesion: 0.14
Nodes (26): BuildWizard(), COLOR_LABELS, META, MODES, QuestionId, artifactPath(), BuilderTarget, emptyPluginAnswers() (+18 more)

### Community 7 - "Agent context usage"
Cohesion: 0.11
Nodes (18): Acceptance criteria, ACP, Agent context usage, Assumptions and unresolved decisions, Backend flow, Codex, Composer rendering, Frontend (+10 more)

### Community 8 - "remote/agents/AgentComposer.tsx"
Cohesion: 0.15
Nodes (23): lucide-react, react, AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), imageKey() (+15 more)

### Community 9 - "AppHandle"
Cohesion: 0.13
Nodes (21): decode_utf8_chunk(), decodes_split_utf8_across_chunks(), emit_terminal_output(), HiddenPathGrant, local_server_info(), LocalHttpServerState, LocalServerInfo, open_external_url() (+13 more)

### Community 10 - "Git and GitHub Commands"
Cohesion: 0.17
Nodes (28): describe_change(), git_command(), git_config_value(), git_output(), github_commit(), github_configure_identity(), github_create_branch(), github_create_repo() (+20 more)

### Community 11 - "SettingsPanel.tsx"
Cohesion: 0.07
Nodes (40): "Open in" split button, TerminalView, ThemeMaker, backgroundAlpha(), colorChannels(), isDark(), TerminalSession, TerminalSettings (+32 more)

### Community 12 - "RemotePanel.tsx"
Cohesion: 0.14
Nodes (14): @tauri-apps/plugin-clipboard-manager@^2.5.0, @tauri-apps/plugin-clipboard-manager, RemotePanel, WebPreview, normalizeUrl(), PreviewTab, Props, WebPreview() (+6 more)

### Community 13 - "Tauri App Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 14 - "Component catalog"
Cohesion: 0.08
Nodes (25): Arc design system, Badge, Button, Card, Checklist, Component catalog, Context menu, Deferred items (+17 more)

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
Cohesion: 0.12
Nodes (21): build_local_server_filter(), build_watch_filter(), FsEvent, is_watch_ignored(), list_catch_up_events(), map_fs_event(), PLUGIN_HTTP_COUNTER, PLUGIN_PROCESS_COUNTER (+13 more)

### Community 19 - "remote/mod.rs"
Cohesion: 0.06
Nodes (70): RemoteConfig, FORWARDED_EVENTS, start(), active_firewall(), address_rank(), allow_firewall(), base_url(), bootstrap() (+62 more)

### Community 20 - "App TS Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+10 more)

### Community 21 - "Arc Plugin API Reference"
Cohesion: 0.13
Nodes (18): App.tsx Monolith, Arc Desktop IDE, Live File Watcher, Graphify Knowledge Graph, Plugin Runtime (lib/pluginRuntime.ts), Tag-Driven Release Pipeline, Settings Module and AppSettings, Tauri Capability Scopes (+10 more)

### Community 22 - "gh_command"
Cohesion: 0.15
Nodes (15): Item, appimage_env(), appimage_env_edits(), clone_target(), editor_program(), external_command(), gh_command(), github_auth_status() (+7 more)

### Community 23 - "types.rs"
Cohesion: 0.16
Nodes (18): AgentApproval, AgentContextUsage, AgentItem, AgentModel, AgentModelRef, AgentOption, AgentProject, AgentProviderInstance (+10 more)

### Community 24 - "Node TS Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noUnusedLocals (+7 more)

### Community 25 - "manager.rs"
Cohesion: 0.05
Nodes (142): spawn(), spawn(), emit(), compose(), Handoff, iso_now(), new_id(), random_hex() (+134 more)

### Community 26 - "handle_local_request"
Cohesion: 0.09
Nodes (27): acquire_connection_slot(), allowed_local_host(), bounds_concurrent_server_connections(), ConnectionSlot, create_local_http_server(), directory_listing(), handle_local_request(), handle_plugin_http_connection() (+19 more)

### Community 27 - "opencode.rs"
Cohesion: 0.06
Nodes (57): base64(), civil_from_days(), encode_hex(), encodes_base64(), encodes_directory_paths(), formats_iso_timestamps(), iso_from_millis(), percent_encode_path() (+49 more)

### Community 28 - "Audit fix plan"
Cohesion: 0.06
Nodes (30): 1.1 Confine remote static assets, 1.2 Add session expiry, 1.3 Write private files atomically, 1.4 Limit pairing per client, 1.5 Restrict remote project paths, 1.6 Warn about plain HTTP on LAN, 2.1 Use semantic version comparison in the updater, 2.2 Sync transcript appends (+22 more)

### Community 29 - "now_millis"
Cohesion: 0.13
Nodes (20): copy_directory(), copy_import_directory(), destination_within_workspace(), import_destinations_skip_existing_names(), import_destinations_stay_inside_the_workspace(), import_name(), import_names_use_copy_suffixes(), import_skips_symlinks_and_special_files() (+12 more)

### Community 30 - "EditorPane"
Cohesion: 0.10
Nodes (25): Initialization and workers, Phase 2: Editor pane swap, Acceptance criteria, Assumptions, Current findings, Decisions, File changes, Goal (+17 more)

### Community 31 - "config.rs"
Cohesion: 0.15
Nodes (5): environment_id_survives_reload(), PRIVATE_FILE_COUNTER, temp_path(), write_private_file(), writes_config_with_private_permissions()

### Community 32 - "handoff.rs"
Cohesion: 0.19
Nodes (21): build(), build_with(), compact(), compacts_tool_output_to_preview(), compose_keeps_new_text_last_and_unchanged(), excludes_reasoning(), FIRST_MESSAGE_MAX_CHARS, HANDOFF_MAX_CHARS (+13 more)

### Community 33 - "themeCss"
Cohesion: 0.07
Nodes (33): Color tokens, Radius, control, motion, z-index, Space tokens, Token contract, Type tokens, Assumptions, Automated, Current findings (+25 more)

### Community 34 - "provider_process.rs"
Cohesion: 0.15
Nodes (17): accepts_supported_versions(), extracts_version_token_from_prefixed_output(), identifies_foreign_credentials(), is_foreign_credential(), login_shell_lookup(), MAX_MAJOR, MIN_VERSION, parse_listening_port() (+9 more)

### Community 35 - "Arc Remote Development Plan"
Cohesion: 0.12
Nodes (16): 10. Verification Plan, 11. Decisions Summary, 12. Open Questions, 2.1 T3 Code architecture, 2.2 Lessons that apply to Arc, 2. Reference Analysis: T3 Code, 4.1 Phase 1: local network with a pairing link, 4.2 Pairing and session flow (+8 more)

### Community 36 - "AgentStore"
Cohesion: 0.22
Nodes (10): now_millis(), AgentStore, appends_and_reads_transcript_records(), detects_user_items_in_transcripts(), keeps_store_under_its_root(), overwrites_an_index_without_predelete(), quarantines_a_corrupt_index(), temp_root() (+2 more)

### Community 37 - "3. Milestone 1B — OpenCode integration"
Cohesion: 0.08
Nodes (25): 0. Verification performed before planning, 1. Locked architecture, 3.2 Backend changes, 3.3 Data structures, 3.4 Frontend changes, 3.5 Reused Arc functionality, 3.6 Dependencies, 3.7 Tests (+17 more)

### Community 38 - "check-ui.mjs"
Cohesion: 0.11
Nodes (14): actual, baselinePath, componentsHex, counts, failures, files, hexScopeAllowlist, root (+6 more)

### Community 39 - "codex.rs"
Cohesion: 0.20
Nodes (3): CodexClient, REQUEST_TIMEOUT, SpawnedCodex

### Community 40 - "1. Current Architecture"
Cohesion: 0.33
Nodes (7): 1.1 Process and state ownership, 1.3 How the Agents workspace works, 1.4 Existing network and HTTP code, 1.5 What can be reused without restructuring, 1.6 What needs structural work, 1. Current Architecture, subscribeAgents()

### Community 41 - "PluginPanel.tsx"
Cohesion: 0.17
Nodes (12): UI changes, PluginPanel, PluginDocs, PluginIcon(), PluginPanel(), fetchPluginIcon(), MarketplaceEntry, MarketplaceIndex (+4 more)

### Community 42 - "Tauri Capability Scope"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 43 - "NPM Scripts"
Cohesion: 0.25
Nodes (8): scripts, build, build:remote, check:ui, dev, preview, tauri, test

### Community 44 - "Arc Plugin Marketplace Plan"
Cohesion: 0.15
Nodes (12): Arc Plugin Marketplace Plan, Chosen design (v1), Files touched in this repo, Goal, Open questions, Out of scope for v1, Phases, Registry repo tooling (+4 more)

### Community 45 - "Arc App Icons"
Cohesion: 0.40
Nodes (5): Arc App Icon 128x128@2x (256px), Arc App Icon 128x128, Arc App Icon 32x32, Arc App Icon 64x64, Arc App Icon Master (icon.png)

### Community 47 - "Rust Entry and Migration"
Cohesion: 0.83
Nodes (3): app_data_root(), main(), migrate_app_data()

### Community 49 - "AuthStore"
Cohesion: 0.11
Nodes (24): ALL_SCOPES, AuthStore, constant_time_eq(), csrf_for(), distinguishes_expired_and_live_sessions(), hash_token(), hashes_tokens_and_derives_csrf(), is_expired() (+16 more)

### Community 51 - "Arc Tailscale Remote Access and Mobile Plan"
Cohesion: 0.06
Nodes (35): 10. Recommendation, 1. Why this fits Arc, 2.1 Remote server, 2.2 Remote web client, 2.3 Native app, 2.4 Gaps, 2. Current state, 3.1 Route model (+27 more)

### Community 52 - "2. Existing Arc Editor architecture"
Cohesion: 0.29
Nodes (7): 2.1 Stack and repository shape, 2.3 Backend commands relevant to agents, 2.4 Security posture, 2.5 Existing agent support, 2.6 Extension points and limits, 2. Existing Arc Editor architecture, agentCommand()

### Community 53 - "showArcDialog"
Cohesion: 0.08
Nodes (25): 1. Update `AgentSidebar.tsx`, 2. Update `AgentsWorkspace.tsx`, 3. Update `AgentsWorkspace.css`, 4. Desktop-specific decisions, Accessibility, Add project, Agents Chats and Projects Redesign, Archived section (+17 more)

### Community 54 - "FileBrowser.tsx"
Cohesion: 0.14
Nodes (21): ARCHIVE_EXTENSIONS, CODE_EXTENSIONS, CodeView(), downloadBlob(), Entry, extensionOf(), fetchFile(), FileBrowser() (+13 more)

### Community 58 - "server.rs"
Cohesion: 0.09
Nodes (39): access(), allows_detected_magic_dns(), allows_tailnet_ip(), APP_ORIGINS, AppState, authorize(), bad_request(), bearer_token() (+31 more)

### Community 59 - "lucide-react"
Cohesion: 0.11
Nodes (34): Dialog, Acceptance Criteria, Reference Sources, Current state (verified), Dialog theming fix, Goal, Phase 2: Primitives (3–4 days), react-dom (+26 more)

### Community 60 - "Web View Panel Research"
Cohesion: 0.06
Nodes (31): API, Comparison, Current Arc architecture, Effort, Effort, Files and changes, Frame-block detection, How it works (+23 more)

### Community 61 - "Should fix"
Cohesion: 0.07
Nodes (26): 10. A failed thread save leaves an orphan worktree, 11. Plugin import deletes the old plugin before writing the new one, 12. Save temp file names can collide, 13. Disabled AI providers still start, 14. Live-reload fallback silently stops noticing files after 20,000 entries, 15. Dead settings remain in the settings schema, 16. Two URL path encoders do the same job, 17. About 105 lines of dead CSS (+18 more)

### Community 62 - "Arc Plugin API Reference"
Cohesion: 0.20
Nodes (12): Arc Plugin API Reference, Shared CodeMirror Modules, Plugin App Events, Languages and Diagnostics Providers, plugin api.localServer, MCP Bridge (api.mcp), Plugin API Namespaces, Plugin Secrets (OS Keyring) (+4 more)

### Community 63 - "Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen"
Cohesion: 0.07
Nodes (29): Acceptance criteria, Add project menu and GitHub clone, Agents Tab: Nested Projects, Open In, Clone from GitHub, Dialog Theme, Fullscreen, Assumptions, Confirmed decisions, Data and API changes, Frontend API additions, Implementation phases (+21 more)

### Community 64 - "fs.rs"
Cohesion: 0.19
Nodes (16): Entry, FileMeta, IGNORED_NAMES, is_image(), list(), lists_without_hidden_or_ignored_entries(), MAX_IMAGE_BYTES, MAX_TEXT_BYTES (+8 more)

### Community 65 - "devDependencies"
Cohesion: 0.20
Nodes (10): devDependencies, @tauri-apps/cli@^2.8.4, @types/react@^19.0.10, @types/react-dom@^19.0.4, typescript@~5.7.2, vitest@^5.1.2, @tauri-apps/cli, @types/react (+2 more)

### Community 66 - "package.json"
Cohesion: 0.10
Nodes (24): dependencies, jszip@^3.10.2, lucide-react@^0.468.0, qrcode.react@^4.2.0, react@^19.0.0, react-dom@^19.0.0, react-icons@^5.7.0, remark-gfm@^4.0.1 (+16 more)

### Community 67 - "GithubPanel.tsx"
Cohesion: 0.08
Nodes (30): @tauri-apps/api, GithubCloneDialog(), GithubChange, githubFailedWorkspaces, githubLoadedWorkspaces, GithubPanel(), githubPendingLoads, GithubStatus (+22 more)

### Community 68 - "store.ts"
Cohesion: 0.11
Nodes (43): Current project findings, Data model, Types, 3.1 Files, agentsApi, AgentsEventHandlers, AgentsState, fail() (+35 more)

### Community 69 - "acp.rs"
Cohesion: 0.17
Nodes (5): AcpClient, INITIALIZE_TIMEOUT, REQUEST_TIMEOUT, response_result(), SpawnedAcp

### Community 70 - "lucide-react"
Cohesion: 0.38
Nodes (10): react-markdown@^10.1.0, react-markdown, remark-gfm, AgentMarkdown(), ALLOWED_HOSTS, copyText(), isAllowedExternalHref(), isBlockedHref() (+2 more)

### Community 71 - "3. Proposed Architecture"
Cohesion: 0.20
Nodes (10): 3.10 Multiple clients, 3.11 Performance and resource use, 3.1 Core decision: embed an authenticated HTTP + WebSocket server in the Tauri Rust backend, 3.2 Transport split, 3.3 Backend module layout, 3.4 Remote frontend build, 3.6 Reusing Tauri command bodies, 3.8 Agent event forwarding (+2 more)

### Community 72 - "Replace CodeMirror 6 with Monaco"
Cohesion: 0.09
Nodes (28): Architecture, Assumptions and open decisions, Current state, Editor instance and models, Editor options from settings, Feature parity matrix, Goal, Language setup (+20 more)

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

### Community 80 - "Target plugin API"
Cohesion: 0.18
Nodes (11): Completion items, Decorations, Diagnostics, Folding providers, Language registration, Location and edit results, Monaco access, Semantic tokens (+3 more)

### Community 81 - "7. Security"
Cohesion: 0.22
Nodes (9): 7.1 Threat model, 7.2 Network exposure, 7.3 Authentication and authorization, 7.4 File access, 7.5 WebSocket, 7.6 Agent-specific risks, 7.7 Audit and recovery, 7.8 Residual risks to document (+1 more)

### Community 82 - "SettingsPanel.tsx"
Cohesion: 0.06
Nodes (41): SettingsPanel, editorFonts, fontAvailability, FontFamilySetting(), fontNameFromStack(), FontOption, fontStackFromName(), genericFonts (+33 more)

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

### Community 87 - "Button"
Cohesion: 0.18
Nodes (15): AgentApprovalCard(), AgentQuestionCard(), AgentStatusDot(), LABELS, AgentTranscript(), CopyButton(), formatValue(), ToolItem() (+7 more)

### Community 88 - "13. Testing strategy"
Cohesion: 0.29
Nodes (7): 13.1 Rust, 13.2 Frontend, 13.3 Provider contract tests, 13.4 Security tests, 13.5 Performance tests, 13.6 Platform matrix, 13. Testing strategy

### Community 89 - "monaco.ts"
Cohesion: 0.11
Nodes (17): Implementation phases, Phase 0: Compatibility spike (0.5-1 day), Phase 1: Foundation modules, Phase 3: Parity features, Phase 4: Themes and CSS, Phase 5: Plugin API v2, Phase 6: Remote viewer, Phase 7: Optional upgrades (+9 more)

### Community 90 - "5. Skills and MCP compatibility"
Cohesion: 0.29
Nodes (7): 5.1 Definitions, 5.2 T3 Code behavior, 5.3 Arc behavior, 5.4 Compatibility matrix, 5.5 Recommendations, 5.6 Unresolved questions, 5. Skills and MCP compatibility

### Community 91 - "vite"
Cohesion: 0.33
Nodes (4): @vitejs/plugin-react@^4.4.1, vite@^6.1.0, vite, @vitejs/plugin-react

### Community 92 - "TerminalBuffer"
Cohesion: 0.18
Nodes (3): BufferedChunk, BufferedOutput, TerminalBuffer

### Community 93 - "10. Security and performance considerations"
Cohesion: 0.40
Nodes (5): 10.1 Threat model, 10.2 Security rules, 10.3 Performance budget, 10.4 Performance risks, 10. Security and performance considerations

### Community 94 - "emitMcpEvent"
Cohesion: 0.17
Nodes (16): connectMcp(), createMcpHttpClient(), createMcpStdioClient(), disconnectMcp(), emitMcpEvent(), ensureArcMcpServer(), ensurePluginProcessBus(), exposeMcp() (+8 more)

### Community 95 - "4. Provider integration comparison"
Cohesion: 0.40
Nodes (5): 4.1 Integration shapes, 4.2 Comparison, 4.3 Provider strategy recommendation, 4.4 Provider compatibility traps, 4. Provider integration comparison

### Community 96 - "12. Implementation roadmap"
Cohesion: 0.33
Nodes (6): 12. Implementation roadmap, Do not build in v1, Phase 0 — optional spike (1–3 days), Phase 1 — OpenCode MVP (2–3 weeks), Phase 2 — Codex + review workflow (2–3 weeks), Phase 3 — Claude/ACP + isolation (3–4 weeks)

### Community 97 - "channel-pointer"
Cohesion: 0.50
Nodes (4): if, needs, runs-on, channel-pointer

### Community 98 - "14. Sources and references"
Cohesion: 0.40
Nodes (5): 14. Sources and references, Arc source, Evidence quality note, Official documentation, T3 Code source and docs

### Community 99 - "agent/events.rs"
Cohesion: 0.15
Nodes (9): APPROVAL_REQUESTED, APPROVAL_RESOLVED, ITEM_UPDATED, NOTICE, PROVIDER_STATUS, QUESTION_REQUESTED, QUESTION_RESOLVED, RUN_UPDATED (+1 more)

### Community 101 - "5. Remote Interface Structure"
Cohesion: 0.40
Nodes (5): 5.1 Top-level navigation, 5.2 Files area, 5.3 Agents area, 5.4 Separation of project contexts, 5. Remote Interface Structure

### Community 102 - "lib/transport.ts"
Cohesion: 0.29
Nodes (9): 3.5 Shared frontend transport abstraction, Frontend, invoke(), listen(), tauriTransport(), Transport, transport(), ConnectionStatus (+1 more)

### Community 103 - "plugin_socket_connect"
Cohesion: 0.27
Nodes (8): plugin_socket_close(), plugin_socket_connect(), plugin_socket_write(), PluginSocketConnection, Pipe, Tcp, Unix, PluginSocketState

### Community 104 - "9. Data models and state management"
Cohesion: 0.33
Nodes (6): 9.1 Core types, 9.2 Persistence, 9.3 Frontend state, 9.4 Settings additions, 9.5 Data ownership, 9. Data models and state management

### Community 105 - "recovery.rs"
Cohesion: 0.38
Nodes (5): ACTIVE_RUN_STATES, repair_thread(), repairs_interrupted_runs_and_pending_approvals(), run(), thread()

### Community 106 - "remote/agents/OpenInEditorButton.tsx"
Cohesion: 0.38
Nodes (5): COLORS, EditorIcon(), PATHS, LABELS, OpenInEditorButton()

### Community 107 - "3. Drop files and folders from the OS into the file explorer"
Cohesion: 0.07
Nodes (27): 1. Immediate autocomplete and Enter-to-accept in HTML, 2. Web preview white lines while scrolling, 3. Drop files and folders from the OS into the file explorer, 4. CSS color swatch and picker, Assumptions, Backend, Current state, Diagnosis before code (+19 more)

### Community 108 - "remote/agents/AgentTranscript.tsx"
Cohesion: 0.70
Nodes (4): AgentTranscript(), CopyButton(), formatValue(), ToolItem()

### Community 110 - "editorCompletion.ts"
Cohesion: 0.14
Nodes (17): ArcCompletionItem, ArcCompletionKind, completionRange(), DocumentTemplate, documentTemplateFor(), htmlTagCompletionAllowed(), htmlTagCompletionItems(), htmlTags (+9 more)

### Community 113 - "react"
Cohesion: 0.16
Nodes (20): AgentBranchPicker(), BranchStatus, AgentComposer(), Attachment, fileName(), formatCompactTokens(), imageKey(), newAttachmentId() (+12 more)

### Community 115 - "State"
Cohesion: 0.07
Nodes (27): PendingUpdate, plugin_http_respond(), plugin_http_server_stop(), plugin_process_close_stdin(), plugin_process_spawn(), plugin_process_stop(), plugin_process_write(), PluginHttpServerState (+19 more)

### Community 119 - "store.rs"
Cohesion: 0.11
Nodes (12): AgentRecord, Approval, ApprovalResolved, ItemPatch, Question, QuestionResolved, Run, INDEX_VERSION (+4 more)

## Knowledge Gaps
- **27 isolated node(s):** `arc`, `Disconnected`, `Run`, `ItemPatch`, `Approval` (+22 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 980 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `requestWorkspaceAccess()` connect `2. Milestone 1A — Foundation` to `App Shell and Editor`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `usePluginRuntime()` (e.g. with `pluginCodeActions()` and `pluginConditionMatches()`) actually correct?**
  _`usePluginRuntime()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `arc`, `Disconnected`, `Run` to the rest of the system?**
  _27 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Plugin Runtime Core` be split into smaller, more focused modules?**
  _Cohesion score 0.02463605823068309 - nodes in this community are weakly interconnected._
- **Why does `AI Workspace Research: Multi-Agent Project Management for Arc Editor` connect `AI Workspace Research: Multi-Agent Project Management for Arc Editor` to `12. Implementation roadmap`, `14. Sources and references`, `9. Data models and state management`, `7. Recommended UI/UX`, `3. T3 Code architecture analysis`, `2. Existing Arc Editor architecture`, `6. Project and conversation management`, `8. Recommended technical architecture`, `13. Testing strategy`, `5. Skills and MCP compatibility`, `10. Security and performance considerations`, `4. Provider integration comparison`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `Rust Backend Commands` be split into smaller, more focused modules?**
  _Cohesion score 0.02969187675070028 - nodes in this community are weakly interconnected._
- **Why does `Arc Remote Development Plan` connect `Arc Remote Development Plan` to `5. Remote Interface Structure`, `3. Proposed Architecture`, `1. Current Architecture`, `7. Security`, `6. Agent Integration Details`, `8. Implementation Roadmap`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._