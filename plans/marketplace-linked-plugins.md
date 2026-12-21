---
status: in-progress
updated: 2026-12-22
---

# Marketplace plugins linked to external repositories

## Goal

- Third-party plugins live in their authors' repositories, not as copied files in `TibeDev/arc-marketplace`.
- Arc-authored plugins and themes stay checked into `TibeDev/arc-marketplace`.
- The marketplace registry still records every file's size and SHA-256, and Arc still verifies both before installing.
- Updates remain reviewed pull requests in the marketplace repository that bump the pinned upstream commit.

## Scope and non-goals

In scope:

- A v2 registry entry with an explicit source: the marketplace repository or a pinned GitHub commit and subdirectory.
- `scripts/build-registry.mjs` in `TibeDev/arc-marketplace` reading external plugin pointer files and building entries from the pinned upstream commit.
- Arc client support for v1 and v2 registries, with downloads from the entry's source.
- Migrating `arc-nife` out of the marketplace repository to `DauphinDM/arc-nife`.
- Updating marketplace docs, `PLUGIN_API.md`, and tests.

Non-goals:

- Automatic tracking of upstream branches, tags, or releases. Updates go through a marketplace pull request.
- Installing directly from an arbitrary repository URL entered in Arc.
- Moving third-party themes out of the marketplace repository. The source format leaves room for them later.
- Changing the plugin file format, plugin API, install consent dialog, or plugin panel layout.

## Findings

Verified 2026-12-22.

- `TibeDev/arc-marketplace/registry.json` is schema v1. Every entry has `path: "plugins/<id>"` or `themes/<id>` and a `files` list of size and SHA-256.
- `TibeDev/arc-marketplace/scripts/build-registry.mjs` only scans local folders under `plugins/` and `themes/`. It copies no files itself, but the repository holds full copies such as `plugins/arc-nife/` with `plugin.json`, `main.js`, and `icon.png`.
- `plugins/arc-nife/plugin.json` names author `DauphinDM` and repository `https://github.com/DauphinDM/arc-nife`. Its upstream repository puts the installable files under `plugin/` (`plugin/plugin.json`, `plugin/main.js`, `plugin/icon.png`).
- Other current entries (`arc-assistant`, `arc-ide-mcp`, `live-server`, `media-controls`) are Arc-made or have no external repository named. `discord` has no author or repository in `plugin.json`; its ownership needs checking before deciding whether it stays inline.
- `vdb-ide/src/lib/marketplace.ts` validates schema v1, rejects any other `schemaVersion`, requires `path` to equal `<type>s/<id>`, and downloads each file from `raw.githubusercontent.com/TibeDev/arc-marketplace/main/<entry.path>/<file.path>`. `fetchPluginFiles`, `fetchThemeSwatches`, and `fetchPluginIcon` all go through `fetchVerifiedFile`, which checks byte size and SHA-256.
- `vdb-ide/src/lib/marketplace.ts` caches the index under `arc.marketplace.index`.
- `vdb-ide/src/lib/pluginRuntime.ts` installs marketplace plugins from `fetchPluginFiles(entry)` and checks that `plugin.json` matches `entry.version`.
- `vdb-ide/src/components/PluginPanel.tsx` already shows a repository button when `entry.repository` starts with `https://github.com/`.
- `vdb-ide/src/components/PluginPanel.tsx` filters marketplace entries against built-in plugin IDs, so moving files does not affect filtering.

## Decisions

