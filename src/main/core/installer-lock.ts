import * as path from 'path'
import * as fs from 'fs-extra'
import { LEGACY_HUB } from './config'

export interface InstallerRecord { repo: string | null; path: string; tree: string }

/** Skills tracked by the `skills` command-line installer, which may rewrite its own copies later. */
export function readInstallerLock(): Map<string, InstallerRecord> {
  const records = new Map<string, InstallerRecord>()
  if (!LEGACY_HUB) return records
  try {
    const lock = fs.readJsonSync(path.join(path.dirname(LEGACY_HUB), '.skill-lock.json')) as { skills?: Record<string, Record<string, unknown>> }
    for (const [name, record] of Object.entries(lock.skills || {})) {
      const repo = String(record.sourceUrl || '').match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] || null
      records.set(name, {
        repo: record.sourceType === 'github' ? repo : null,
        path: String(record.skillPath || '').replace(/\/?SKILL\.md$/i, ''),
        tree: String(record.skillFolderHash || '')
      })
    }
  } catch { /* The installer isn't used here. */ }
  return records
}
