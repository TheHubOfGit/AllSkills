import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs-extra'
import { dialog, shell } from 'electron'
import {
  LEGACY_HUB,
  getHubPathSource,
  getMasterPath,
  normalizeHubPath,
  setStoredHubPath
} from './core/config'
import { ElectronStore } from './core/store'
import { initHub, moveHubDirectory } from './core/operations'

export type AppTheme = 'dark' | 'light'
export type DefaultViewMode = 'grid' | 'kanban'

interface StoredSettings {
  theme: AppTheme
  defaultViewMode: DefaultViewMode
  autoRefresh: boolean
  confirmDestructiveActions: boolean
  hubSetupPromptHandled: boolean
}

export interface AppSettings {
  theme: AppTheme
  defaultViewMode: DefaultViewMode
  autoRefresh: boolean
  confirmDestructiveActions: boolean
  hubPath: string
  hubPathSource: 'env' | 'custom' | 'default'
}

export interface AppSettingsPatch {
  theme?: AppTheme
  defaultViewMode?: DefaultViewMode
  autoRefresh?: boolean
  confirmDestructiveActions?: boolean
  hubPath?: string
}

export interface HubSetupStatus {
  shouldPrompt: boolean
  hubExists: boolean
  hubHasSkills: boolean
  skillCount: number
  legacyHubExists: boolean
  canCreate: boolean
  canMigrateLegacy: boolean
  promptHandled: boolean
  hubPath: string
  defaultHubPath: string
  hubPathSource: 'env' | 'custom' | 'default'
}

const DEFAULT_HUB = path.join(os.homedir(), '.allskills')
const settingsStore = new ElectronStore<StoredSettings>({
  name: 'app-settings',
  defaults: {
    theme: 'dark',
    defaultViewMode: 'grid',
    autoRefresh: true,
    confirmDestructiveActions: true,
    hubSetupPromptHandled: false
  }
})

function hubIsInitialized(hubPath: string): boolean {
  return fs.existsSync(path.join(hubPath, 'manifest.json'))
}

function getHubSkillCount(hubPath: string): number {
  const manifestPath = path.join(hubPath, 'manifest.json')

  try {
    if (!fs.existsSync(manifestPath)) {
      return 0
    }

    const manifest = fs.readJsonSync(manifestPath) as {
      skills?: Record<string, unknown>
    }

    return Object.keys(manifest.skills || {}).length
  } catch {
    return 0
  }
}

export function getHubSetupStatus(): HubSetupStatus {
  const hubPath = getMasterPath() || DEFAULT_HUB
  const hubPathSource = getHubPathSource()
  const promptHandled = Boolean(settingsStore.get('hubSetupPromptHandled'))
  const hubExists = hubIsInitialized(hubPath)
  const skillCount = getHubSkillCount(hubPath)
  const hubHasSkills = skillCount > 0
  const currentHubIsDefault = path.resolve(hubPath) === path.resolve(DEFAULT_HUB)
  const legacyHubExists = fs.existsSync(LEGACY_HUB)
  const canCreate = hubPathSource !== 'env' && (!hubExists || !hubHasSkills)
  const canMigrateLegacy = hubPathSource !== 'env' && currentHubIsDefault && legacyHubExists

  return {
    shouldPrompt: !promptHandled && (canCreate || canMigrateLegacy),
    hubExists,
    hubHasSkills,
    skillCount,
    legacyHubExists,
    canCreate,
    canMigrateLegacy,
    promptHandled,
    hubPath,
    defaultHubPath: DEFAULT_HUB,
    hubPathSource
  }
}

export function dismissHubSetupPrompt(): HubSetupStatus {
  settingsStore.set('hubSetupPromptHandled', true)
  return getHubSetupStatus()
}

export function runHubSetup(migrateLegacy: boolean): {
  settings: AppSettings
  status: HubSetupStatus
} {
  if (getHubPathSource() === 'env') {
    throw new Error('SKM_HUB is set in the environment, so the app cannot manage hub creation here.')
  }

  initHub({ migrateLegacy })
  settingsStore.set('hubSetupPromptHandled', true)

  return {
    settings: getAppSettings(),
    status: getHubSetupStatus()
  }
}

function sanitizeTheme(theme: AppTheme | undefined): AppTheme | undefined {
  return theme === 'dark' || theme === 'light' ? theme : undefined
}

function sanitizeViewMode(
  viewMode: DefaultViewMode | undefined
): DefaultViewMode | undefined {
  return viewMode === 'grid' || viewMode === 'kanban' ? viewMode : undefined
}

export function getAppSettings(): AppSettings {
  return {
    theme: sanitizeTheme(settingsStore.get('theme')) || 'dark',
    defaultViewMode: sanitizeViewMode(settingsStore.get('defaultViewMode')) || 'grid',
    autoRefresh: Boolean(settingsStore.get('autoRefresh')),
    confirmDestructiveActions: Boolean(settingsStore.get('confirmDestructiveActions')),
    hubPath: getMasterPath() || DEFAULT_HUB,
    hubPathSource: getHubPathSource()
  }
}

export async function chooseHubDirectory(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    defaultPath: getMasterPath(),
    properties: ['openDirectory', 'createDirectory', 'promptToCreate']
  })

  if (result.canceled) {
    return null
  }

  return result.filePaths[0] ? path.resolve(result.filePaths[0]) : null
}

export async function chooseSkillPath(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    defaultPath: getMasterPath(),
    properties: ['openFile', 'openDirectory']
  })

  if (result.canceled) {
    return null
  }

  return result.filePaths[0] ? path.resolve(result.filePaths[0]) : null
}

export async function revealPath(targetPath: string): Promise<void> {
  const resolvedPath = normalizeHubPath(targetPath)

  if (!resolvedPath) {
    throw new Error('Path cannot be empty.')
  }

  if (fs.existsSync(resolvedPath)) {
    shell.showItemInFolder(resolvedPath)
    return
  }

  const parentPath = path.dirname(resolvedPath)
  if (fs.existsSync(parentPath)) {
    const error = await shell.openPath(parentPath)
    if (error) {
      throw new Error(error)
    }
    return
  }

  throw new Error(`Path does not exist: ${resolvedPath}`)
}

export function updateAppSettings(patch: AppSettingsPatch): AppSettings {
  const nextTheme = sanitizeTheme(patch.theme)
  if (nextTheme) {
    settingsStore.set('theme', nextTheme)
  }

  const nextViewMode = sanitizeViewMode(patch.defaultViewMode)
  if (nextViewMode) {
    settingsStore.set('defaultViewMode', nextViewMode)
  }

  if (typeof patch.autoRefresh === 'boolean') {
    settingsStore.set('autoRefresh', patch.autoRefresh)
  }

  if (typeof patch.confirmDestructiveActions === 'boolean') {
    settingsStore.set('confirmDestructiveActions', patch.confirmDestructiveActions)
  }

  if (typeof patch.hubPath === 'string') {
    if (getHubPathSource() === 'env') {
      throw new Error('SKM_HUB is set in the environment, so the app cannot change the hub path here.')
    }

    const requestedHubPath = normalizeHubPath(patch.hubPath)
    if (!requestedHubPath) {
      throw new Error('Hub path cannot be empty.')
    }

    if (requestedHubPath !== getMasterPath()) {
      moveHubDirectory(requestedHubPath)
      setStoredHubPath(requestedHubPath)
      settingsStore.set('hubSetupPromptHandled', true)
    }
  }

  return getAppSettings()
}
