import * as path from 'path'
import * as fs from 'fs-extra'
import {
  APP_REGISTRY,
  DEFAULT_HUB,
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
  activateLink,
  deactivateLink,
  loadManifest,
  removeLink,
  removeSkill,
  renameSkill as manifestRenameSkill,
  saveManifest
} from './manifest'
import {
  createSymlink,
  ensureDir,
  getBaseName,
  getStem,
  isDirectory,
  isSymlink,
  moveItem,
  pathExists,
  resolveSymlink,
  safeRemove,
  listDir
} from './platform'

const MANIFEST_VERSION = 1

function createOrReplaceSymlink(masterItem: string, linkPath: string): void {
  ensureDir(path.dirname(linkPath))

  if (isSymlink(linkPath)) {
    if (resolveSymlink(linkPath) === fs.realpathSync(masterItem)) {
      return
    }
    fs.unlinkSync(linkPath)
  } else if (pathExists(linkPath)) {
    safeRemove(linkPath)
  }

  createSymlink(masterItem, linkPath)
}

function createAppLinks(masterItem: string, app: string, linkName: string): string {
  const linkPaths = getAppLinkPaths(app, linkName)

  for (const linkPath of linkPaths) {
    createOrReplaceSymlink(masterItem, linkPath)
  }

  return linkPaths[0]
}

function removeAppLinks(app: string, linkName: string): void {
  for (const linkPath of getAppLinkPaths(app, linkName)) {
    if (isSymlink(linkPath)) {
      fs.unlinkSync(linkPath)
    }
  }
}

function loadManifestFromPath(manifestFile: string): Manifest {
  try {
    if (fs.existsSync(manifestFile)) {
      return fs.readJsonSync(manifestFile) as Manifest
    }
  } catch {
    // ignore corrupt legacy manifests and continue with a best-effort import
  }
  return { version: MANIFEST_VERSION, skills: {} }
}

function saveManifestToPath(manifestFile: string, manifest: Manifest): void {
  ensureDir(path.dirname(manifestFile))
  const tempPath = manifestFile + '.tmp'
  fs.writeJsonSync(tempPath, manifest, { spaces: 2 })
  fs.renameSync(tempPath, manifestFile)
}

function nextBackupPath(root: string, itemName: string): string {
  const parsed = path.parse(itemName)
  let candidate = path.join(root, itemName)
  let counter = 1

  while (pathExists(candidate)) {
    candidate = path.join(root, `${parsed.name}-${counter}${parsed.ext}`)
    counter += 1
  }

  return candidate
}

function mergeManifestEntries(target: Manifest, source: Manifest): Manifest {
  for (const [skillName, legacyEntry] of Object.entries(source.skills)) {
    const currentEntry = target.skills[skillName]
    if (!currentEntry) {
      target.skills[skillName] = legacyEntry
      continue
    }

    for (const [app, linkPath] of Object.entries(legacyEntry.links || {})) {
      if (!currentEntry.links[app]) {
        currentEntry.links[app] = linkPath
      }
    }

    const currentInactive = currentEntry.inactive || {}
    const legacyInactive = legacyEntry.inactive || {}
    for (const [app, linkPath] of Object.entries(legacyInactive)) {
      if (!currentInactive[app]) {
        currentInactive[app] = linkPath
      }
    }

    if (Object.keys(currentInactive).length > 0) {
      currentEntry.inactive = currentInactive
    }
  }

  return target
}

function relinkManifestLinks(hubPath: string, manifest: Manifest): void {
  for (const entry of Object.values(manifest.skills)) {
    const masterItem = path.join(hubPath, entry.path.replace(/\/$/, ''))
    if (!fs.existsSync(masterItem)) {
      continue
    }

    for (const linkPath of Object.values(entry.links || {})) {
      try {
        if (isSymlink(linkPath)) {
          fs.unlinkSync(linkPath)
        } else if (pathExists(linkPath)) {
          continue
        }

        ensureDir(path.dirname(linkPath))
        createSymlink(masterItem, linkPath)
      } catch {
        // leave unrecoverable links for a later manual repair pass
      }
    }
  }
}

