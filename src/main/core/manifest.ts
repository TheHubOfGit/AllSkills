import * as fs from 'fs-extra'
import * as path from 'path'
import { getMasterPath } from './config'
import { randomUUID } from 'crypto'
import { managedPath, validateName } from './safety'

const MANIFEST_VERSION = 1

export interface SkillOrigin {
  type: 'github'
  repo: string
  /** Branch or tag to follow. Empty follows the repository's default branch. */
  ref: string
  path: string
  commit: string
  /** Git tree hash of the installed folder, so unrelated commits are ignored. */
  tree: string
  installedAt: string
  skippedTree?: string
}

/** Which skills are on in which apps. Keys are skill IDs. */
export type Selection = Record<string, string[]>

export interface Profile {
  id: string
  name: string
  apps: string[]
  skills: Selection
}

export interface SkillEntry {
  /** Stable across renames, removal and restore. Added on the next save. */
  id?: string
  tags?: string[]
  origin?: SkillOrigin
  type: string
  path: string
  links: Record<string, string>
  inactive?: Record<string, string>
  sourceLinks?: string[]
}

export interface Manifest {
  version: number
  skills: Record<string, SkillEntry>
  profiles?: Profile[]
  activeProfile?: string
  /** State before the last profile switch, for switching back. */
  previousSelection?: { apps: string[]; skills: Selection; profile?: string }
}

function manifestPath(): string {
  return path.join(getMasterPath(), 'manifest.json')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isSelection(value: unknown): value is Selection {
  return isRecord(value) && Object.values(value).every(isStringArray)
}

function validateLibraryMetadata(value: Record<string, unknown>): void {
  if (value.profiles !== undefined) {
    if (!Array.isArray(value.profiles)) throw new Error('Invalid profiles.')
    const ids = new Set<string>()
    for (const profile of value.profiles) {
      if (!isRecord(profile) || typeof profile.id !== 'string' || typeof profile.name !== 'string' ||
        !isStringArray(profile.apps) || !isSelection(profile.skills) || ids.has(profile.id)) {
        throw new Error('Invalid profile entry.')
      }
      ids.add(profile.id)
    }
  }
  if (value.activeProfile !== undefined && typeof value.activeProfile !== 'string') throw new Error('Invalid active profile.')
  const previous = value.previousSelection
  if (previous !== undefined && (!isRecord(previous) || !isStringArray(previous.apps) || !isSelection(previous.skills))) {
    throw new Error('Invalid previous profile selection.')
  }
}

function validateEntryMetadata(name: string, entry: Record<string, unknown>, ids: Set<string>): void {
  if (entry.id !== undefined) {
    if (typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)) throw new Error(`Invalid or repeated ID for '${name}'.`)
    ids.add(entry.id)
  }
  if (entry.tags !== undefined && !isStringArray(entry.tags)) throw new Error(`Invalid tags for '${name}'.`)
  const origin = entry.origin
  if (origin !== undefined && (!isRecord(origin) || origin.type !== 'github' ||
    [origin.repo, origin.ref, origin.path, origin.commit, origin.tree].some((field) => typeof field !== 'string'))) {
    throw new Error(`Invalid source information for '${name}'.`)
  }
}

export function ensureSkillIds(manifest: Manifest): void {
  for (const entry of Object.values(manifest.skills)) entry.id ??= randomUUID()
}

