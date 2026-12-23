import * as os from 'os'
import * as path from 'path'
import { existsSync } from 'fs'
import { ElectronStore } from './store'

const HOME = os.homedir()
export interface CustomAppDefinition {
  id: string
  label: string
  path: string
}

export interface AppDefinition {
  id: string
  label: string
  primary: string
  paths: string[]
  source: 'built-in' | 'custom'
  discoveryRoots?: SkillDiscoveryRoot[]
}

export interface SkillDiscoveryRoot {
  path: string
  source: 'plugin' | 'built-in' | 'cli'
}

interface ConfigSettings {
  hubPath?: string
  customApps?: CustomAppDefinition[]
}

const settingsStore = new ElectronStore<ConfigSettings>({ name: 'app-settings' })
let storedHubPathLoaded = false
let cachedStoredHubPath: string | undefined
let cachedCustomApps: CustomAppDefinition[] | undefined

export const DEFAULT_HUB = path.join(HOME, '.allskills')
export const LEGACY_HUB = path.join(HOME, '.agents', 'skills')

function expandHomePath(inputPath: string): string {
  const trimmedPath = inputPath.trim()

  if (trimmedPath === '~') {
    return HOME
  }

  if (trimmedPath.startsWith('~/') || trimmedPath.startsWith('~\\')) {
    return path.join(HOME, trimmedPath.slice(2))
  }

  return trimmedPath
}

function recoverMisresolvedHomePath(inputPath: string): string {
  const homeMarker = `${path.sep}~${path.sep}`
  const markerIndex = inputPath.indexOf(homeMarker)

  if (markerIndex === -1) {
    return inputPath
  }

  const candidatePath = expandHomePath(inputPath.slice(markerIndex + 1))
  if (!candidatePath) {
    return inputPath
  }

  if (inputPath.startsWith(process.cwd() + path.sep)) {
    return candidatePath
  }

  if (!existsSync(inputPath) && existsSync(candidatePath)) {
    return candidatePath
  }

  return inputPath
}

export function normalizeHubPath(inputPath: string): string {
  const expandedPath = recoverMisresolvedHomePath(expandHomePath(inputPath))
  return expandedPath ? path.resolve(expandedPath) : ''
}

export function getStoredHubPath(): string | undefined {
  if (storedHubPathLoaded) {
    return cachedStoredHubPath
  }

  const hubPath = settingsStore.get('hubPath')
  storedHubPathLoaded = true

  if (!hubPath) {
    cachedStoredHubPath = undefined
    return undefined
  }

  const normalizedPath = normalizeHubPath(hubPath)
  if (normalizedPath && normalizedPath !== hubPath) {
    settingsStore.set('hubPath', normalizedPath)
  }

  cachedStoredHubPath = normalizedPath || undefined
  return cachedStoredHubPath
}

export function setStoredHubPath(hubPath: string): void {
  const normalizedPath = normalizeHubPath(hubPath)
  settingsStore.set('hubPath', normalizedPath)
  storedHubPathLoaded = true
  cachedStoredHubPath = normalizedPath || undefined
}

export function getHubPathSource(): 'env' | 'custom' | 'default' {
  if (process.env['SKM_HUB']) {
    return 'env'
  }
  return getStoredHubPath() ? 'custom' : 'default'
}

export function getMasterPath(): string {
  const envHubPath = process.env['SKM_HUB']
  if (envHubPath) {
    return normalizeHubPath(envHubPath)
  }

  return getStoredHubPath() || DEFAULT_HUB
}

export interface AppRegistryEntry {
  label: string
  primary: string
  paths: string[]
  source: 'built-in' | 'custom'
  discoveryRoots?: SkillDiscoveryRoot[]
}

export const BUILTIN_APP_REGISTRY: Record<string, AppRegistryEntry> = {
  gemini: {
    // Retain the stored identifier so existing links and visibility settings survive.
    label: 'Antigravity',
    primary: path.join(HOME, '.gemini', 'config', 'skills'),
    paths: [
      path.join(HOME, '.gemini', 'config', 'skills'),
      path.join(HOME, '.gemini', 'antigravity', 'skills'),
      path.join(HOME, '.gemini', 'skills'),
    ],
    discoveryRoots: [
      { path: path.join(HOME, '.gemini', 'config', 'plugins'), source: 'plugin' },
      { path: path.join(HOME, '.gemini', 'antigravity', 'builtin', 'skills'), source: 'built-in' },
      { path: path.join(HOME, '.gemini', 'antigravity-cli', 'skills'), source: 'cli' },
      { path: path.join(HOME, '.gemini', 'antigravity-cli', 'plugins'), source: 'plugin' }
    ],
    source: 'built-in'
  },
  cursor: {
    label: 'Cursor',
    primary: path.join(HOME, '.cursor', 'skills-cursor'),
    paths: [path.join(HOME, '.cursor', 'skills-cursor')],
    source: 'built-in'
  },
  claude: {
    label: 'Claude',
    primary: path.join(HOME, '.claude', 'skills'),
    paths: [path.join(HOME, '.claude', 'skills')],
    source: 'built-in'
  },
  codex: {
    label: 'Codex',
    primary: path.join(HOME, '.codex', 'skills'),
    paths: [path.join(HOME, '.codex', 'skills')],
    source: 'built-in'
  },
  copilot: {
    label: 'Copilot',
    primary: path.join(HOME, '.copilot', 'skills'),
    paths: [path.join(HOME, '.copilot', 'skills')],
    source: 'built-in'
  },
  openclaw: {
    label: 'OpenClaw',
    primary: path.join(HOME, '.openclaw', 'skills'),
    paths: [path.join(HOME, '.openclaw', 'skills')],
    source: 'built-in'
  },
  opencode: {
    label: 'OpenCode',
    primary: path.join(HOME, '.config', 'opencode', 'skills'),
    paths: [path.join(HOME, '.config', 'opencode', 'skills')],
    source: 'built-in'
  },
  hermes: {
    label: 'Hermes',
    primary: path.join(HOME, '.hermes', 'skills'),
    paths: [path.join(HOME, '.hermes', 'skills')],
    source: 'built-in'
  }
}

