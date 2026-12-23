import * as path from 'path'
import * as os from 'os'
import { FileTransaction, canonicalPath, linkLocation, linkPointsTo, managedPath, validateName } from './safety'
import { appLinkPaths } from './links'
import { moveToTrash } from './trash'
import { readSkillMetadata, skillIssues, type SkillIssue, type SkillMetadata } from './metadata'
import { createReadOnlyPathChecker, discoverReadOnlySkills, isReadOnlySkillPath } from './discovery'
import * as fs from 'fs-extra'
import {
  DEFAULT_HUB,
  getAppIds,
  detectAppFromPath,
  getAppSkillDirs,
  getMasterPath,
  LEGACY_HUB
} from './config'
import {
  Manifest,
  type SkillOrigin,
  addLink,
  addSkill,
  deactivateLink,
  loadManifest,
  loadManifestFile,
  saveManifestFile,
  removeLink,
  removeSkill,
  saveManifest
} from './manifest'
import {
  ensureDir,
  getBaseName,
  getStem,
  isDirectory,
  isSymlink,
  pathExists,
  listDir
} from './platform'

const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true })

function compareDirentNames(a: fs.Dirent, b: fs.Dirent): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

function readDirents(dirPath: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
}

const loadManifestFromPath = loadManifestFile
const saveManifestToPath = saveManifestFile

function validateHubMove(currentHub: string, nextHub: string): void {
  const source = canonicalPath(currentHub), destination = canonicalPath(nextHub)
  if (source === destination) return
  if (destination.startsWith(source + path.sep) || source.startsWith(destination + path.sep)) {
    throw new Error('Hub directory cannot be moved into itself or one of its parent directories.')
  }
  for (const app of getAppIds()) {
    for (const dir of getAppSkillDirs(app)) {
      const appDir = canonicalPath(dir)
      if (destination === appDir || destination.startsWith(appDir + path.sep) || appDir.startsWith(destination + path.sep)) {
        throw new Error('Choose a hub directory separate from app skill directories.')
      }
    }
  }
}

function relocateHub(source: string, destination: string): string {
  validateHubMove(source, destination)
  if (canonicalPath(source) === canonicalPath(destination)) return source
  const manifest = loadManifestFromPath(path.join(source, 'manifest.json'))
  if (pathExists(destination) && (!isDirectory(destination) || listDir(destination).length > 0)) {
    throw new Error('The destination is not empty. Choose an empty directory to keep existing skills and files safe.')
  }
  const transaction = new FileTransaction()
  return transaction.run(() => {
    for (const entry of Object.values(manifest.skills)) {
      const target = managedPath(source, entry.path)
      for (const [app, saved] of Object.entries(entry.links)) {
        for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.removeLink(link, target)
      }
      for (const link of entry.sourceLinks || []) transaction.removeLink(link, target)
    }
    if (pathExists(destination)) fs.rmdirSync(destination) // Already verified empty.
    if (pathExists(source)) transaction.move(source, destination)
    else ensureDir(destination)
    for (const entry of Object.values(manifest.skills)) {
      const target = managedPath(destination, entry.path)
      if (!fs.existsSync(target)) continue
      for (const [app, saved] of Object.entries(entry.links)) {
        for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.link(target, link)
      }
      for (const link of entry.sourceLinks || []) transaction.link(target, link)
    }
    saveManifestToPath(path.join(destination, 'manifest.json'), manifest)
    return destination
  })
}

function migrateLegacyHubIfNeeded(): void {
  const hub = getMasterPath()
  if (process.env['SKM_HUB'] || hub !== DEFAULT_HUB || !fs.existsSync(LEGACY_HUB) || hub === LEGACY_HUB) return
  relocateHub(LEGACY_HUB, hub)
}

export function moveHubDirectory(targetPath: string): string {
  if (typeof targetPath !== 'string' || !targetPath.trim()) throw new Error('Choose a hub directory.')
  return relocateHub(path.resolve(getMasterPath()), path.resolve(targetPath))
}

