# Git Graph for OpenIDEA

A Sourcetree and VS Code Git Graph style commit graph for [OpenIDEA](https://github.com/l0ng-ai/openidea), docked in the bottom panel.

![Git Graph in the bottom panel](docs/screenshot.png)

## What it does

- **Commit graph** - high-contrast branch lanes (WCAG AA on dark surfaces), merge and HEAD markers, topological or date ordering, and a commit limit you choose.
- **Repository sidebar** - Working Copy, History, branches with `upstream` state (`↑2`, `↓1`, `↑3 ↓1`, `×` for a deleted upstream), remotes, tags and stashes, each collapsible.
- **Working Copy view** - conflicted, staged and unstaged files, per-file stage/unstage/discard, stage all, commit, amend, `--no-verify`, commit-and-push, and stashing.
- **Commit details** - full message, parents, changed files with additions and deletions. Double-click a file (or select it and press `Enter`) to open its change against the previous revision in the IDE's own diff viewer.
- **Two-commit comparison** - `Ctrl/Cmd`-click two commits to see what changed between them, file by file.
- **Git actions from the context menu** - checkout, branch, tag, merge, rebase, cherry-pick, revert, reset, push/fetch/pull, stash apply/pop/drop/branch, rename and delete branches, delete remote branches, delete and push tags.
- **Keyboard** - `↑`/`↓` (or `k`/`j`) move through commits, `/` focuses search, `R` refreshes, `Esc` clears.
- **English and Korean UI**, switchable from the toolbar or following the IDE locale.

## Install

1. Download `gimso2x.git-graph-<version>.oiplugin` from [Releases](https://github.com/gimso2x/openidea-git-graph/releases).
2. In OpenIDEA, open **Settings > Plugins**, open the gear menu, and choose **Install Plugin from Package File...**.
3. Review the permissions it asks for and confirm. The Git Graph tab appears in the bottom panel.

Requires OpenIDEA 1.19 or newer (`engines.openidea = "^1.19"`).

## Permissions

| Capability | Why |
| --- | --- |
| `project.read` | Finds the open project root so Git runs in the right directory. |
| `events` | Listens for VCS changes and refreshes the graph when the repository changes. |
| `process:git` | Runs `git log`, `branch`, `status`, `diff` and the Git actions you trigger from the UI (checkout, merge, rebase, push, reset, ...). Nothing else is executed. |
| `clipboard` (optional) | Copies commit hashes, messages and paths when you ask from the context menu. |

No network access. The plugin never contacts a remote except through the `git` you run yourself (`fetch`, `pull`, `push`).

## Build from source

You need Rust with the `wasm32-wasip2` target and the `openidea-plugin` tool from an OpenIDEA release.

```sh
rustup target add wasm32-wasip2
cargo build --release --target wasm32-wasip2
cp target/wasm32-wasip2/release/openidea_plugin_git_graph.wasm dist/plugin.wasm
openidea-plugin check
openidea-plugin link .          # loads this folder without packaging it
```

After `link`, use **Settings > Plugins > Reload** in OpenIDEA to pick up a new build.

The web view in `web/` has no build step: `index.html`, `styles.css`, `i18n.js`, `graph.js` and `app.js` load as they are.

### Tests

```sh
cargo test                       # manifest parsing, refs, commits, diffs, status, stashes
node --check web/app.js && node --check web/graph.js && node --check web/i18n.js
node scripts/check-graph.cjs     # lane layout: no two lanes share a column
```

## Layout

| Path | What |
| --- | --- |
| `plugin.toml` | Manifest: the bottom-panel view, commands, capabilities. |
| `src/lib.rs` | The WASM component: Git process calls, parsing, view messages. |
| `web/index.html` | The view markup, with `data-i18n` keys. |
| `web/styles.css` | Theme-token driven styles, including the narrow-sidebar layout. |
| `web/i18n.js` | English and Korean catalogs. |
| `web/graph.js` | Lane assignment and SVG rendering. |
| `web/app.js` | State, rendering, context menus, modals, Git actions. |
| `locales/ko.json` | Korean text for the manifest strings. |
| `icons/` | Sidebar icon and the two plugin-list icons. |

## Licence

MIT. See [LICENSE](LICENSE).

한국어 문서는 [README.ko.md](README.ko.md)에 있습니다.