export const APP_REGISTRY: Record<string, AppRegistryEntry> = {
  ...BUILTIN_APP_REGISTRY
}

const APP_ID_PATTERN = /^[a-z][a-z0-9-]*$/

export function normalizeCustomAppDefinitions(
  definitions: CustomAppDefinition[] | undefined
): CustomAppDefinition[] {
  if (definitions === undefined) return []
  if (!Array.isArray(definitions)) throw new Error('Custom apps must be an array.')

  const seenIds = new Set([...Object.keys(BUILTIN_APP_REGISTRY), '__proto__', 'constructor', 'prototype', 'unlinked'])
  const seenPaths = new Set(
    Object.values(BUILTIN_APP_REGISTRY).flatMap((entry) =>
      entry.paths.map((appPath) => path.resolve(appPath))
    )
  )

  return definitions.map((definition) => {
    if (!definition || typeof definition !== 'object') throw new Error('Each custom app must have an identifier, name, and path.')
    const id = String(definition.id || '').trim().toLowerCase()
    const label = String(definition.label || '').trim()
    const normalizedPath = normalizeHubPath(String(definition.path || ''))

    if (!APP_ID_PATTERN.test(id)) {
      throw new Error(
        `App id '${id || '(empty)'}' must start with a letter and contain only lowercase letters, numbers, and hyphens.`
      )
    }
    if (seenIds.has(id)) {
      throw new Error(`App id '${id}' is already in use.`)
    }
    if (!label) {
      throw new Error(`Custom app '${id}' needs a display name.`)
    }
    if (!normalizedPath) {
      throw new Error(`Custom app '${label}' needs a skill directory.`)
    }
    if (seenPaths.has(normalizedPath)) {
      throw new Error(`Skill directory '${normalizedPath}' is already assigned to another app.`)
    }

    seenIds.add(id)
    seenPaths.add(normalizedPath)
    return { id, label, path: normalizedPath }
  })
}

export function getCustomAppDefinitions(): CustomAppDefinition[] {
  if (cachedCustomApps !== undefined) {
    return cachedCustomApps
  }
  try {
    cachedCustomApps = normalizeCustomAppDefinitions(settingsStore.get('customApps'))
  } catch {
    cachedCustomApps = []
  }
  return cachedCustomApps
}

function applyCustomAppDefinitions(normalized: CustomAppDefinition[]): void {
  for (const [id, entry] of Object.entries(APP_REGISTRY)) {
    if (entry.source === 'custom') delete APP_REGISTRY[id]
  }

  for (const definition of normalized) {
    APP_REGISTRY[definition.id] = {
      label: definition.label,
      primary: definition.path,
      paths: [definition.path],
      source: 'custom'
    }
  }
}

export function setCustomAppDefinitions(definitions: CustomAppDefinition[]): void {
  const normalized = normalizeCustomAppDefinitions(definitions)
  applyCustomAppDefinitions(normalized)
  cachedCustomApps = normalized

  settingsStore.set('customApps', normalized)
}

export function getAppDefinitions(): AppDefinition[] {
  return Object.entries(APP_REGISTRY).map(([id, entry]) => ({
    id,
    label: entry.label,
    primary: entry.primary,
    paths: [...entry.paths],
    source: entry.source,
    ...(entry.discoveryRoots ? { discoveryRoots: entry.discoveryRoots.map((root) => ({ ...root })) } : {})
  }))
}

export function getAppIds(): string[] {
  return Object.keys(APP_REGISTRY)
}

export function resolveAppPath(app: string): string {
  const entry = APP_REGISTRY[app]
  if (!entry) {
    throw new Error(`Unknown app '${app}'. Valid apps: ${getAppIds().join(', ')}`)
  }
  return entry.primary
}

export function getAppSkillDirs(app: string): string[] {
  const entry = APP_REGISTRY[app]
  if (!entry) {
    throw new Error(`Unknown app '${app}'. Valid apps: ${getAppIds().join(', ')}`)
  }
  return entry.paths
}

export function getAppLinkPaths(app: string, linkName: string): string[] {
  return getAppSkillDirs(app).map((appDir) => path.join(appDir, linkName))
}

export function getAppDiscoveryRoots(app: string): SkillDiscoveryRoot[] {
  return APP_REGISTRY[app]?.discoveryRoots || []
}

export function getAllAppSkillDirs(): string[] {
  return Object.values(APP_REGISTRY).flatMap((entry) => [...entry.paths, ...(entry.discoveryRoots || []).map((root) => root.path)])
}

export function detectAppFromPath(filePath: string): string | null {
  const resolved = path.resolve(filePath)
  for (const [app, entry] of Object.entries(APP_REGISTRY)) {
    for (const appPath of entry.paths) {
      const resolvedAppPath = path.resolve(appPath)
      if (resolved.startsWith(resolvedAppPath + path.sep) || resolved === resolvedAppPath) {
        return app
      }
    }
  }
  return null
}

applyCustomAppDefinitions(getCustomAppDefinitions())