export function initHub(options?: { migrateLegacy?: boolean }): string {
  const hub = getMasterPath()
  if (options?.migrateLegacy !== false) {
    migrateLegacyHubIfNeeded()
  }
  ensureDir(hub)
  const manifest = loadManifest()
  saveManifest(manifest)
  return hub
}

interface ImportBatchContext {
  manifest: Manifest
  hub: string
  realHub: string
  appIdSet: Set<string>
  canonicalCache: Map<string, string>
  isReadOnly: (candidate: string) => boolean
  transactions: FileTransaction[]
}

function importSkillInternal(sourcePath: string, batch?: ImportBatchContext): string {
  if (typeof sourcePath !== 'string' || !sourcePath.trim()) throw new Error('Choose a skill file or directory.')
  const expanded = sourcePath.trim().replace(/^~(?=[/\\]|$)/, os.homedir())
  const source = path.resolve(expanded)
  const isReadOnly = batch ? batch.isReadOnly : isReadOnlySkillPath
  if (isReadOnly(source)) throw new Error('This skill is managed by Antigravity or one of its plugins. Copy it outside that installation before importing a separate version.')
  const hub = batch ? batch.hub : path.resolve(getMasterPath())
  const realSource = canonicalPath(source, batch?.canonicalCache)
  const realHub = batch ? batch.realHub : canonicalPath(hub)
  if (realSource === realHub || realSource.startsWith(realHub + path.sep) || realHub.startsWith(realSource + path.sep)) {
    throw new Error('Choose a skill outside the shared hub, not the hub or its parent directory.')
  }
  if (isSymlink(source)) throw new Error('This path is already a symlink. Choose the original skill file or directory.')
  if (!pathExists(source)) throw new Error(`Source does not exist: ${source}`)
  const stat = fs.statSync(source)
  if (!stat.isDirectory() && !stat.isFile()) throw new Error('Only regular files and directories can be imported.')
  if (!batch && !fs.existsSync(path.join(hub, 'manifest.json'))) throw new Error('Initialize your skill hub from Settings before importing.')
  const manifest = batch ? batch.manifest : loadManifest()
  const isDir = stat.isDirectory()
  const baseName = getBaseName(source)
  const skillName = isDir ? baseName : getStem(source).toLowerCase()
  validateName(skillName)
  validateName(baseName, 'File name')
  const dest = path.join(hub, baseName)
  if (manifest.skills[skillName] || pathExists(dest)) {
    throw new Error(`A skill named '${skillName}' already exists in the hub. Rename the incoming skill before importing. Both copies have been preserved.`)
  }
  const app = detectAppFromPath(source)
  if (app && !getAppSkillDirs(app).some((dir) => path.resolve(dir) === path.dirname(source))) {
    throw new Error('Select a skill directly inside the app skill directory, not a nested resource.')
  }
  const transaction = new FileTransaction()
  const addedSkill = transaction.run(() => {
    transaction.move(source, dest)
    const entryPath = baseName + (isDir ? '/' : '')
    if (app) {
      const paths = appLinkPaths(app, baseName, undefined, batch?.appIdSet, batch?.canonicalCache)
      for (const link of paths) transaction.link(dest, link)
      addSkill(manifest, skillName, isDir ? 'directory' : 'file', entryPath)
      addLink(manifest, skillName, app, paths[0])
    } else {
      transaction.link(dest, source)
      addSkill(manifest, skillName, isDir ? 'directory' : 'file', entryPath)
      manifest.skills[skillName].sourceLinks = [source]
    }
    if (!batch) {
      try {
        saveManifest(manifest)
      } catch (error) {
        delete manifest.skills[skillName]
        throw error
      }
    }
    return skillName
  })
  if (batch) batch.transactions.push(transaction)
  return addedSkill
}

export function importSkill(sourcePath: string, _force: boolean = false): string {
  return importSkillInternal(sourcePath)
}