function mergeHubContents(
  sourceHub: string,
  targetHub: string,
  backupFolderName: string
): void {
  ensureDir(targetHub)

  const backupRoot = path.join(targetHub, backupFolderName)
  ensureDir(backupRoot)

  const sourceManifestFile = path.join(sourceHub, 'manifest.json')
  const targetManifestFile = path.join(targetHub, 'manifest.json')
  const mergedManifest = mergeManifestEntries(
    loadManifestFromPath(targetManifestFile),
    loadManifestFromPath(sourceManifestFile)
  )

  for (const itemName of listDir(sourceHub)) {
    if (itemName === 'manifest.json') {
      continue
    }

    const sourceItem = path.join(sourceHub, itemName)
    const targetItem = path.join(targetHub, itemName)

    if (!pathExists(targetItem)) {
      moveItem(sourceItem, targetItem)
      continue
    }

    moveItem(sourceItem, nextBackupPath(backupRoot, itemName))
  }

  saveManifestToPath(targetManifestFile, mergedManifest)
  relinkManifestLinks(targetHub, mergedManifest)
}

function validateHubMove(currentHub: string, nextHub: string): void {
  if (currentHub === nextHub) {
    return
  }

  if (
    nextHub.startsWith(currentHub + path.sep) ||
    currentHub.startsWith(nextHub + path.sep)
  ) {
    throw new Error(
      'Hub directory cannot be moved into itself or one of its parent directories.'
    )
  }
}

function migrateLegacyHubIfNeeded(): void {
  const hub = getMasterPath()

  if (process.env['SKM_HUB'] || hub !== DEFAULT_HUB) {
    return
  }

  if (!fs.existsSync(LEGACY_HUB) || hub === LEGACY_HUB) {
    return
  }

  if (!fs.existsSync(hub)) {
    fs.moveSync(LEGACY_HUB, hub, { overwrite: false })
    relinkManifestLinks(hub, loadManifestFromPath(path.join(hub, 'manifest.json')))
    return
  }

  mergeHubContents(LEGACY_HUB, hub, '.legacy-agents-backup')
  fs.removeSync(LEGACY_HUB)
}

