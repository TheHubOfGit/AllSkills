# Application review

## Implemented

| Area | Finding | Result |
| --- | --- | --- |
| Filesystem safety | Imports and link creation could replace existing content; failures could leave partial operations. | Collision checks, path validation and an undo journal protect unrelated content and roll back detected failures. |
| Manifest integrity | Invalid manifests could appear empty, and listing could silently prune missing skills. | Validate before reads/writes, preserve malformed data, back up valid metadata, reject duplicate source ownership, and expose missing sources in the UI. |
| Skill lifecycle | Renaming files could lose extensions; aliases and original import locations could break. | Preserve extensions and active/paused aliases; track and retarget original source links on rename and hub move. |
| Removal | Sources were permanently removed. | Keep removed sources and metadata in `.trash` for manual recovery. |
| Link health | Dangling symlinks could throw; mirrored paths and unmanaged entries could be misclassified. | Inspect link locations and all app mirrors, handle dangling paths, and refuse repairs over real files. |
| Batch operations | Individual failures were swallowed. | Return counts and per-item errors through IPC and surface them in the UI. |
| Settings and migration | Invalid patches could partially change preferences; moves risked existing destination data. | Validate first, roll back failed path migrations, and require empty hub destinations. Refresh watched directories after configuration changes. |
| Desktop security | Renderer sandbox and IPC sender checks were missing. | Enable sandboxing, validate window and main-frame senders, block navigation/webviews, deny permissions, and restrict external opening to HTTP(S). |
| Production build | The configuration filename was not recognized by electron-vite. | Use `electron.vite.config.ts`, minify the renderer, and inject CSP before scripts. Add build assertions to catch regressions. |
| UI consistency | Optimistic changes and overlapping requests could display stale state. | Serialize mutations, refresh from backend results and coalesce watcher bursts. |
| Forms | Dialogs closed despite failures and lacked reliable keyboard behavior. | Await successful submissions, retain input on failure, show inline errors, prevent repeat submissions, and use native dialog focus containment/restoration. |
| Navigation | Search and status controls provided limited ways to inspect the library. | Multiword description/path/app search, natural sorting, actionable status filters, clear-filter states, keyboard shortcuts and a skill details view. |
| Layout and accessibility | Dense layouts overflowed narrow windows; statuses relied heavily on color. | Responsive sidebar/settings navigation, a contained semantic table, labeled controls, status text, visible focus and theme-aware contrast. |
| Scale and resilience | Full lists rendered together; descriptions were repeatedly read in full. | Paginate the table, progressively show board cards, cache bounded description reads, pause periodic checks in hidden windows and catch rendering failures. |
| Browser preview | Sample mode could appear to perform real filesystem actions. | Explicit sample-data banner and read-only file operations. |

The desktop protections follow the relevant [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security).

## Validation

- 59 regression tests cover app configuration, path validation, import/mirror collisions, malformed manifests, missing sources, file renames, paused aliases, retained removals, migrations, rollback after failed manifest writes, batch failure details, search/status behavior, IPC sender validation and Antigravity discovery/compatibility.
- Node/main and renderer TypeScript checks pass.
- Production build passes, with verified main/preload entries, relative assets and CSP placement. Renderer JavaScript is approximately 366 KB, down from approximately 889 KB before the configuration fix (uncompressed emitted files).
- The built macOS Electron runtime passes an isolated startup smoke test exercising the sandboxed renderer, preload and startup IPC with a fixture skill.
- Browser checks exercised list/board views, description search, status filters, skill details, dialog errors and focus restoration, light/dark appearance and compact settings. Compact list/board layouts keep horizontal scrolling inside the library rather than the whole page.
- Existing branding, icon and app-catalog work in the checkout was retained. No installed skill library was used for mutation tests.

## Remaining improvements

1. Add a recovery screen to browse `.trash`, restore sources and optionally reestablish selected connections. Recovery is currently manual.
2. Add durable operation journaling and startup recovery for interruptions between filesystem changes and manifest commits. Current rollback handles detected errors within a running process.
3. Move filesystem scans and large cross-volume copies off the Electron main thread, with progress and cancellation. Current bounded reads and caching reduce repeated work but do not eliminate synchronous I/O.
4. Run native filesystem and installer validation on Windows and Linux. The macOS smoke test does not establish Windows junction behavior, file-symlink permissions, code signing or packaged installer quality.
5. Benchmark very large libraries and network filesystems, then consider table virtualization and incremental directory snapshots if measurements justify them.
6. Extend the native fixture test to full import/pause/rename/remove UI flows and add screenshot/accessibility regression checks in CI. Current interaction checks are manual; backend workflows have fixture-based regression coverage.

New imports record original non-app source links. Old manifests did not retain that information; historical external links cannot all be discovered or retargeted automatically.

## Antigravity integration update

- Renamed the Gemini integration to Antigravity while preserving its stored identifier and existing connections.
- Prioritized the current global skill directory and added the legacy Antigravity location. Canonical directory aliases no longer duplicate scanning, counts, or link mutations.
- Added read-only discovery of plugin bundles, built-in skills and CLI skill sources, including symlinked plugin packages and plugin bundles that also contain a root skill.
- Displayed discovered skills with their descriptions, source paths and ownership. App selection expands them automatically; sidebar counts distinguish managed entries from other installed entries.
- Refreshed browser-preview catalog data across upgrades, so saved preview settings cannot retain the old Gemini name.