export interface BatchResult {
  count: number
  failures: Array<{ name: string; error: string }>
}

export function importAll(appFilter?: string): BatchResult & { imported: string[] } {
  const hub = path.resolve(getMasterPath())
  if (!fs.existsSync(path.join(hub, 'manifest.json'))) throw new Error('Initialize your skill hub from Settings before importing.')
  const manifest = loadManifest()
  const allAppIds = getAppIds()
  const appIdSet = new Set(allAppIds)
  const apps = appFilter ? [appFilter] : allAppIds
  if (apps.some((app) => !appIdSet.has(app))) throw new Error('Unknown app. Check Settings before importing.')

  const canonicalCache = new Map<string, string>()
  const batch: ImportBatchContext = {
    manifest,
    hub,
    realHub: canonicalPath(hub, canonicalCache),
    appIdSet,
    canonicalCache,
    isReadOnly: createReadOnlyPathChecker(canonicalCache),
    transactions: []
  }

  const imported: string[] = []
  const failures: BatchResult['failures'] = []
  const visited = new Set<string>()
  for (const app of apps) {
    for (const dir of getAppSkillDirs(app)) {
      const location = canonicalPath(dir, canonicalCache)
      if (visited.has(location)) continue
      visited.add(location)
      const entries = readDirents(dir).sort(compareDirentNames)
      for (const entry of entries) {
        const name = entry.name
        if (name.startsWith('.') || entry.isSymbolicLink()) continue
        const itemPath = path.join(dir, name)
        try {
          imported.push(importSkillInternal(itemPath, batch))
        } catch (error) {
          failures.push({ name: `${app}: ${name}`, error: error instanceof Error ? error.message : String(error) })
        }
      }
    }
  }

  if (imported.length > 0) {
    try {
      saveManifest(manifest)
    } catch (error) {
      const rollbackErrors: string[] = []
      for (let i = batch.transactions.length - 1; i >= 0; i -= 1) {
        rollbackErrors.push(...batch.transactions[i].rollback())
      }
      if (rollbackErrors.length) {
        throw new Error(`${String(error)}. Some changes could not be restored: ${rollbackErrors.join('; ')}`)
      }
      throw error
    }
  }

  return { imported, count: imported.length, failures }
}

export function linkSkill(skillName: string, app: string, alias?: string): string {
  validateName(skillName)
  const manifest = loadManifest()
  const entry = manifest.skills[skillName]
  if (!entry) throw new Error(`Skill '${skillName}' not found in the hub.`)
  const target = managedPath(getMasterPath(), entry.path)
  if (!fs.existsSync(target)) throw new Error(`Master skill path does not exist: ${target}`)
  const savedPath = entry.links[app] || entry.inactive?.[app]
  const name = alias || (savedPath ? getBaseName(savedPath) : getBaseName(target))
  const paths = appLinkPaths(app, name)
  const transaction = new FileTransaction()
  return transaction.run(() => {
    if (entry.links[app] && getBaseName(entry.links[app]) !== name) {
      for (const link of appLinkPaths(app, getBaseName(entry.links[app]), entry.links[app])) transaction.removeLink(link, target)
    }
    for (const link of paths) transaction.link(target, link)
    addLink(manifest, skillName, app, paths[0])
    saveManifest(manifest)
    return paths[0]
  })
}

function removeManagedLink(skillName: string, app: string, pause: boolean): void {
  validateName(skillName)
  const manifest = loadManifest()
  const entry = manifest.skills[skillName]
  if (!entry) throw new Error(`Skill '${skillName}' not found in the hub.`)
  const active = entry.links[app]
  const saved = active || entry.inactive?.[app]
  if (!saved) throw new Error(`No managed link for '${skillName}' in '${app}'.`)
  if (pause && !active) throw new Error('This link is already paused.')
  const transaction = new FileTransaction()
  transaction.run(() => {
    // A paused destination may now belong to someone else. It is never removed.
    if (active) {
      for (const link of appLinkPaths(app, getBaseName(saved), saved)) {
        transaction.removeLink(link, managedPath(getMasterPath(), entry.path))
      }
    }
    if (pause) deactivateLink(manifest, skillName, app)
    else {
      removeLink(manifest, skillName, app)
      if (entry.inactive) delete entry.inactive[app]
    }
    saveManifest(manifest)
  })
}