export function moveHubDirectory(targetPath: string): string {
  const currentHub = path.resolve(getMasterPath())
  const nextHub = path.resolve(targetPath)

  validateHubMove(currentHub, nextHub)

  if (currentHub === nextHub) {
    ensureDir(nextHub)
    saveManifestToPath(
      path.join(nextHub, 'manifest.json'),
      loadManifestFromPath(path.join(nextHub, 'manifest.json'))
    )
    return nextHub
  }

  if (!pathExists(currentHub)) {
    ensureDir(nextHub)
    saveManifestToPath(
      path.join(nextHub, 'manifest.json'),
      loadManifestFromPath(path.join(nextHub, 'manifest.json'))
    )
    return nextHub
  }

  if (!pathExists(nextHub)) {
    fs.moveSync(currentHub, nextHub, { overwrite: false })
    relinkManifestLinks(nextHub, loadManifestFromPath(path.join(nextHub, 'manifest.json')))
    return nextHub
  }

  mergeHubContents(currentHub, nextHub, '.hub-migration-backup')
  fs.removeSync(currentHub)
  return nextHub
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

export function importSkill(sourcePath: string, force: boolean = false): string {
  const source = path.resolve(sourcePath)

  if (isSymlink(source)) {
    throw new Error(
      `Source is already a symlink: ${source}\nIt may already be managed by skm.`
    )
  }

  if (!pathExists(source)) {
    throw new Error(`Source does not exist: ${source}`)
  }

  const app = detectAppFromPath(source)
  const isDir = isDirectory(source)
  const skillName = isDir ? getBaseName(source) : getStem(source).toLowerCase()
  const hub = getMasterPath()

  if (!fs.existsSync(hub)) {
    throw new Error("Master repository not initialized. Run init first.")
  }

  const dest = path.join(hub, getBaseName(source))

  if (pathExists(dest)) {
    if (!force) {
      throw new Error(`'${dest}' already exists in master repo.`)
    }
    safeRemove(dest)
  }

  moveItem(source, dest)

  const manifest = loadManifest()
  const skillType = isDir ? 'directory' : 'file'
  const relPath = isDir ? `${getBaseName(dest)}/` : getBaseName(dest)

  if (!manifest.skills[skillName]) {
    addSkill(manifest, skillName, skillType, relPath)
  }

  if (app) {
    const linkPath = createAppLinks(dest, app, getBaseName(source))
    addLink(manifest, skillName, app, linkPath)
  } else {
    createSymlink(dest, source)
  }

  saveManifest(manifest)
  return skillName
}

export function importAll(appFilter?: string): string[] {
  const hub = getMasterPath()
  if (!fs.existsSync(hub)) {
    throw new Error("Master repository not initialized. Run init first.")
  }

  let manifest = loadManifest()
  const appsToScan = appFilter ? [appFilter] : Object.keys(APP_REGISTRY)
  const imported: string[] = []

  for (const appName of appsToScan) {
    for (const appDir of getAppSkillDirs(appName)) {
      if (!fs.existsSync(appDir)) continue

      const items = listDir(appDir).sort()
      for (const itemName of items) {
        if (itemName.startsWith('.')) continue

        const itemPath = path.join(appDir, itemName)
        if (isSymlink(itemPath)) continue

        const skillName = itemName

        if (manifest.skills[skillName]) {
          const masterItem = path.join(
            hub,
            manifest.skills[skillName].path.replace(/\/$/, '')
          )
          const linkPath = createAppLinks(masterItem, appName, itemName)
          addLink(manifest, skillName, appName, linkPath)
          saveManifest(manifest)
          imported.push(skillName)
          continue
        }

        try {
          const name = importSkill(itemPath, true)
          imported.push(name)
          manifest = loadManifest()
        } catch {
          // skip items that fail to import
        }
      }
    }
  }

  return imported
}

export function linkSkill(
  skillName: string,
  app: string,
  alias?: string
): string {
  const hub = getMasterPath()
  const manifest = loadManifest()

  if (!manifest.skills[skillName]) {
    throw new Error(
      `Skill '${skillName}' not found in master repo. Available: ${Object.keys(manifest.skills).join(', ') || '(none)'}`
    )
  }

  const skillEntry = manifest.skills[skillName]
  const masterItem = path.join(hub, skillEntry.path.replace(/\/$/, ''))

  if (!fs.existsSync(masterItem)) {
    throw new Error(`Master skill path does not exist: ${masterItem}`)
  }

  const linkName = alias || getBaseName(masterItem)
  const linkPath = createAppLinks(masterItem, app, linkName)
  addLink(manifest, skillName, app, linkPath)
  saveManifest(manifest)

  return linkPath
}

export function unlinkSkill(skillName: string, app: string): void {
  const manifest = loadManifest()

  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }

  const links = manifest.skills[skillName].links || {}
  if (!links[app]) return

  const linkPath = links[app]
  removeAppLinks(app, getBaseName(linkPath))

  removeLink(manifest, skillName, app)
  saveManifest(manifest)
}

export function deactivateSkill(skillName: string, app: string): void {
  const manifest = loadManifest()

  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }

  const links = manifest.skills[skillName].links || {}
  if (!links[app]) {
    throw new Error(`No active link for '${skillName}' in '${app}'`)
  }

  const linkPath = links[app]
  removeAppLinks(app, getBaseName(linkPath))

  deactivateLink(manifest, skillName, app)
  saveManifest(manifest)
}

export function activateSkill(skillName: string, app: string): void {
  const hub = getMasterPath()
  const manifest = loadManifest()

  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }

  const entry = manifest.skills[skillName]
  const inactive = entry.inactive || {}
  if (!inactive[app]) {
    throw new Error(`No inactive link for '${skillName}' in '${app}'`)
  }

  const linkPath = inactive[app]
  const masterItem = path.join(hub, entry.path.replace(/\/$/, ''))

  if (!fs.existsSync(masterItem)) {
    throw new Error(`Master path missing: ${masterItem}`)
  }

  createAppLinks(masterItem, app, getBaseName(linkPath))

  activateLink(manifest, skillName, app)
  saveManifest(manifest)
}

export function removeSkillEntirely(skillName: string): void {
  const hub = getMasterPath()
  const manifest = loadManifest()

  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }

  const skillEntry = manifest.skills[skillName]

  // Remove all active symlinks
  for (const [app, linkStr] of Object.entries(skillEntry.links || {})) {
    removeAppLinks(app, getBaseName(linkStr))
  }

  // Remove inactive symlinks too
  for (const [app, linkStr] of Object.entries(skillEntry.inactive || {})) {
    removeAppLinks(app, getBaseName(linkStr))
  }

  // Remove from master repo
  const masterItem = path.join(hub, skillEntry.path.replace(/\/$/, ''))
  if (pathExists(masterItem)) {
    safeRemove(masterItem)
  }

  removeSkill(manifest, skillName)
  saveManifest(manifest)
}

