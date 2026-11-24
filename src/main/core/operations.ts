import * as path from 'path'
import { randomUUID } from 'crypto'
import * as os from 'os'
import { FileTransaction, canonicalPath, linkLocation, linkPointsTo, managedPath, uniqueLinkPaths, validateName } from './safety'
import { discoverReadOnlySkills, isReadOnlySkillPath } from './discovery'
import * as fs from 'fs-extra'
import {
  DEFAULT_HUB,
  getAppIds,
  detectAppFromPath,
  getAppLinkPaths,
  getAppSkillDirs,
  getMasterPath,
  LEGACY_HUB
} from './config'
import {
  Manifest,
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

function appLinkPaths(app: string, linkName: string, savedPath?: string): string[] {
  validateName(app, 'App identifier')
  validateName(linkName, 'Link name')
  if (!getAppIds().includes(app)) throw new Error(`Unknown app '${app}'. Check Settings before retrying.`)
  const paths = getAppLinkPaths(app, linkName)
  // Only operate on destinations belonging to this app's configured directories.
  if (savedPath && !paths.some((candidate) => path.resolve(candidate) === path.resolve(savedPath))) {
    throw new Error(`The saved link for '${app}' is outside its configured skill directories.`)
  }
  return uniqueLinkPaths(paths)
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

export function importSkill(sourcePath: string, _force: boolean = false): string {
  if (typeof sourcePath !== 'string' || !sourcePath.trim()) throw new Error('Choose a skill file or directory.')
  const expanded = sourcePath.trim().replace(/^~(?=[/\\]|$)/, os.homedir())
  const source = path.resolve(expanded)
  if (isReadOnlySkillPath(source)) throw new Error('This skill is managed by Antigravity or one of its plugins. Copy it outside that installation before importing a separate version.')
  const hub = path.resolve(getMasterPath())
  const realSource = canonicalPath(source), realHub = canonicalPath(hub)
  if (realSource === realHub || realSource.startsWith(realHub + path.sep) || realHub.startsWith(realSource + path.sep)) {
    throw new Error('Choose a skill outside the shared hub, not the hub or its parent directory.')
  }
  if (isSymlink(source)) throw new Error('This path is already a symlink. Choose the original skill file or directory.')
  if (!pathExists(source)) throw new Error(`Source does not exist: ${source}`)
  const stat = fs.statSync(source)
  if (!stat.isDirectory() && !stat.isFile()) throw new Error('Only regular files and directories can be imported.')
  if (!fs.existsSync(path.join(hub, 'manifest.json'))) throw new Error('Initialize your skill hub from Settings before importing.')
  const manifest = loadManifest()
  const isDir = stat.isDirectory()
  const skillName = isDir ? getBaseName(source) : getStem(source).toLowerCase()
  validateName(skillName)
  validateName(getBaseName(source), 'File name')
  const dest = path.join(hub, getBaseName(source))
  if (manifest.skills[skillName] || pathExists(dest)) {
    throw new Error(`A skill named '${skillName}' already exists in the hub. Rename the incoming skill before importing. Both copies have been preserved.`)
  }
  const app = detectAppFromPath(source)
  if (app && !getAppSkillDirs(app).some((dir) => path.resolve(dir) === path.dirname(source))) {
    throw new Error('Select a skill directly inside the app skill directory, not a nested resource.')
  }
  const transaction = new FileTransaction()
  return transaction.run(() => {
    transaction.move(source, dest)
    addSkill(manifest, skillName, isDir ? 'directory' : 'file', getBaseName(dest) + (isDir ? '/' : ''))
    if (app) {
      const paths = appLinkPaths(app, getBaseName(source))
      for (const link of paths) transaction.link(dest, link)
      addLink(manifest, skillName, app, paths[0])
    } else {
      transaction.link(dest, source)
      manifest.skills[skillName].sourceLinks = [source]
    }
    saveManifest(manifest)
    return skillName
  })
}

export interface BatchResult {
  count: number
  failures: Array<{ name: string; error: string }>
}

export function importAll(appFilter?: string): BatchResult & { imported: string[] } {
  loadManifest()
  const apps = appFilter ? [appFilter] : getAppIds()
  if (apps.some((app) => !getAppIds().includes(app))) throw new Error('Unknown app. Check Settings before importing.')
  const imported: string[] = []
  const failures: BatchResult['failures'] = []
  const visited = new Set<string>()
  for (const app of apps) {
    for (const dir of getAppSkillDirs(app)) {
      const location = canonicalPath(dir)
      if (visited.has(location)) continue
      visited.add(location)
      for (const name of listDir(dir).sort()) {
        if (name.startsWith('.') || isSymlink(path.join(dir, name))) continue
        try { imported.push(importSkill(path.join(dir, name))) }
        catch (error) { failures.push({ name: `${app}: ${name}`, error: error instanceof Error ? error.message : String(error) }) }
      }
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
  if (!getAppIds().includes(app)) throw new Error(`Unknown app '${app}'.`)
  const manifest = loadManifest()
  const result: BatchResult = { count: 0, failures: [] }
  for (const [name, entry] of Object.entries(manifest.skills)) {
    if (!(paused ? entry.links[app] : entry.inactive?.[app])) continue
    try {
      if (paused) deactivateSkill(name, app)
      else activateSkill(name, app)
      result.count++
    } catch (error) { result.failures.push({ name, error: error instanceof Error ? error.message : String(error) }) }
  }
  return result
}

export function removeSkillEntirely(skillName: string): void {
  validateName(skillName)
  const hub = getMasterPath()
  const manifest = loadManifest()
  const entry = manifest.skills[skillName]
  if (!entry) throw new Error(`Skill '${skillName}' not found in the hub.`)
  const target = managedPath(hub, entry.path)
  const transaction = new FileTransaction()
  transaction.run(() => {
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of appLinkPaths(app, getBaseName(saved), saved)) transaction.removeLink(link, target)
    }
    for (const link of entry.sourceLinks || []) transaction.removeLink(link, target)
    // Retain the source and its metadata for manual recovery instead of deleting it.
    if (pathExists(target)) {
      const trash = path.join(hub, '.trash', `${Date.now()}-${randomUUID()}`)
      ensureDir(trash)
      fs.writeJsonSync(path.join(trash, 'entry.json'), { name: skillName, entry }, { spaces: 2 })
      transaction.move(target, path.join(trash, getBaseName(target)))
    }
    removeSkill(manifest, skillName)
    saveManifest(manifest)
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

function linkPathsForInspection(app: string, saved: string): string[] {
  return uniqueLinkPaths([saved, ...(getAppIds().includes(app) ? getAppLinkPaths(app, getBaseName(saved)) : [])])
}

function findOrphans(manifest: Manifest): OrphanInfo[] {
  const tracked = new Set<string>()
  for (const entry of Object.values(manifest.skills)) {
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of linkPathsForInspection(app, saved)) tracked.add(linkLocation(link))
    }
  }
  const orphans: OrphanInfo[] = []
  for (const app of getAppIds()) {
    const seen = new Set<string>()
    for (const dir of getAppSkillDirs(app)) {
      for (const name of listDir(dir).sort()) {
        const item = path.join(dir, name)
        const location = linkLocation(item)
        if (name.startsWith('.') || tracked.has(location) || seen.has(location)) continue
        seen.add(location)
        orphans.push({ name, app, path: item, isSymlink: isSymlink(item), description: getSkillDescription(item) })
      }
    }
    for (const skill of discoverReadOnlySkills(app)) {
      const location = linkLocation(skill.path)
      if (seen.has(location) || tracked.has(location)) continue
      seen.add(location)
      orphans.push({ ...skill, app, isSymlink: isSymlink(skill.path), description: getSkillDescription(skill.path), readOnly: true })
    }
  }
  return orphans
}

export function syncAll(fix = false): SyncResults {
  const manifest = loadManifest()
  const results: SyncResults = { healthy: [], broken: [], missing: [], fixed: [], orphans: [], failures: [] }
  for (const [name, entry] of Object.entries(manifest.skills)) {
    const target = managedPath(getMasterPath(), entry.path)
    const sourceExists = fs.existsSync(target)
    if (!sourceExists) results.missing.push(`${name}: source missing (${target})`)
    for (const [app, saved] of Object.entries(entry.links)) {
      for (const link of linkPathsForInspection(app, saved)) {
        const label = `${name} → ${app} (${link})`
        if (sourceExists && linkPointsTo(link, target)) { results.healthy.push(label); continue }
        results.broken.push(label)
        if (fix && sourceExists) {
          try {
            appLinkPaths(app, getBaseName(saved), saved)
            const transaction = new FileTransaction()
            transaction.run(() => transaction.link(target, link, true))
            results.fixed.push(label)
          } catch (error) { results.failures.push({ name: label, error: error instanceof Error ? error.message : String(error) }) }
        }
      }
    }
  }
  results.orphans = findOrphans(manifest).map((orphan) => `${orphan.app}: ${orphan.name}`)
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
}

const SKILL_MARKDOWN_FILENAMES = ['SKILL.md', 'Skill.md', 'skill.md']

function normalizeDescription(value: string): string {
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function foldDescriptionLines(lines: string[], mode: 'folded' | 'literal'): string {
  if (mode === 'literal') {
    return lines.join('\n').trim()
  }

  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .trim()
}

function extractFrontmatterDescription(frontmatter: string): string {
  const lines = frontmatter.split(/\r?\n/)

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const match = line.match(/^description:\s*(.*)$/i)
    if (!match) {
      continue
    }

    const rawValue = match[1] || ''
    const blockScalarMatch = rawValue.match(/^([>|])[-+]?\s*$/)
    if (!blockScalarMatch) {
      return normalizeDescription(rawValue)
    }

    const mode = blockScalarMatch[1] === '|' ? 'literal' : 'folded'
    const descriptionLines: string[] = []

    for (let nextIndex = index + 1; nextIndex < lines.length; nextIndex += 1) {
      const nextLine = lines[nextIndex]

      if (!nextLine.trim()) {
        if (descriptionLines.length > 0) {
          descriptionLines.push('')
        }
        continue
      }

      const indentMatch = nextLine.match(/^(\s+)(.*)$/)
      if (!indentMatch) {
        break
      }

      descriptionLines.push(indentMatch[2])
      index = nextIndex
    }

    return foldDescriptionLines(descriptionLines, mode)
  }

  return ''
}

function extractDescriptionFromMarkdown(content: string): string {
  const frontmatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (frontmatterMatch) {
    const description = extractFrontmatterDescription(frontmatterMatch[1])
    if (description) {
      return description
    }
  }

  const body = frontmatterMatch ? content.slice(frontmatterMatch[0].length) : content
  const lines = body.split(/\r?\n/)
  const paragraph: string[] = []
  let inCodeBlock = false

  for (const rawLine of lines) {
    const line = rawLine.trim()

    if (line.startsWith('```')) {
      inCodeBlock = !inCodeBlock
      continue
    }

    if (inCodeBlock || !line) {
      if (paragraph.length > 0) {
        break
      }
      continue
    }

    if (line.startsWith('#')) {
      if (paragraph.length > 0) {
        break
      }
      continue
    }

    paragraph.push(line)
  }

  return paragraph.join(' ').trim()
}

const descriptionCache = new Map<string, { stamp: string; description: string }>()

function getSkillDescription(masterItem: string): string {
  const candidateFiles = isDirectory(masterItem)
    ? SKILL_MARKDOWN_FILENAMES.map((fileName) => path.join(masterItem, fileName))
    : [masterItem]

  for (const candidateFile of candidateFiles) {
    if (!pathExists(candidateFile) || isDirectory(candidateFile)) {
      continue
    }

    try {
      const stat = fs.statSync(candidateFile)
      if (!stat.isFile()) continue
      const stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`
      const cached = descriptionCache.get(candidateFile)
      if (cached?.stamp === stamp) return cached.description
      const buffer = Buffer.alloc(Math.min(stat.size, 256 * 1024))
      const fd = fs.openSync(candidateFile, 'r')
      let bytes: number
      try { bytes = fs.readSync(fd, buffer, 0, buffer.length, 0) } finally { fs.closeSync(fd) }
      const description = extractDescriptionFromMarkdown(buffer.subarray(0, bytes).toString('utf8')).slice(0, 4000)
      if (descriptionCache.size >= 512) descriptionCache.delete(descriptionCache.keys().next().value!)
      descriptionCache.set(candidateFile, { stamp, description })
      if (description) {
        return description
      }
    } catch {
      // Ignore unreadable skill docs and continue without a description.
    }
  }

  return ''
}

export interface OrphanInfo {
  name: string
  app: string
  path: string
  isSymlink: boolean
  description?: string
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
  let healthy = 0
  let broken = 0
  const skills: SkillInfo[] = Object.entries(manifest.skills)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, entry]) => {
      const target = managedPath(hub, entry.path)
      const sourceMissing = !fs.existsSync(target)
      const links: SkillInfo['links'] = {}
      for (const [app, saved] of Object.entries(entry.links)) {
        const isHealthy = !sourceMissing && linkPathsForInspection(app, saved).every((link) => linkPointsTo(link, target))
        links[app] = { path: saved, healthy: isHealthy }
        if (isHealthy) healthy++
        else broken++
      }
      return { name, type: entry.type, path: entry.path, hubPath: target, sourceMissing,
        description: sourceMissing ? '' : getSkillDescription(target), links, inactive: Object.keys(entry.inactive || {}) }
    })
  const orphanDetails = findOrphans(manifest)
  return { skills, total: skills.length, healthy, broken, orphans: orphanDetails.length, orphanDetails }
}

export function getAppStatus(): Record<
  string,
  { active: number; inactive: number; excluded: boolean }
> {
  const manifest = loadManifest()
  const status: Record<string, { active: number; inactive: number; excluded: boolean }> = {}

  for (const appName of getAppIds()) {
    let activeCount = 0
    let inactiveCount = 0

    for (const entry of Object.values(manifest.skills)) {
      if (entry.links[appName]) activeCount++
      if (entry.inactive?.[appName]) inactiveCount++
    }

    status[appName] = {
      active: activeCount,
      inactive: inactiveCount,
      excluded: activeCount === 0 && inactiveCount > 0
    }
  }

  return status
}