export function unlinkSkill(skill: string, app: string): void { removeManagedLink(skill, app, false) }
export function deactivateSkill(skill: string, app: string): void { removeManagedLink(skill, app, true) }
export function activateSkill(skill: string, app: string): void {
  validateName(skill)
  if (!loadManifest().skills[skill]?.inactive?.[app]) throw new Error('This link is not paused.')
  linkSkill(skill, app)
}

export function setAppPaused(app: string, paused: boolean): BatchResult {
  const allAppIds = getAppIds()
  const appIdSet = new Set(allAppIds)
  if (!appIdSet.has(app)) throw new Error(`Unknown app '${app}'.`)
  const hub = getMasterPath()
  const manifest = loadManifest()
  const canonicalCache = new Map<string, string>()
  const result: BatchResult = { count: 0, failures: [] }
  const transactions: FileTransaction[] = []

  for (const [name, entry] of Object.entries(manifest.skills)) {
    const active = entry.links[app]
    const inactive = entry.inactive?.[app]
    if (!(paused ? active : inactive)) continue
    try {
      validateName(name)
      const target = managedPath(hub, entry.path)
      const transaction = new FileTransaction()
      if (paused) {
        transaction.run(() => {
          for (const link of appLinkPaths(app, getBaseName(active), active, appIdSet, canonicalCache)) {
            transaction.removeLink(link, target)
          }
          deactivateLink(manifest, name, app)
        })
      } else {
        if (!fs.existsSync(target)) throw new Error(`Master skill path does not exist: ${target}`)
        const linkName = getBaseName(inactive!)
        const paths = appLinkPaths(app, linkName, undefined, appIdSet, canonicalCache)
        transaction.run(() => {
          for (const link of paths) transaction.link(target, link)
          addLink(manifest, name, app, paths[0])
        })
      }
      transactions.push(transaction)
      result.count++
    } catch (error) {
      result.failures.push({ name, error: error instanceof Error ? error.message : String(error) })
    }
  }

  if (result.count > 0) {
    try {
      saveManifest(manifest)
    } catch (error) {
      const rollbackErrors: string[] = []
      for (let i = transactions.length - 1; i >= 0; i -= 1) {
        rollbackErrors.push(...transactions[i].rollback())
      }
      if (rollbackErrors.length) {
        throw new Error(`${String(error)}. Some changes could not be restored: ${rollbackErrors.join('; ')}`)
      }
      throw error
    }
  }
  return result
}

export function removeSkillEntirely(skillName: string): string {
  validateName(skillName)
  const hub = getMasterPath()
  const manifest = loadManifest()
  const entry = manifest.skills[skillName]
  if (!entry) throw new Error(`Skill '${skillName}' not found in the hub.`)
  const target = managedPath(hub, entry.path)
  const transaction = new FileTransaction()
  return transaction.run(() => {
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.removeLink(link, target)
    }
    for (const link of entry.sourceLinks || []) transaction.removeLink(link, target)
    // Retain the source and its metadata. A skill whose source is missing still leaves a record.
    const trashId = moveToTrash(transaction, { name: skillName, entry, kind: 'skill' }, pathExists(target) ? target : null)
    removeSkill(manifest, skillName)
    saveManifest(manifest)
    return trashId
  })
}