1. **Pin upstream commits and keep file checksums.** A pointer records `owner/repo`, a full 40-character commit SHA, and an optional subdirectory path. Tags and branches are rejected because they move. The registry still stores each file's size and SHA-256, so a moved or tampered upstream file fails before install. Rejected: fetching the repository's current default branch at install time; it cannot be reviewed or verified against fixed bytes.
2. **Updates stay pull-request based.** To release an upstream change, a contributor updates `ref` in the pointer file, runs the registry build, and opens a pull request. Rejected: automatic update tracking; plugins are unsandboxed and the marketplace reviews plugin code.
3. **Use pointer folders inside the existing plugin tree.** An external plugin is `plugins/<id>/source.json` and nothing else in that folder. Inline plugins keep `plugins/<id>/plugin.json`, `main.js`, and assets. The folder ID convention, duplicate-ID checks, and review diff stay familiar.
4. **Registry schema v2 has an explicit `source` object.** Inline entries get `{ "kind": "marketplace", "path": "plugins/<id>" }` or `{ "kind": "marketplace", "path": "themes/<id>" }`. External plugin entries get `{ "kind": "github", "repository": "owner/repo", "ref": "<40-hex>", "path": "<subdir>" }`, omitting `path` when the files sit at the repository root. The entry-level `path` is removed in v2. The client adapts v1 entries to the marketplace source internally.
5. **The client accepts v1 and v2.** The Arc change can ship before the marketplace switches registries. A v2 client reads the current v1 registry; v2 entries require a valid source. Old Arc builds will reject the v2 registry and fall back to their cached v1 index. Bump the client cache key so a cached v1 index does not survive alongside v2 entries.
6. **Only the marketplace build script contacts GitHub for registry generation; Arc downloads only from fixed raw URLs.** For external entries the client builds `https://raw.githubusercontent.com/<owner>/<repo>/<commit>/<subdir>/<file>` from validated fields. Repository names and subdirectories are path-safe, and every segment is URL-encoded. No user-entered download URL is accepted.
7. **The build script fetches a commit tarball without adding a dependency.** It reads a GitHub codeload archive for the pinned commit, rejects symlinks, absolute paths, traversal, oversized entries, and anything outside the chosen subdirectory, then applies the existing manifest, icon, file-count, file-size, and total-size validation. The archive download is bounded before extraction.
8. **External entries take their displayed repository link from the pointer.** For `kind: "github"`, the generated registry entry sets `repository` to `https://github.com/<owner>/<repo>` so the existing panel button opens the actual source repository. Inline entries keep the manifest's `repository`.

## Phases

1. **Add v2 registry support to the Arc client.**
   - Change `src/lib/marketplace.ts` types and validation to accept v1 and v2 and normalize both to an explicit `source`.
   - Build raw file URLs from `source` for downloads, icons, and theme swatches while keeping size and SHA-256 checks unchanged.
   - Bump the marketplace cache key and extend `src/lib/marketplace.test.ts` with v1 compatibility, v2 inline and GitHub entries, URL construction, and rejection of mutable refs, unsafe paths, unknown sources, and non-GitHub repositories.
   - Done when unit tests cover v1 and v2 and the current v1 registry installs unchanged.

2. **Teach the marketplace builder external pointers.**
   - Add `source.json` validation and mixed-folder rejection to `scripts/build-registry.mjs`.
   - Fetch pinned commit archives, extract only the selected subdirectory with bounded validation, validate the upstream manifest, and emit v2 entries with a `source` for both inline and external plugins/themes.
   - Keep tests independent of the network with an injectable archive fetcher; cover marker-only folders, missing pointers, commit SHA validation, extraction safety, and generated entries.
   - Regenerate `registry.json` as schema v2 with all current inline plugins.
   - Done when `node scripts/build-registry.mjs --check` and the marketplace tests pass with the regenerated registry.

3. **Migrate `arc-nife` to its upstream repository.**
   - Choose the current `DauphinDM/arc-nife` commit whose `plugin/` directory matches the reviewed plugin, write `plugins/arc-nife/source.json` with `repository`, `ref`, and `path: "plugin"`, and delete the copied plugin files.
   - Regenerate `registry.json`; the entry keeps its files and checksums but its source points to `DauphinDM/arc-nife` at the pinned commit.
   - Audit whether `discord` is third-party; migrate it the same way only if its author confirms an external repository. Leave Arc-authored entries inline.
   - Done when the v2 registry builds, `arc-nife` installs and updates through Arc from the external source, and the marketplace repository no longer contains its copied files.

4. **Update documentation and run final verification.**
   - Update `TibeDev/arc-marketplace` `README.md` and `CONTRIBUTING.md` with the pointer format, update flow, pinned-commit rule, and external plugin ownership.
   - Update the marketplace paragraph in `vdb-ide/PLUGIN_API.md` to describe v2 entries and `source`.
   - Run the verification below.
   - Done when both repositories' checks pass and docs match the implemented schema.

## Verification

- In `vdb-ide`: `npm run verify`.
- In `arc-marketplace`: `node scripts/build-registry.mjs --check` and `node --test scripts/build-registry.test.mjs tests/*.test.mjs`.
- Manual check in Arc: install `arc-nife` from the marketplace and confirm files download from `raw.githubusercontent.com/DauphinDM/arc-nife/<pinned commit>/plugin/`.
- Manual check in Arc: bump the pinned commit in a local registry fixture and confirm the update prompt, version replacement, and preserved enabled state.
- Negative check: change a file's SHA-256 in a fixture registry and confirm Arc refuses the install with a checksum mismatch.

## Outcome