export function renameSkillOp(oldName: string, newName: string): void {
  const hub = getMasterPath()
  const manifest = loadManifest()

  if (!manifest.skills[oldName]) {
    throw new Error(`Skill '${oldName}' not found in manifest`)
  }
  if (manifest.skills[newName]) {
    throw new Error(`Skill '${newName}' already exists in manifest`)
  }

  const skillEntry = manifest.skills[oldName]
  const oldPath = path.join(hub, skillEntry.path.replace(/\/$/, ''))

  if (!fs.existsSync(oldPath)) {
    throw new Error(`Master path does not exist: ${oldPath}`)
  }

  const newPath = path.join(hub, newName)
  fs.renameSync(oldPath, newPath)

  // Update all symlinks
  for (const [app, linkStr] of Object.entries(skillEntry.links || {})) {
    removeAppLinks(app, getBaseName(linkStr))
    const newLinkPath = createAppLinks(newPath, app, newName)
    skillEntry.links[app] = newLinkPath
  }

  const renamedManifest = manifestRenameSkill(manifest, oldName, newName)
  renamedManifest.skills[newName].links = skillEntry.links
  saveManifest(manifest)
}

export interface SyncResults {
  healthy: string[]
  broken: string[]
  missing: string[]
  fixed: string[]
  orphans: string[]
}

export function syncAll(fix: boolean = false): SyncResults {
  const manifest = loadManifest()
  const hub = getMasterPath()

  const results: SyncResults = {
    healthy: [],
    broken: [],
    missing: [],
    fixed: [],
    orphans: []
  }

  for (const [skillName, entry] of Object.entries(manifest.skills)) {
    const masterItem = path.join(hub, entry.path.replace(/\/$/, ''))
    if (!fs.existsSync(masterItem)) {
      results.missing.push(`${skillName}: master path missing (${masterItem})`)
      continue
    }

    for (const [app, linkStr] of Object.entries(entry.links || {})) {
      const label = `${skillName} → ${app} (${linkStr})`

      if (isSymlink(linkStr)) {
        if (resolveSymlink(linkStr) === fs.realpathSync(masterItem)) {
          results.healthy.push(label)
        } else {
          results.broken.push(`${label} [points to wrong target]`)
          if (fix) {
            fs.unlinkSync(linkStr)
            createSymlink(masterItem, linkStr)
            results.fixed.push(label)
          }
        }
      } else if (pathExists(linkStr)) {
        results.broken.push(`${label} [exists but not a symlink]`)
      } else {
        results.broken.push(`${label} [symlink missing]`)
        if (fix) {
          ensureDir(path.dirname(linkStr))
          createSymlink(masterItem, linkStr)
          results.fixed.push(label)
        }
      }

      for (const mirrorLinkPath of getAppLinkPaths(app, getBaseName(linkStr))) {
        if (path.resolve(mirrorLinkPath) === path.resolve(linkStr)) continue

        const mirrorLabel = `${skillName} → ${app} (${mirrorLinkPath})`
        if (isSymlink(mirrorLinkPath)) {
          if (resolveSymlink(mirrorLinkPath) === fs.realpathSync(masterItem)) {
            results.healthy.push(mirrorLabel)
          } else {
            results.broken.push(`${mirrorLabel} [points to wrong target]`)
            if (fix) {
              fs.unlinkSync(mirrorLinkPath)
              createSymlink(masterItem, mirrorLinkPath)
              results.fixed.push(mirrorLabel)
            }
          }
        } else if (pathExists(mirrorLinkPath)) {
          results.broken.push(`${mirrorLabel} [exists but not a symlink]`)
        } else {
          results.broken.push(`${mirrorLabel} [symlink missing]`)
          if (fix) {
            ensureDir(path.dirname(mirrorLinkPath))
            createSymlink(masterItem, mirrorLinkPath)
            results.fixed.push(mirrorLabel)
          }
        }
      }
    }
  }

  // Scan for orphans
  const trackedLinks = new Set<string>()
  for (const entry of Object.values(manifest.skills)) {
    for (const linkStr of Object.values(entry.links || {})) {
      try {
        trackedLinks.add(fs.realpathSync(linkStr))
      } catch {
        // broken symlink
      }
    }
  }

  for (const app of Object.keys(APP_REGISTRY)) {
    for (const appDir of getAppSkillDirs(app)) {
      if (!fs.existsSync(appDir)) continue
      for (const itemName of listDir(appDir)) {
        if (itemName.startsWith('.')) continue
        const itemPath = path.join(appDir, itemName)
        try {
          const resolved = fs.realpathSync(itemPath)
          if (!trackedLinks.has(resolved)) {
            results.orphans.push(`${app}: ${itemName}`)
          }
        } catch {
          results.orphans.push(`${app}: ${itemName}`)
        }
      }
    }
  }

  return results
}