export function renameSkillOp(oldName: string, newName: string): void {
  validateName(oldName)
  validateName(newName)
  const hub = getMasterPath()
  const manifest = loadManifest()
  const entry = manifest.skills[oldName]
  if (!entry) throw new Error(`Skill '${oldName}' not found in the hub.`)
  if (oldName === newName) return
  if (manifest.skills[newName]) throw new Error(`Skill '${newName}' already exists in the hub.`)
  const oldPath = managedPath(hub, entry.path)
  // Keep a file skill's extension and preserve every app alias, including paused ones.
  const extension = entry.type === 'file' ? path.extname(oldPath) : ''
  const fileName = extension && !newName.endsWith(extension) ? newName + extension : newName
  const newPath = managedPath(hub, fileName)
  const transaction = new FileTransaction()
  transaction.run(() => {
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.removeLink(link, oldPath)
    }
    for (const link of entry.sourceLinks || []) transaction.removeLink(link, oldPath)
    transaction.move(oldPath, newPath)
    for (const link of entry.sourceLinks || []) transaction.link(newPath, link)
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.link(newPath, link)
    }
    delete manifest.skills[oldName]
    entry.path = fileName + (entry.type === 'directory' ? '/' : '')
    manifest.skills[newName] = entry
    saveManifest(manifest)
  })
}

export function getManagedAppLinkCount(app: string): number {
  const manifest = loadManifest()
  let count = 0

  for (const entry of Object.values(manifest.skills)) {
    if (entry.links?.[app]) count += 1
    if (entry.inactive?.[app]) count += 1
  }

  return count
}

export function migrateCustomAppPath(app: string, previousPath: string, nextPath: string): void {
  if (canonicalPath(previousPath) === canonicalPath(nextPath)) return
  const manifest = loadManifest()
  const transaction = new FileTransaction()
  transaction.run(() => {
    for (const [name, entry] of Object.entries(manifest.skills)) {
      const active = entry.links[app]
      if (active) {
        if (path.resolve(path.dirname(active)) !== path.resolve(previousPath)) throw new Error(`Unexpected saved directory for '${name}'.`)
        const target = managedPath(getMasterPath(), entry.path)
        if (!fs.existsSync(target)) throw new Error(`Cannot move '${name}': its source is missing.`)
        const destination = path.join(nextPath, getBaseName(active))
        transaction.link(target, destination)
        transaction.removeLink(active, target)
        entry.links[app] = destination
      }
      if (entry.inactive?.[app]) entry.inactive[app] = path.join(nextPath, getBaseName(entry.inactive[app]))
    }
    saveManifest(manifest)
  })
}

export interface SyncResults {
  healthy: string[]
  broken: string[]
  missing: string[]
  fixed: string[]
  orphans: string[]
  failures: Array<{ name: string; error: string }>
}

function linkPathsForInspection(
  app: string,
  saved: string,
  appIdSet?: Set<string>,
  canonicalCache?: Map<string, string>,
  appDirsCache?: Map<string, Array<{ dir: string; realDir: string }>>
): Array<{ link: string; location: string }> {
  const savedDir = path.dirname(saved)
  const baseName = path.basename(saved)
  const savedRealDir = canonicalPath(savedDir, canonicalCache)
  const savedLocation = path.join(savedRealDir, baseName)
  const result: Array<{ link: string; location: string }> = [{ link: saved, location: savedLocation }]
  const seen = new Set<string>([savedLocation])

  const hasApp = appIdSet ? appIdSet.has(app) : getAppIds().includes(app)
  if (!hasApp) return result

  let appDirs = appDirsCache?.get(app)
  if (!appDirs) {
    appDirs = getAppSkillDirs(app).map((dir) => ({ dir, realDir: canonicalPath(dir, canonicalCache) }))
    appDirsCache?.set(app, appDirs)
  }
  for (let i = 0; i < appDirs.length; i += 1) {
    const { dir, realDir } = appDirs[i]
    const location = path.join(realDir, baseName)
    if (seen.has(location)) continue
    seen.add(location)
    result.push({ link: path.join(dir, baseName), location })
  }
  return result
}