export function validateManifest(value: unknown): asserts value is Manifest {
  if (!isRecord(value) || value.version !== MANIFEST_VERSION || !isRecord(value.skills)) {
    throw new Error('Unsupported or invalid manifest format. Expected version 1 and a skills object.')
  }
  validateLibraryMetadata(value)
  const ids = new Set<string>()
  const sources = new Set<string>()
  const activeLinks = new Set<string>()
  for (const [name, entry] of Object.entries(value.skills)) {
    validateName(name)
    if (!isRecord(entry) || !['file', 'directory'].includes(String(entry.type)) || typeof entry.path !== 'string') {
      throw new Error(`Invalid manifest entry for '${name}'.`)
    }
    validateEntryMetadata(name, entry, ids)
    const source = managedPath('/', entry.path)
    if (sources.has(source)) throw new Error(`Multiple skills reference the same source: '${entry.path}'.`)
    sources.add(source)
    if (entry.sourceLinks !== undefined && (!Array.isArray(entry.sourceLinks) || entry.sourceLinks.some((link) => typeof link !== 'string' || !path.isAbsolute(link) || link.includes('\0')))) {
      throw new Error(`Invalid original source links for '${name}'.`)
    }
    for (const links of [entry.links, entry.inactive ?? {}]) {
      if (!isRecord(links)) throw new Error(`Invalid links for '${name}'.`)
      for (const [app, link] of Object.entries(links)) {
        validateName(app, 'App identifier')
        if (typeof link !== 'string' || !path.isAbsolute(link) || link.includes('\0')) {
          throw new Error(`Invalid link path for '${name}' in '${app}'.`)
        }
      }
    }
    for (const link of [...Object.values(entry.links as Record<string, string>), ...(entry.sourceLinks as string[] ?? [])]) {
      const normalized = path.normalize(link)
      if (activeLinks.has(normalized)) throw new Error(`Multiple active connections reference '${link}'.`)
      activeLinks.add(normalized)
    }
  }
}

export function loadManifestFile(mp: string): Manifest {
  if (!fs.existsSync(mp)) return { version: MANIFEST_VERSION, skills: {} }
  try {
    const data: unknown = fs.readJsonSync(mp)
    validateManifest(data)
    return data
  } catch (error) {
    throw new Error(`Cannot read ${mp}: ${error instanceof Error ? error.message : String(error)} Your manifest has been preserved. Restore a valid copy from manifest.json.bak if needed.`)
  }
}

export function loadManifest(): Manifest { return loadManifestFile(manifestPath()) }

export function saveManifestFile(mp: string, data: Manifest): void {
  ensureSkillIds(data)
  validateManifest(data)
  fs.ensureDirSync(path.dirname(mp))
  const tmpPath = `${mp}.${randomUUID()}.tmp`
  try {
    if (fs.existsSync(mp)) {
      loadManifestFile(mp) // Never overwrite a corrupt manifest or its last good backup.
      fs.copyFileSync(mp, mp + '.bak')
    }
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    const fd = fs.openSync(tmpPath, 'r')
    try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    fs.renameSync(tmpPath, mp)
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
  }
}

export function saveManifest(data: Manifest): void { saveManifestFile(manifestPath(), data) }

export function addSkill(
  manifest: Manifest,
  name: string,
  skillType: string = 'directory',
  relPath?: string
): Manifest {
  if (!relPath) {
    relPath = `${name}/`
  }
  manifest.skills[name] = {
    type: skillType,
    path: relPath,
    links: {}
  }
  return manifest
}

export function addLink(
  manifest: Manifest,
  skillName: string,
  app: string,
  linkPath: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  manifest.skills[skillName].links[app] = linkPath
  if (manifest.skills[skillName].inactive) delete manifest.skills[skillName].inactive![app]
  return manifest
}

export function removeLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (manifest.skills[skillName]) {
    delete manifest.skills[skillName].links[app]
  }
  return manifest
}

export function removeSkill(manifest: Manifest, name: string): Manifest {
  delete manifest.skills[name]
  return manifest
}

export function deactivateLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  const entry = manifest.skills[skillName]
  const linkPath = entry.links[app]
  if (!linkPath) {
    throw new Error(`No active link for '${skillName}' in '${app}'`)
  }
  delete entry.links[app]
  if (!entry.inactive) entry.inactive = {}
  entry.inactive[app] = linkPath
  return manifest
}

export function activateLink(
  manifest: Manifest,
  skillName: string,
  app: string
): Manifest {
  if (!manifest.skills[skillName]) {
    throw new Error(`Skill '${skillName}' not found in manifest`)
  }
  const entry = manifest.skills[skillName]
  const inactive = entry.inactive || {}
  const linkPath = inactive[app]
  if (!linkPath) {
    throw new Error(`No inactive link for '${skillName}' in '${app}'`)
  }
  delete inactive[app]
  entry.links[app] = linkPath
  return manifest
}

export function renameSkill(
  manifest: Manifest,
  oldName: string,
  newName: string
): Manifest {
  if (!manifest.skills[oldName]) {
    throw new Error(`Skill '${oldName}' not found in manifest`)
  }
  const entry = manifest.skills[oldName]
  delete manifest.skills[oldName]
  entry.path = `${newName}/`
  manifest.skills[newName] = entry
  return manifest
}