export interface SkillInfo {
  name: string
  type: string
  path: string
  hubPath: string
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

function getSkillDescription(masterItem: string): string {
  const candidateFiles = isDirectory(masterItem)
    ? SKILL_MARKDOWN_FILENAMES.map((fileName) => path.join(masterItem, fileName))
    : [masterItem]

  for (const candidateFile of candidateFiles) {
    if (!pathExists(candidateFile) || isDirectory(candidateFile)) {
      continue
    }

    try {
      const description = extractDescriptionFromMarkdown(
        fs.readFileSync(candidateFile, 'utf8')
      )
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
  const syncResults = syncAll(false)

  let manifestDirty = false
  const skills: SkillInfo[] = []
  for (const [name, entry] of Object.entries(manifest.skills).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const masterItem = path.join(hub, entry.path.replace(/\/$/, ''))

    // Auto-prune entries whose hub source and all links are gone
    if (!fs.existsSync(masterItem)) {
      const anyLinkAlive = Object.values(entry.links || {}).some((l) => pathExists(l))
      const anyInactiveAlive = Object.values(entry.inactive || {}).some((l) => pathExists(l))
      if (!anyLinkAlive && !anyInactiveAlive) {
        delete manifest.skills[name]
        manifestDirty = true
        continue
      }
      // Hub source gone but some links remain — skip from display
      continue
    }

    const linksOut: Record<string, { path: string; healthy: boolean }> = {}

    for (const [appName, linkStr] of Object.entries(entry.links || {})) {
      let healthy = false
      try {
        healthy =
          isSymlink(linkStr) &&
          resolveSymlink(linkStr) === fs.realpathSync(masterItem)
      } catch {
        // broken
      }
      linksOut[appName] = { path: linkStr, healthy }
    }

    skills.push({
      name,
      type: entry.type || 'directory',
      path: entry.path || '',
      hubPath: masterItem,
      description: getSkillDescription(masterItem),
      links: linksOut,
      inactive: Object.keys(entry.inactive || {})
    })
  }

  if (manifestDirty) {
    saveManifest(manifest)
  }

  // Build orphan data
  const reloadedManifest = loadManifest()
  const trackedLinks = new Set<string>()
  for (const entry of Object.values(reloadedManifest.skills)) {
    for (const linkStr of Object.values(entry.links || {})) {
      try {
        trackedLinks.add(fs.realpathSync(linkStr))
      } catch {
        // broken
      }
    }
  }

  const orphanDetails: OrphanInfo[] = []
  for (const appName of Object.keys(APP_REGISTRY)) {
    for (const appDir of getAppSkillDirs(appName)) {
      if (!fs.existsSync(appDir)) continue
      for (const itemName of listDir(appDir).sort()) {
        if (itemName.startsWith('.')) continue
        const itemPath = path.join(appDir, itemName)
        const itemIsSymlink = isSymlink(itemPath)
        try {
          if (itemIsSymlink && trackedLinks.has(fs.realpathSync(itemPath))) continue
        } catch {
          // broken symlink
        }
        orphanDetails.push({
          name: itemName,
          app: appName,
          path: itemPath,
          isSymlink: itemIsSymlink
        })
      }
    }
  }

  return {
    skills,
    total: skills.length,
    healthy: syncResults.healthy.length,
    broken: syncResults.broken.length,
    orphans: orphanDetails.length,
    orphanDetails
  }
}

export function getAppStatus(): Record<
  string,
  { active: number; inactive: number; excluded: boolean }
> {
  const manifest = loadManifest()
  const status: Record<string, { active: number; inactive: number; excluded: boolean }> = {}

  for (const appName of Object.keys(APP_REGISTRY)) {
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