export function findOrphans(
  manifest: Manifest,
  canonicalCache: Map<string, string> = new Map(),
  appIds: string[] = getAppIds(),
  appIdSet: Set<string> = new Set(appIds),
  precomputedTracked?: Set<string>,
  appDirsCache?: Map<string, Array<{ dir: string; realDir: string }>>
): OrphanInfo[] {
  let tracked = precomputedTracked
  if (!tracked) {
    tracked = new Set<string>()
    for (const entry of Object.values(manifest.skills)) {
      for (const [app, saved] of Object.entries(entry.links)) {
        for (const item of linkPathsForInspection(app, saved, appIdSet, canonicalCache, appDirsCache)) {
          tracked.add(item.location)
        }
      }
    }
  }
  const orphans: OrphanInfo[] = []
  for (const app of appIds) {
    const seen = new Set<string>()
    const dirs = appDirsCache?.get(app) ?? getAppSkillDirs(app).map((dir) => ({ dir, realDir: canonicalPath(dir, canonicalCache) }))
    for (const { dir, realDir } of dirs) {
      const entries = readDirents(dir).sort(compareDirentNames)
      for (const entry of entries) {
        const name = entry.name
        if (name.startsWith('.')) continue
        const location = path.join(realDir, name)
        if (tracked.has(location) || seen.has(location)) continue
        seen.add(location)
        const item = path.join(dir, name)
        const isSym = entry.isSymbolicLink()
        const metadata = metadataFor(item, isSym ? undefined : entry.isDirectory())
        orphans.push({
          name,
          app,
          path: item,
          isSymlink: isSym,
          description: metadata.description,
          listedChars: metadata.listedChars
        })
      }
    }
    for (const skill of discoverReadOnlySkills(app)) {
      const location = linkLocation(skill.path, canonicalCache)
      if (seen.has(location) || tracked.has(location)) continue
      seen.add(location)
      const metadata = metadataFor(skill.path)
      orphans.push({
        ...skill,
        app,
        isSymlink: isSymlink(skill.path),
        description: metadata.description,
        listedChars: metadata.listedChars,
        readOnly: true
      })
    }
  }
  return orphans
}

export function syncAll(fix = false): SyncResults {
  const manifest = loadManifest()
  const hub = getMasterPath()
  const appIds = getAppIds()
  const appIdSet = new Set(appIds)
  const canonicalCache = new Map<string, string>()
  const appDirsCache = new Map<string, Array<{ dir: string; realDir: string }>>()
  const tracked = new Set<string>()
  const results: SyncResults = { healthy: [], broken: [], missing: [], fixed: [], orphans: [], failures: [] }
  for (const [name, entry] of Object.entries(manifest.skills)) {
    const target = managedPath(hub, entry.path)
    const sourceExists = fs.existsSync(target)
    if (!sourceExists) results.missing.push(`${name}: source missing (${target})`)
    const targetRealPath = sourceExists ? canonicalCache.get(target) : undefined
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const { link, location } of linkPathsForInspection(app, saved, appIdSet, canonicalCache, appDirsCache)) {
        tracked.add(location)
        const label = `${name} → ${app} (${link})`
        if (sourceExists && linkPointsTo(link, target, targetRealPath)) {
          results.healthy.push(label)
          continue
        }
        results.broken.push(label)
        if (fix && sourceExists) {
          try {
            appLinkPaths(app, getBaseName(saved), saved, appIdSet, canonicalCache)
            const transaction = new FileTransaction()
            transaction.run(() => transaction.link(target, link, true))
            results.fixed.push(label)
          } catch (error) { results.failures.push({ name: label, error: error instanceof Error ? error.message : String(error) }) }
        }
      }
    }
  }
  results.orphans = findOrphans(manifest, canonicalCache, appIds, appIdSet, tracked, appDirsCache).map((orphan) => `${orphan.app}: ${orphan.name}`)
  return results
}

