# <picture><source media="(prefers-color-scheme: dark)" srcset="build/icon.png"><source media="(prefers-color-scheme: light)" srcset="build/icon-light.png"><img src="build/icon.png" width="44" height="44" align="absmiddle" alt="AllSkills icon" /></picture> AllSkills

A local Electron application for sharing a central skill library across AI apps. Skill sources live in a hub (by default `~/.allskills`); app skill directories contain links to those sources.

## Development

Use Node.js 22.16+ (or a supported newer release) and npm.

```sh
npm ci
npm run dev
```

`npm run dev:web` starts a browser preview with sample data. File operations are read-only in that preview. UI preferences use browser storage and do not change desktop settings.

```sh
npm run check          # TypeScript, regression tests, production build verification
npm run smoke:desktop  # Start the built app with temporary settings and skill folders
npm run dist:mac       # Also available: dist:win and dist:linux
```

The Electron configuration must be named `electron.vite.config.ts`. The build verifier checks that production security policy injection and relative renderer assets are present. The desktop smoke test requires a graphical session and runs after a build; it exits automatically and removes its temporary data.

## Managing skills

- **Import** moves a file or folder into the hub and leaves a link at its original location. Conflicting names are rejected; rename the incoming item to keep both versions.
- **Link** connects a skill to an app. Existing files or unrelated links are preserved. Optional aliases are retained when a skill is renamed or paused.
- **Pause** removes the app link and remembers its destination. **Resume** recreates it if that location is available. **Disconnect**, in skill details, forgets the app connection while keeping the source.
- **Remove** removes managed active links and retains the source under the hub's `.trash` directory, with `entry.json` recording its previous metadata.
- **Check links** reports missing sources and broken destinations. **Repair** can recreate missing links or retarget broken symlinks; it never overwrites a real file or folder.
- **Settings** controls visible apps, custom app directories, themes and behavior. Hidden apps keep their connections and remain included in background checks and batch operations.

**All skills** includes the hub and visible installations outside it. **Outside hub** opens just those installations. Search includes descriptions, paths and visible app names. Use Command/Ctrl+K for search and Command/Ctrl+, for settings.

Select an app in the sidebar or the table header to filter by that app. Its view includes **Pause all** and **Resume all**. Status counts reflect the search and selected app. Each managed skill has one status, with missing sources taking priority over broken links, then paused links, healthy links and unlinked skills.

In List view, click a skill for details or use its **…** menu to rename or remove it. Select an empty cell to link to that app, or a connection to pause or resume it. Arrow keys move between connections. Narrow windows show connected apps and a **+** button. The **…** menu beside **Import skill** contains repair and bulk import actions.

## Antigravity skills

The former Gemini integration is labeled **Antigravity**. Its internal `gemini` identifier is retained so existing active links, paused aliases and visibility settings continue working.

New connections use `~/.gemini/config/skills`, the [documented Antigravity global directory](https://antigravity.google/docs/skills/). AllSkills also scans and mirrors the legacy `~/.gemini/antigravity/skills` and `~/.gemini/skills` directories. Directory symlinks are deduplicated, while independent copies at different locations remain visible.

Installed plugin skills under `~/.gemini/config/plugins`, built-in skills under `~/.gemini/antigravity/builtin/skills`, and Antigravity CLI skills/plugins are also discovered. These appear under **Installed outside the hub**, with source paths and descriptions. They are read-only: neither individual import nor batch import moves installed package files. Plugin updates remain managed by Antigravity.

Selecting Antigravity automatically expands these installed sources. Sidebar counts show managed skills plus other installed entries. Search includes their descriptions and source paths. Settings → Apps → All skill sources lists each scanned directory.

Project-specific `.agents/skills` and legacy `.agent/skills` folders remain scoped to their projects. Add a specific project skill directory as a custom app to include it; AllSkills does not recursively scan every project on your disk.

## Storage and recovery

The hub contains `manifest.json`, skill sources and optional `.trash` recovery folders. Each manifest update keeps the previous valid version in `manifest.json.bak` and commits through a temporary file. Invalid manifests produce a visible error and are preserved.

To recover a removed skill, find its source next to `entry.json` in `.trash`, copy the source to a temporary directory outside the hub, then import that copy. Reconnect apps using the recorded metadata as a reference. Keep the recovery copy until the imported skill is verified. There is no automatic trash expiry.

To repair a damaged manifest, quit AllSkills, preserve the damaged file separately, inspect `manifest.json.bak`, and restore a valid manifest whose entries match the actual hub contents. A manifest backup contains metadata, not copies of your skill files. Keep independent backups of the hub.

Hub moves require an empty destination separate from app skill directories. Move the hub and change custom app directories in separate saves. Detected operation failures roll back preceding filesystem changes; this does not provide recovery from power loss, process termination, or concurrent changes by another application.

`SKM_HUB` selects an alternate hub for the desktop process. The isolated smoke test also redirects its app catalog and Electron settings; setting `SKM_HUB` alone does not isolate app directories.

See [REVIEW.md](REVIEW.md) for the implemented review findings, validation and remaining improvements.
