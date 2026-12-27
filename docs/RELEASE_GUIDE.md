# Release guide

How Arc is released. Source of truth: `.github/workflows/release.yml`. Keep this file in sync with it.

## Project release configuration

- Product: Arc (`arc-ide`), identifier `dev.arc.ide`, repository `TibeDev/arc-editor`.
- Versioning: semantic versions. Nightly pre-releases use a hyphenated date suffix (`-nightly.YYYYMMDD`), not a build counter.
- The version must match in three files: `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`. The workflow fails the tag otherwise. Keep `package-lock.json`, the `arc` entry in `src-tauri/Cargo.lock`, and the version in `AGENTS.md` in sync too.
- Development happens on `dev-branch`. Releases are cut by merging `dev-branch` into a release branch.
- Release trigger: pushing a tag matching `v*.*.*`. Nothing else starts a release.
- Updater channels: Stable reads `releases/latest`; Nightly reads the `nightly` release's `latest.json`. The workflow also refreshes the legacy `beta` release's `latest.json` so existing `-beta.N` installs can update to nightly.

## Supported release types

| Type | Version | Tag | Branch (tag commit must be on it) | GitHub pre-release | Extra |
| --- | --- | --- | --- | --- | --- |
| Stable | `X.Y.Z` | `vX.Y.Z` | `main` | No | Becomes "Latest"; Stable updater channel |
| Nightly | `X.Y.Z-nightly.YYYYMMDD` | `vX.Y.Z-nightly.YYYYMMDD` | `pre-release` | Yes | Workflow also uploads `latest.json` to the `nightly` release and the legacy `beta` release |

The workflow treats any tag containing `-` as a pre-release on `pre-release`. Nightly releases use the publication date as `YYYYMMDD` (one nightly per date); other suffixes (alpha, rc) are not established conventions.

Workflow: **Build and publish release** (`.github/workflows/release.yml`). Jobs:

1. `build` (Linux deb/rpm/AppImage, Windows msi/nsis, macOS universal dmg; nightlies build a reduced bundle set). It checks the tag commit is an ancestor of the branch and that versions match, then `tauri-action` creates and publishes the GitHub release named `Arc <tag>` with generated release notes.
2. `strip-signatures` deletes `.sig` assets from the release.
3. Nightly only: updates the `nightly` release pointer and the legacy `beta` release pointer.

Pushing the tag is sufficient: the workflow publishes the release. Do not create the release manually.

## Release procedure

Start from a clean working tree with `dev-branch` pushed.

### Stable (`vX.Y.Z`)

```sh
git fetch origin --tags
git checkout main && git pull --ff-only origin main
git merge --no-ff origin/dev-branch -m "chore(release): merge dev-branch for vX.Y.Z"
# bump version to X.Y.Z in package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, and AGENTS.md
npm run build
git commit -am "chore(release): vX.Y.Z"
git push origin main
git tag vX.Y.Z && git push origin vX.Y.Z
```

### Nightly (`vX.Y.Z-nightly.YYYYMMDD`)

```sh
git fetch origin --tags
git checkout pre-release && git pull --ff-only origin pre-release
git merge --no-ff origin/dev-branch -m "chore(release): merge dev-branch into pre-release"
# bump version to X.Y.Z-nightly.YYYYMMDD in package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock, and AGENTS.md
npm run build
git commit -am "chore(release): vX.Y.Z-nightly.YYYYMMDD"
git push origin pre-release
git tag vX.Y.Z-nightly.YYYYMMDD && git push origin vX.Y.Z-nightly.YYYYMMDD
```

Afterwards, merge the release branch back into `dev-branch` so the version bump and any release-branch fixes are not lost.

## Verification

```sh
gh run list --workflow release.yml --limit 3      # run for the tag
gh run watch <run-id>                             # must conclude success
git ls-remote --tags origin vX.Y.Z                # tag exists remotely
gh release view vX.Y.Z --json tagName,isPrerelease,assets
```

- Stable: `isPrerelease` false and shown as Latest. Nightly: `isPrerelease` true and `gh release view nightly` lists a fresh `latest.json`; the legacy `beta` release carries the same manifest.
- Assets: installers for Linux, Windows, and macOS plus `latest.json`; no `.sig` files.

## Unknowns

- Required secrets (signing keys) live in the repository settings and are not documented here.