export interface SkillInfo {
  name: string
  type: string
  path: string
  hubPath: string
  sourceMissing: boolean
  description: string
  links: Record<string, { path: string; healthy: boolean }>
  inactive: string[]
  id?: string
  tags: string[]
  origin?: SkillOrigin
  issues: SkillIssue[]
  listedChars: number
  fullChars: number
}

function metadataFor(item: string, knownIsDir?: boolean): SkillMetadata {
  return readSkillMetadata(item, knownIsDir ?? isDirectory(item))
}

export interface OrphanInfo {
  name: string
  app: string
  path: string
  isSymlink: boolean
  description?: string
  listedChars?: number
  readOnly?: boolean
  source?: 'plugin' | 'built-in' | 'cli'
}

export interface SkillsData {
  skills: SkillInfo[]
  total: number
  healthy: number
  broken: number
  orphans: number
  orphanDetails: OrphanInfo[]
}

export function getSkillsData(): SkillsData {
  const manifest = loadManifest()
  const hub = getMasterPath()
  const appIds = getAppIds()
  const appIdSet = new Set(appIds)
  const canonicalCache = new Map<string, string>()
  const appDirsCache = new Map<string, Array<{ dir: string; realDir: string }>>()
  const tracked = new Set<string>()
  let healthy = 0
  let broken = 0
  const skills: SkillInfo[] = Object.entries(manifest.skills)
    .sort(([a], [b]) => NAME_COLLATOR.compare(a, b))
    .map(([name, entry]) => {
      const target = managedPath(hub, entry.path)
      const sourceMissing = !fs.existsSync(target)
      const links: SkillInfo['links'] = {}
      const targetRealPath = sourceMissing ? undefined : canonicalCache.get(target)
      for (const [app, saved] of Object.entries(entry.links)) {
        const inspectionPaths = linkPathsForInspection(app, saved, appIdSet, canonicalCache, appDirsCache)
        let isHealthy = !sourceMissing
        for (let i = 0; i < inspectionPaths.length; i += 1) {
          const item = inspectionPaths[i]
          tracked.add(item.location)
          if (isHealthy && !linkPointsTo(item.link, target, targetRealPath)) {
            isHealthy = false
          }
        }
        links[app] = { path: saved, healthy: isHealthy }
        if (isHealthy) healthy++
        else broken++
      }
      const isDir = entry.type === 'directory'
      const metadata = sourceMissing ? null : metadataFor(target, isDir)
      return {
        name,
        type: entry.type,
        path: entry.path,
        hubPath: target,
        sourceMissing,
        description: metadata?.description || '',
        links,
        inactive: Object.keys(entry.inactive || {}),
        id: entry.id,
        tags: entry.tags || [],
        origin: entry.origin,
        issues: metadata ? skillIssues(target, isDir, metadata) : [],
        listedChars: metadata?.listedChars || 0,
        fullChars: metadata?.fullChars || 0
      }
    })
  const orphanDetails = findOrphans(manifest, canonicalCache, appIds, appIdSet, tracked, appDirsCache)
  return { skills, total: skills.length, healthy, broken, orphans: orphanDetails.length, orphanDetails }
}

export function getAppStatus(): Record<
  string,
  { active: number; inactive: number; excluded: boolean }
> {
  const manifest = loadManifest()
  const status: Record<string, { active: number; inactive: number; excluded: boolean }> = {}
  const appIds = getAppIds()
  for (const appName of appIds) {
    status[appName] = { active: 0, inactive: 0, excluded: false }
  }

  for (const entry of Object.values(manifest.skills)) {
    for (const appName of Object.keys(entry.links)) {
      if (status[appName]) status[appName].active++
    }
    if (entry.inactive) {
      for (const appName of Object.keys(entry.inactive)) {
        if (status[appName]) status[appName].inactive++
      }
    }
  }

  for (const appName of appIds) {
    const entry = status[appName]
    entry.excluded = entry.active === 0 && entry.inactive > 0
  }

  return status
}
