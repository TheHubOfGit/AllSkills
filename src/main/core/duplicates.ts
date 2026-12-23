import * as path from 'path'
import * as fs from 'fs-extra'
import { getMasterPath, LEGACY_HUB } from './config'
import { loadManifest, saveManifest, type SkillEntry } from './manifest'
import { FileTransaction, canonicalPath, linkPointsTo, managedPath, validateName } from './safety'
import { appLinkPaths } from './links'
import { moveToTrash } from './trash'
import { isSymlink, pathExists } from './platform'
import { findOrphans, type BatchResult } from './operations'
import { compareContent, contentHash, type FileChange } from './content'
import { findSkillMarkdown } from './metadata'
import { readInstallerLock } from './installer-lock'

export interface DuplicateCopy {
  path: string
  /** Null for the hub and the shared agents folder. */
  app: string | null
  location: 'hub' | 'app' | 'shared'
  readOnly: boolean
  /** Copies with the same number are identical. */
  version: number
  modified: string
}

export interface DuplicateGroup {
  name: string
  identical: boolean
  copies: DuplicateCopy[]
  /** Copies that would be replaced with links. */
  redundant: number
  installer: string | null
}

type Candidate = Omit<DuplicateCopy, 'version' | 'modified'> & { name: string }

function collect(): Map<string, Candidate[]> {
  const manifest = loadManifest()
  const hub = getMasterPath()
  const groups = new Map<string, Candidate[]>()
  const seen = new Set<string>()
  const add = (candidate: Candidate): void => {
    let real: string
    try { real = fs.realpathSync(candidate.path) } catch { return }
    if (seen.has(real)) return
    seen.add(real)
    const group = groups.get(candidate.name)
    if (group) group.push(candidate)
    else groups.set(candidate.name, [candidate])
  }
  for (const entry of Object.values(manifest.skills)) {
    const source = managedPath(hub, entry.path)
    add({ name: path.basename(source), path: source, app: null, location: 'hub', readOnly: false })
  }
  // A real folder can sit where a managed link belongs, for example after another installer replaced it.
  for (const entry of Object.values(manifest.skills)) {
    for (const [app, saved] of Object.entries(entry.links)) {
      const name = path.basename(saved)
      let links: string[] = []
      try { links = appLinkPaths(app, name, saved) } catch { /* The app was reconfigured; repair reports it. */ }
      for (const link of links) {
        if (name === path.basename(managedPath(hub, entry.path)) && pathExists(link) && !isSymlink(link)) add({ name, path: link, app, location: 'app', readOnly: false })
      }
    }
  }
  for (const item of findOrphans(manifest)) {
    if (item.isSymlink) continue
    // Folders without instructions are app data, not skills.
    if (!findSkillMarkdown(item.path, fs.statSync(item.path).isDirectory())) continue
    add({ name: path.basename(item.path), path: item.path, app: item.app, location: 'app', readOnly: Boolean(item.readOnly) })
  }
  // Several apps read this folder directly, and other installers own it. Report it, but leave it alone.
  if (LEGACY_HUB && fs.existsSync(LEGACY_HUB) && canonicalPath(LEGACY_HUB) !== canonicalPath(hub)) {
    for (const entry of fs.readdirSync(LEGACY_HUB, { withFileTypes: true })) {
      const item = path.join(LEGACY_HUB, entry.name)
      if (entry.isDirectory() && !entry.name.startsWith('.') && findSkillMarkdown(item, true)) {
        add({ name: entry.name, path: item, app: null, location: 'shared', readOnly: true })
      }
    }
  }
  return groups
}

function describe(name: string, candidates: Candidate[], installers: ReturnType<typeof readInstallerLock>): DuplicateGroup {
  const hashes: string[] = []
  const copies = candidates.map(({ name: _name, ...candidate }): DuplicateCopy => {
    const hash = contentHash(candidate.path)
    if (!hashes.includes(hash)) hashes.push(hash)
    const markdown = findSkillMarkdown(candidate.path, fs.statSync(candidate.path).isDirectory())
    return { ...candidate, version: hashes.indexOf(hash) + 1, modified: fs.statSync(markdown || candidate.path).mtime.toISOString() }
  })
  const writable = copies.filter((copy) => !copy.readOnly)
  const versions = new Set(writable.map((copy) => copy.version))
  return {
    name,
    identical: versions.size === 1,
    copies,
    redundant: writable.length - 1,
    installer: installers.has(name) ? 'skills' : null
  }
}

