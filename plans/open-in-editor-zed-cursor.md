---
status: approved
---

# Fix Open in Zed and Cursor on Linux

## Goal

Make "Open in Zed" and "Open in Cursor" work like "Open in VS Code" on Linux. On this machine Zed is installed from the Arch `zed` package, whose editor binary is `/usr/bin/zeditor`, and Cursor is not found as `cursor`.

## Scope

In scope:

- `src-tauri/src/lib.rs`: `editor_program` and `open_project_in_editor`.
- Any existing test referencing `editor_program` (e.g. `src-tauri/src/github.rs` unit test) updated to the new resolver.
- Resolve executable candidates through the existing toolpath/PATH lookup (`tool_path()`, existing executable finder) instead of assuming one binary name.

Non-goals:

- No frontend changes unless error text needs clarification; the `OpenInEditor` union already includes `zed` and `cursor`.
- No install logic for editors.
- No new Tauri commands.
- Not the composer, plugin toolbar, or run/debug work.

## Current findings

- `editor_program(editor)` in `src-tauri/src/lib.rs` maps:
  - `vscode` -> `("code", "VS Code")`
  - `cursor` -> `("cursor", "Cursor")`
  - `zed` -> `("zed", "Zed")`
- `open_project_in_editor` spawns that program with the folder path via `external_command` (PATH from `crate::toolpath::tool_path()`).
- On this machine: `which zed` fails; `/usr/bin/zeditor` exists (Arch `zed` package). `which cursor` fails; `cursor-cli` package provides `/usr/bin/cursor-agent` (agent CLI, not the editor).
- `open_project_in_editor` returns `"{label} is not installed on this computer."` on spawn failure, which is misleading when the binary name is wrong.
- An `arc` selection never reaches this command (handled in `AgentsWorkspace.openInEditorPath`).

## Proposed design

1. Replace the single program name with candidate lists per editor:
   - `vscode`: `["code"]`
   - `cursor`: `["cursor", "cursor-editor"]` plus common install locations if needed (e.g. `~/.local/bin/cursor`, AppImage launcher names) — only real candidates, check this machine first.
   - `zed`: `["zed", "zeditor"]`
2. Resolve each candidate by searching the same PATH/toolpath directories used by `external_command` before spawning. On this machine `zeditor` resolves for Zed. Keep using the resolved program for the spawn.
3. If no candidate resolves, return a clear error naming what was tried, e.g. `Zed is not installed (looked for zed, zeditor).` Do not claim failure from spawn only.
4. Keep the existing directory validation and child-reaping `thread::spawn(wait)` behavior.
5. If Cursor on Linux commonly installs as a `.desktop` launcher or AppImage with a desktop entry (`Exec=`), optionally fall back to reading the desktop entry / `gtk-launch` only if direct candidates fail; keep it minimal and documented. Do not add a dependency for this.

## Phases

1. Investigate actual binary/launcher names for Cursor and Zed on Linux (this machine's `/usr/bin/zeditor`, check for any Cursor install or `cursor` desktop entry).
2. Implement candidate resolution in `lib.rs` and update the existing Rust unit test(s).
3. Run Rust checks (`cargo test` targeted or via `npm run verify -- --rust` if available per repo scripts).

## Acceptance criteria

- "Open in Zed" launches `/usr/bin/zeditor <folder>` on this machine.
- "Open in Cursor" launches the Cursor editor when installed under any supported binary/launcher name.
- "Open in VS Code" and "Open in Arc" behavior unchanged.
- Missing editor returns a clear error; no zombie process left running.
- Rust unit test covers mapping/candidates without requiring editors installed.

## Risks and edge cases

- `cursor-agent` is not the editor; must not be chosen as `cursor`.
- Flatpak installs expose wrapper binaries in `/var/lib/flatpak/exports/bin`; that directory is already in PATH here, so checking PATH covers it if resolved before spawn.
- If a candidate exists but is not executable, resolver must skip it.

## Verification

- Rust unit tests for resolver/candidates.
- Manual shell check: launch via the resolved binary with a temp folder if an editor is installed.
