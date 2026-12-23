# <picture><source media="(prefers-color-scheme: dark)" srcset="build/icon.png"><source media="(prefers-color-scheme: light)" srcset="build/icon-light.png"><img src="build/icon.png" width="44" height="44" align="absmiddle" alt="AllSkills icon" /></picture> AllSkills

A local desktop application for sharing a central skill library across AI apps. Skill sources live in a hub (by default `~/.allskills`); app skill directories contain links to those sources.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/library-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/screenshots/library-light.png"><img src="docs/screenshots/library-dark.png" alt="The skill library, with a row for each skill and a column for each app showing whether its link is healthy, paused or broken" /></picture>

| Board view | Skill details | Switching profiles |
| --- | --- | --- |
| <img src="docs/screenshots/board.png" alt="Skills as cards in a column for each app" /> | <img src="docs/screenshots/details.png" alt="A skill's tags, context cost, source folder and app connections" /> | <img src="docs/screenshots/profile.png" alt="The skills a profile will turn on and pause, shown before switching" /> |

From version 1.3.0, AllSkills is written in Rust with [Tauri](https://tauri.app) and shows its interface in the system's own web view. It uses the same hub, manifest and settings file as the earlier Electron versions, so you can move in either direction.

## Download

| System | Download |
| --- | --- |
| macOS 12 or later, Apple silicon and Intel | [Latest release](https://github.com/TheHubOfGit/AllSkills/releases/latest) (`.dmg`) |
| Windows 10 and 11, 64-bit (beta) | [Newest beta](https://github.com/TheHubOfGit/AllSkills/releases) (`-setup.exe`) |
| Linux, 64-bit (beta) | [Newest beta](https://github.com/TheHubOfGit/AllSkills/releases) (`.deb` for Ubuntu 22.04 and Debian 12 or later, `.AppImage` for others) |

**macOS:** AllSkills is not notarized by Apple, so macOS blocks it the first time. Drag it to **Applications**, try to open it once, then choose **Open Anyway** in **System Settings → Privacy & Security**.

**Windows:** the installer isn't signed, so SmartScreen may warn you. Choose **More info**, then **Run anyway**. Linking a skill that is a single file, rather than a folder, needs Windows' Developer Mode or an administrator account.

**Linux:** make the AppImage executable before opening it. On GNOME, the tray icon needs the AppIndicator extension.

The Windows and Linux betas are tested automatically on build machines, but have had little everyday use. The last Electron version is [1.2.2](https://github.com/TheHubOfGit/AllSkills/releases/tag/v1.2.2), for Apple silicon only. Both versions install as AllSkills, so quit one before replacing it with the other.

## Development

Use Node.js 22.16+ (or a supported newer release), npm and Rust 1.94+, with [Tauri's system requirements](https://tauri.app/start/prerequisites/).

```sh
npm ci
npm run dist:tauri     # Build the app and its installer for this system, in src-tauri/target/release/bundle
npm run dist:tauri:mac # Build one macOS app for Apple silicon and Intel
npm run test:rust      # Library, settings and GitHub tests, in temporary folders
npm run check          # TypeScript, interface and Electron regression tests, production build verification
npm run dev:web        # Browser preview of the interface with sample data
```

The interface is in `src/renderer`, the library in `src-tauri/src/core`, and the window, menu bar item and dialogs beside it in `src-tauri/src`. File operations are read-only in the browser preview, and its preferences use browser storage.

The universal build needs both Rust targets: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`. macOS builds are ad-hoc signed.

GitHub Actions tests, packages and starts the app on Windows, Linux and macOS for every pull request and change to `main`. To release, set the same version in `package.json` and `src-tauri/Cargo.toml`, then push a matching tag such as `v1.4.0`. That drafts a release with every installer for you to review and publish. A version with a suffix, such as `v1.4.0-beta.1`, is marked as a pre-release.

### Electron version

The previous version remains in `src/main` and `src/preload` for comparison. `npm run dev` starts it, `npm run smoke:desktop` tests it with temporary folders after a build, and `npm run dist:mac`, `dist:win` and `dist:linux` package it. Its configuration must be named `electron.vite.config.ts`.

## Managing skills

- **Import** moves a file or folder into the hub and leaves a link at its original location. Conflicting names are rejected; rename the incoming item to keep both versions.
- **Add from a terminal or an AI agent:** `allskills add <name or folder>` puts a skill in the hub and links it to every app you haven't hidden, and `allskills hub` prints the hub's location. On macOS the program is `/Applications/AllSkills.app/Contents/MacOS/allskills`. Paused links stay paused, and existing files are reported, never replaced.
- **Link** connects a skill to an app. Existing files or unrelated links are preserved. Optional aliases are retained when a skill is renamed or paused.
- **Pause** removes the app link and remembers its destination. **Resume** recreates it if that location is available. **Disconnect**, in skill details, forgets the app connection while keeping the source.
- **Remove** removes managed active links and moves the skill to **Trash**. **Undo** or **Restore** brings it back with its tags and app links.
- **Check links** reports missing sources and broken destinations. **Repair** can recreate missing links or retarget broken symlinks; it never overwrites a real file or folder.
- **Settings** controls visible apps, custom app directories, themes and behavior. Hidden apps keep their connections and remain included in background checks and batch operations.

**All skills** includes the hub and visible installations outside it. **Outside hub** opens just those installations. Search includes descriptions, paths and visible app names. Use Command/Ctrl+K for search and Command/Ctrl+, for settings.

Select an app in the sidebar or the table header to filter by that app. Its view includes **Pause all** and **Resume all**. Status counts reflect the search and selected app. Each managed skill has one status, with missing sources taking priority over broken links, then paused links, healthy links and unlinked skills.

In List view, click a skill for details or use its **…** menu to rename or remove it. Select an empty cell to link to that app, or a connection to pause or resume it. Arrow keys move between connections. Narrow windows show connected apps and a **+** button. The **…** menu beside **Import skill** contains repair and bulk import actions.

Select a skill to read its rendered instructions, browse its files or edit `SKILL.md`. Previews block raw HTML and remote images, and AllSkills never runs a skill's scripts. Saving keeps the previous version in Trash, and stops if the file changed on disk since you opened it.

**Needs review** lists skills with content problems, such as invalid frontmatter, a missing description or a mention of a file that isn't there. This is separate from link status: a skill can have healthy links and still need review.

### Profiles and tags

A profile is a set of skills for the apps you choose. Switching to it turns those skills on and pauses every other hub skill in those apps; other apps and skills outside the hub are left alone. You see the changes before they are made, and can switch back. Skills tagged **Always on** are never paused by a profile. New skills do not join profiles automatically. A profile shows as modified when you change its links by hand; update it to match, or reapply it.

The menu bar item switches profiles, switches back and pauses everything. On Windows and Linux it is in the system tray, and closing the window quits AllSkills. On macOS it keeps working with the window closed, and closing the window also removes AllSkills from the Dock until you open it again; quit from the menu bar item or with Command+Q. If you hide the menu bar item, the Dock icon stays. Change these, or start AllSkills at login, in **Settings**.

### Duplicates

**Find duplicates** (in the **…** menu) finds skills installed as separate copies. Combining keeps one copy in the hub, replaces the others with links, and moves the replaced copies to Trash. Every app keeps the skills it had. Copies with different contents are never combined automatically: compare them and choose one. Plugin copies and the shared `~/.agents/skills` folder are not changed.

### Context cost

**Context cost** estimates how much of each app's context goes to skill names and descriptions, at about four characters per token. It includes skills outside the hub, but not skills from Claude plugins.

### GitHub

**Install from GitHub** accepts a link to a public repository, a folder inside it or a `SKILL.md` file. You review the files before anything is installed. **GitHub updates** checks only when you ask, and compares each skill's own folder. If you have edited a skill, you can replace it, keep both or skip the update; a replaced version goes to Trash. Private repositories are not supported, and GitHub limits how often you can check without signing in.

## Antigravity skills

The former Gemini integration is labeled **Antigravity**. Its internal `gemini` identifier is retained so existing active links, paused aliases and visibility settings continue working.

New connections use `~/.gemini/config/skills`, the [documented Antigravity global directory](https://antigravity.google/docs/skills/). AllSkills also scans and mirrors the legacy `~/.gemini/antigravity/skills` and `~/.gemini/skills` directories. Directory symlinks are deduplicated, while independent copies at different locations remain visible.

Installed plugin skills under `~/.gemini/config/plugins`, built-in skills under `~/.gemini/antigravity/builtin/skills`, and Antigravity CLI skills/plugins are also discovered. These appear under **Installed outside the hub**, with source paths and descriptions. They are read-only: neither individual import nor batch import moves installed package files. Plugin updates remain managed by Antigravity.

Selecting Antigravity automatically expands these installed sources. Sidebar counts show managed skills plus other installed entries. Search includes their descriptions and source paths. Settings → Apps → All skill sources lists each scanned directory.

Project-specific `.agents/skills` and legacy `.agent/skills` folders remain scoped to their projects. Add a specific project skill directory as a custom app to include it; AllSkills does not recursively scan every project on your disk.

## Storage and recovery

The hub contains `manifest.json`, skill sources and optional `.trash` recovery folders. Each manifest update keeps the previous valid version in `manifest.json.bak` and commits through a temporary file. Invalid manifests produce a visible error and are preserved.

Open **Trash** to restore removed skills, earlier versions and replaced copies, or to delete them permanently. If an app link's location is now occupied, that link comes back paused. If the skill's name is taken, you choose another. Items stay until you delete them unless you set an expiry of 30 or 90 days in **Settings**.

To repair a damaged manifest, quit AllSkills, preserve the damaged file separately, inspect `manifest.json.bak`, and restore a valid manifest whose entries match the actual hub contents. A manifest backup contains metadata, not copies of your skill files. Keep independent backups of the hub.

Hub moves require an empty destination separate from app skill directories. Move the hub and change custom app directories in separate saves. Detected operation failures roll back preceding filesystem changes; this does not provide recovery from power loss, process termination, or concurrent changes by another application.

`SKM_HUB` selects an alternate hub for the desktop process. It does not isolate app directories: on macOS and Linux, set `HOME` to an empty folder to try AllSkills without touching your own skills.

See [REVIEW.md](REVIEW.md) for the implemented review findings, validation and remaining improvements.
