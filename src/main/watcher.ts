import fs, { type FSWatcher } from 'fs'
import path from 'path'

const IGNORED = /(?:^|[/\\])(?:node_modules|\.git|\.trash|\.staging|\.DS_Store)(?:[/\\]|$)|manifest\.json\..*\.tmp$/
const SETTLE_MS = 500
const RETRY_MS = 60_000

export interface FolderWatcher { update: (folders: string[]) => void; close: () => void }

function realFolder(folder: string): string | null {
  try { return fs.realpathSync(folder) } catch { return null }
}

/**
 * Reports changes anywhere inside the folders, once each burst settles.
 * One recursive watch per folder lets macOS and Windows do the work; watching file by file
 * would hold thousands of descriptors for a large library.
 */
export function watchFolders(folders: string[], changed: () => void, { settleMs = SETTLE_MS, retryMs = RETRY_MS } = {}): FolderWatcher {
  let wanted = folders
  let settle: ReturnType<typeof setTimeout> | null = null
  let retry: ReturnType<typeof setInterval> | null = null
  const watchers = new Map<string, FSWatcher>()

  const drop = (folder: string): void => {
    watchers.get(folder)?.close()
    watchers.delete(folder)
  }

  const notify = (): void => {
    if (settle) clearTimeout(settle)
    settle = setTimeout(() => {
      settle = null
      sync()
      changed()
    }, settleMs)
  }

  /** Match the watches to the folders that exist now. Returns whether any were added. */
  const sync = (): boolean => {
    const found = wanted.map(realFolder)
    const targets = new Set(found.filter((folder): folder is string => folder !== null))
    for (const folder of targets) {
      // A parent's watch already covers this one.
      if ([...targets].some((other) => other !== folder && folder.startsWith(other + path.sep))) targets.delete(folder)
    }
    for (const folder of [...watchers.keys()]) if (!targets.has(folder)) drop(folder)
    let added = false
    for (const folder of targets) {
      if (watchers.has(folder)) continue
      try {
        const watcher = fs.watch(folder, { recursive: true }, (_event, file) => {
          if (!file || !IGNORED.test(file)) notify()
        })
        watcher.on('error', (error) => { console.error('Skill watcher error:', error); drop(folder); schedule(true) })
        watchers.set(folder, watcher)
        added = true
      } catch (error) { console.error('Unable to watch a skill folder:', error) }
    }
    schedule(watchers.size < targets.size || found.includes(null))
    return added
  }

  /** Folders that don't exist yet can't be watched, so look for them occasionally. */
  const schedule = (needed: boolean): void => {
    if (needed && !retry) {
      retry = setInterval(() => { if (sync()) changed() }, retryMs)
      retry.unref()
    } else if (!needed && retry) {
      clearInterval(retry)
      retry = null
    }
  }

  sync()
  return {
    update: (next) => { wanted = next; sync() },
    close: () => {
      if (settle) clearTimeout(settle)
      if (retry) clearInterval(retry)
      settle = retry = null
      for (const folder of [...watchers.keys()]) drop(folder)
    }
  }
}
