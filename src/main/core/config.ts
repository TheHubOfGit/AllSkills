import * as os from 'os'
import * as path from 'path'
import { existsSync } from 'fs'
import { ElectronStore } from './store'

const HOME = os.homedir()
const settingsStore = new ElectronStore<{ hubPath?: string }>({ name: 'app-settings' })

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
  const hubPath = settingsStore.get('hubPath')

  if (!hubPath) {
    return undefined
  }

  const normalizedPath = normalizeHubPath(hubPath)
  if (normalizedPath && normalizedPath !== hubPath) {
    settingsStore.set('hubPath', normalizedPath)
  }

  return normalizedPath || undefined
}

export function setStoredHubPath(hubPath: string): void {
  settingsStore.set('hubPath', normalizeHubPath(hubPath))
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
  primary: string
  paths: string[]
}

export const APP_REGISTRY: Record<string, AppRegistryEntry> = {
  gemini: {
    primary: path.join(HOME, '.gemini', 'skills'),
    paths: [
      path.join(HOME, '.gemini', 'skills'),
      path.join(HOME, '.gemini', 'config', 'skills')
    ]
  },
  cursor: {
    primary: path.join(HOME, '.cursor', 'skills-cursor'),
    paths: [path.join(HOME, '.cursor', 'skills-cursor')]
  },
  claude: {
    primary: path.join(HOME, '.claude', 'skills'),
    paths: [path.join(HOME, '.claude', 'skills')]
  },
  codex: {
    primary: path.join(HOME, '.codex', 'skills'),
    paths: [path.join(HOME, '.codex', 'skills')]
  },
  copilot: {
    primary: path.join(HOME, '.copilot', 'skills'),
    paths: [path.join(HOME, '.copilot', 'skills')]
  },
  openclaw: {
    primary: path.join(HOME, '.openclaw', 'skills'),
    paths: [path.join(HOME, '.openclaw', 'skills')]
  },
  opencode: {
    primary: path.join(HOME, '.config', 'opencode', 'skills'),
    paths: [path.join(HOME, '.config', 'opencode', 'skills')]
  }
}

export const VALID_APPS = Object.keys(APP_REGISTRY)

export function resolveAppPath(app: string): string {
  const entry = APP_REGISTRY[app]
  if (!entry) {
    throw new Error(`Unknown app '${app}'. Valid apps: ${VALID_APPS.join(', ')}`)
  }
  return entry.primary
}

export function getAppSkillDirs(app: string): string[] {
  const entry = APP_REGISTRY[app]
  if (!entry) {
    throw new Error(`Unknown app '${app}'. Valid apps: ${VALID_APPS.join(', ')}`)
  }
  return entry.paths
}

export function getAppLinkPaths(app: string, linkName: string): string[] {
  return getAppSkillDirs(app).map((appDir) => path.join(appDir, linkName))
}

export function getAllAppSkillDirs(): string[] {
  return Object.values(APP_REGISTRY).flatMap((entry) => entry.paths)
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