/** Only groups with something the app is allowed to consolidate are returned. */
export async function findDuplicates(): Promise<DuplicateGroup[]> {
  const installers = readInstallerLock()
  const groups: DuplicateGroup[] = []
  for (const [name, candidates] of collect()) {
    if (candidates.filter((candidate) => !candidate.readOnly).length < 2) continue
    try { groups.push(describe(name, candidates, installers)) } catch { /* A copy changed during the scan. */ }
    await new Promise((resolve) => setImmediate(resolve)) // Keep the window responsive between folders.
  }
  return groups.sort((a, b) => Number(a.identical) - Number(b.identical) || a.name.localeCompare(b.name))
}

function currentGroup(name: string): DuplicateGroup {
  const candidates = collect().get(name)
  if (!candidates || candidates.length < 2) throw new Error(`'${name}' no longer has more than one copy.`)
  return describe(name, candidates, new Map())
}

export function compareCopies(name: string, before: string, after: string): FileChange[] {
  const group = currentGroup(name)
  for (const item of [before, after]) if (!group.copies.some((copy) => copy.path === item)) throw new Error('This copy has moved. Scan again.')
  return compareContent(before, after)
}

/** Keep one copy in the hub and link every app that had its own. Replaced copies go to the trash. */
export function mergeDuplicates(name: string, keep: string, replaceDifferent = false): { linked: number } {
  validateName(name)
  const group = currentGroup(name)
  const kept = group.copies.find((copy) => copy.path === keep)
  if (!kept || kept.readOnly) throw new Error('Choose a copy you can keep in the hub.')
  const others = group.copies.filter((copy) => copy !== kept && !copy.readOnly)
  if (!replaceDifferent && others.some((copy) => copy.version !== kept.version)) {
    throw new Error(`The copies of '${name}' are different. Compare them, then choose which one to keep.`)
  }
  const hub = getMasterPath()
  const manifest = loadManifest()
  const isFile = fs.statSync(kept.path).isFile()
  const skillName = isFile ? path.basename(name, path.extname(name)).toLowerCase() : name
  const target = path.join(hub, name)
  const hubCopy = group.copies.find((copy) => copy.location === 'hub')
  const owner = hubCopy && Object.entries(manifest.skills).find(([, item]) => managedPath(hub, item.path) === hubCopy.path)
  if (!owner && (manifest.skills[skillName] || pathExists(target))) throw new Error(`The hub already has a different item named '${skillName}'.`)
  const entry: SkillEntry = owner?.[1] || { type: isFile ? 'file' : 'directory', path: name + (isFile ? '' : '/'), links: {} }
  const label = owner?.[0] || skillName
  const transaction = new FileTransaction()

  transaction.run(() => {
    const discard = (copy: DuplicateCopy): void => {
      const record: SkillEntry = { type: isFile ? 'file' : 'directory', path: name + (isFile ? '' : '/'), links: {} }
      moveToTrash(transaction, { name: label, entry: record, kind: 'duplicate', originalPath: copy.path }, copy.path)
    }
    if (kept.location !== 'hub') {
      // The hub's own copy becomes an earlier version, so its links and tags carry over.
      if (hubCopy) moveToTrash(transaction, { name: label, entry, kind: 'version' }, hubCopy.path)
      transaction.move(kept.path, target)
    }
    for (const copy of others) if (copy.location !== 'hub') discard(copy)
    const apps = new Set(group.copies.filter((copy) => copy.location === 'app' && !copy.readOnly).map((copy) => copy.app!))
    for (const app of apps) {
      const existing = entry.links[app]
      if (existing && path.basename(existing) !== name) {
        throw new Error(`'${label}' is already linked to ${app} under another name (${path.basename(existing)}). Disconnect that link first.`)
      }
      const paths = appLinkPaths(app, name)
      for (const link of paths) {
        if (isSymlink(link) && !linkPointsTo(link, target)) throw new Error(`${link} links somewhere else. Move it aside before merging.`)
        transaction.link(target, link)
      }
      entry.links[app] = paths[0]
      if (entry.inactive) delete entry.inactive[app]
    }
    if (hubCopy && kept.location !== 'hub') delete entry.origin
    manifest.skills[label] = entry
    saveManifest(manifest)
  })
  return { linked: Object.keys(entry.links).length }
}

export function mergeIdentical(names: string[]): BatchResult {
  if (!Array.isArray(names)) throw new Error('Choose skills to combine.')
  const result: BatchResult = { count: 0, failures: [] }
  for (const name of names) {
    try {
      const copies = currentGroup(name).copies.filter((copy) => !copy.readOnly)
      mergeDuplicates(name, (copies.find((copy) => copy.location === 'hub') || copies[0]).path)
      result.count++
    } catch (error) { result.failures.push({ name, error: error instanceof Error ? error.message : String(error) }) }
  }
  return result
}
