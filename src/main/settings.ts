import * as os from 'os'
import * as path from 'path'
import * as fs from 'fs-extra'
import { app, dialog, shell } from 'electron'
import { expireTrash } from './core/trash'
import {
  type AppDefinition,
  type CustomAppDefinition,
  LEGACY_HUB,
  getAppDefinitions,
  getCustomAppDefinitions,
  getHubPathSource,
  getMasterPath,
  normalizeCustomAppDefinitions,
  normalizeHubPath,
  setCustomAppDefinitions,
  setStoredHubPath
} from './core/config'
import { ElectronStore } from './core/store'
import {
  getManagedAppLinkCount,
  initHub,
  migrateCustomAppPath,
  moveHubDirectory
} from './core/operations'
import type { AppIconTheme } from './app-icon'

export type AppTheme = 'dark' | 'light'
export type DefaultViewMode = 'grid' | 'kanban'

interface StoredSettings {
  theme: AppTheme
  appIconTheme: AppIconTheme
  defaultViewMode: DefaultViewMode
  autoRefresh: boolean
  confirmDestructiveActions: boolean
  showMenuBar: boolean
  trashRetentionDays: number
  hubSetupPromptHandled: boolean
  hiddenAppIds: string[]
  customApps: CustomAppDefinition[]
}

export interface AppSettings {
  theme: AppTheme
  appIconTheme: AppIconTheme
  defaultViewMode: DefaultViewMode
  autoRefresh: boolean
  confirmDestructiveActions: boolean
  showMenuBar: boolean
  launchAtLogin: boolean
  trashRetentionDays: number
  hubPath: string
  hubPathSource: 'env' | 'custom' | 'default'
  hiddenAppIds: string[]
  customApps: CustomAppDefinition[]
  appCatalog: AppDefinition[]
}

export interface AppSettingsPatch {
  theme?: AppTheme
  appIconTheme?: AppIconTheme
  defaultViewMode?: DefaultViewMode
  autoRefresh?: boolean
  confirmDestructiveActions?: boolean
  showMenuBar?: boolean
  launchAtLogin?: boolean
  trashRetentionDays?: number
  hubPath?: string
  hiddenAppIds?: string[]
  customApps?: CustomAppDefinition[]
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
    appIconTheme: 'dark',
    defaultViewMode: 'grid',
    autoRefresh: true,
    confirmDestructiveActions: true,
    showMenuBar: true,
    trashRetentionDays: 0,
    hubSetupPromptHandled: false,
    hiddenAppIds: [],
    customApps: []
  }
})

const TRASH_RETENTION = [0, 30, 90]

/** A development build would register the generic Electron binary. Linux has no system login item. */
function canLaunchAtLogin(): boolean { return Boolean(app?.isPackaged) && process.platform !== 'linux' }

/** Runs only when the user has chosen a retention period. */
export function applyTrashRetention(): void {
  try { expireTrash(getAppSettings().trashRetentionDays) } catch (error) { console.error('Unable to clear expired trash:', error) }
}

let cachedSettings: Partial<StoredSettings> | null = null

function readStoredSetting<K extends keyof StoredSettings>(key: K): StoredSettings[K] {
  if (cachedSettings && key in cachedSettings) {
    return cachedSettings[key] as StoredSettings[K]
  }
  const value = settingsStore.get(key)
  if (!cachedSettings) cachedSettings = {}
  cachedSettings[key] = value
  return value
}

function writeStoredSetting<K extends keyof StoredSettings>(key: K, value: StoredSettings[K]): void {
  settingsStore.set(key, value)
  if (!cachedSettings) cachedSettings = {}
  cachedSettings[key] = value
}

function readManifestSkillInfo(hubPath: string): { exists: boolean; skillCount: number } {
  const manifestPath = path.join(hubPath, 'manifest.json')
  try {
    const manifest = fs.readJsonSync(manifestPath) as { skills?: Record<string, unknown> }
    return { exists: true, skillCount: Object.keys(manifest.skills || {}).length }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT') return { exists: false, skillCount: 0 }
    return { exists: true, skillCount: 0 }
  }
}

export function getHubSetupStatus(): HubSetupStatus {
  const hubPathSource = getHubPathSource()
  const hubPath = getMasterPath() || DEFAULT_HUB
  const promptHandled = Boolean(readStoredSetting('hubSetupPromptHandled'))
  const { exists: hubExists, skillCount } = readManifestSkillInfo(hubPath)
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
  writeStoredSetting('hubSetupPromptHandled', true)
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
  writeStoredSetting('hubSetupPromptHandled', true)

  return {
    settings: getAppSettings(),
    status: getHubSetupStatus()
  }
}

function sanitizeTheme(theme: AppTheme | undefined): AppTheme | undefined {
  return theme === 'dark' || theme === 'light' ? theme : undefined
}

function sanitizeAppIconTheme(theme: AppIconTheme | undefined): AppIconTheme | undefined {
  return theme === 'dark' || theme === 'light' ? theme : undefined
}

function sanitizeViewMode(
  viewMode: DefaultViewMode | undefined
): DefaultViewMode | undefined {
  return viewMode === 'grid' || viewMode === 'kanban' ? viewMode : undefined
}

export function getAppSettings(): AppSettings {
  const appCatalog = getAppDefinitions()
  const appIds = new Set(appCatalog.map((app) => app.id))
  const hiddenAppIds = (readStoredSetting('hiddenAppIds') || []).filter((id) =>
    appIds.has(id)
  )

  return {
    theme: sanitizeTheme(readStoredSetting('theme')) || 'dark',
    appIconTheme: sanitizeAppIconTheme(readStoredSetting('appIconTheme')) || 'dark',
    defaultViewMode: sanitizeViewMode(readStoredSetting('defaultViewMode')) || 'grid',
    autoRefresh: Boolean(readStoredSetting('autoRefresh')),
    confirmDestructiveActions: Boolean(readStoredSetting('confirmDestructiveActions')),
    showMenuBar: readStoredSetting('showMenuBar') !== false,
    launchAtLogin: canLaunchAtLogin() && app.getLoginItemSettings().openAtLogin,
    trashRetentionDays: TRASH_RETENTION.includes(readStoredSetting('trashRetentionDays')) ? readStoredSetting('trashRetentionDays') : 0,
    hubPath: getMasterPath() || DEFAULT_HUB,
    hubPathSource: getHubPathSource(),
    hiddenAppIds,
    customApps: getCustomAppDefinitions(),
    appCatalog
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
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Settings must be an object.')
  if (patch.hiddenAppIds !== undefined && (!Array.isArray(patch.hiddenAppIds) || patch.hiddenAppIds.some((id) => typeof id !== 'string'))) throw new Error('Hidden apps must be an array of app identifiers.')
  if (patch.hubPath !== undefined && (typeof patch.hubPath !== 'string' || !normalizeHubPath(patch.hubPath))) throw new Error('Hub path cannot be empty.')
  if (patch.hubPath !== undefined && getHubPathSource() === 'env') throw new Error('SKM_HUB is set in the environment, so the app cannot change the hub path here.')
  if (patch.trashRetentionDays !== undefined && !TRASH_RETENTION.includes(patch.trashRetentionDays)) throw new Error('Choose a supported trash retention period.')
  const moves: Array<{ id: string; from: string; to: string }> = []
  const previousApps = getCustomAppDefinitions()
  const nextApps = patch.customApps ? normalizeCustomAppDefinitions(patch.customApps) : previousApps
  const movingHub = typeof patch.hubPath === 'string' && normalizeHubPath(patch.hubPath) !== getMasterPath()
  if (movingHub && JSON.stringify(nextApps) !== JSON.stringify(previousApps)) throw new Error('Save custom app changes before moving the hub, so each migration can be recovered independently.')

  if (patch.customApps) {
    const nextById = new Map(nextApps.map((app) => [app.id, app]))

    for (const previousApp of previousApps) {
      const nextApp = nextById.get(previousApp.id)
      if (!nextApp) {
        const linkCount = getManagedAppLinkCount(previousApp.id)
        if (linkCount > 0) {
          throw new Error(
            `Remove the ${linkCount} active or paused managed link${linkCount === 1 ? '' : 's'} for ${previousApp.label} before deleting the app.`
          )
        }
        continue
      }

      if (nextApp.path !== previousApp.path) {
        moves.push({ id: previousApp.id, from: previousApp.path, to: nextApp.path })
      }
    }

    const completed: typeof moves = []
    try {
      for (const move of moves) { migrateCustomAppPath(move.id, move.from, move.to); completed.push(move) }
      setCustomAppDefinitions(nextApps)
    } catch (error) {
      const rollbackErrors: string[] = []
      for (const move of completed.reverse()) {
        try { migrateCustomAppPath(move.id, move.to, move.from) } catch (rollback) { rollbackErrors.push(String(rollback)) }
      }
      if (rollbackErrors.length) throw new Error(`${String(error)}. Some paths could not be restored: ${rollbackErrors.join('; ')}`)
      throw error
    }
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
      writeStoredSetting('hubSetupPromptHandled', true)
    }
  }

  const nextTheme = sanitizeTheme(patch.theme)
  if (nextTheme) {
    writeStoredSetting('theme', nextTheme)
  }

  const nextAppIconTheme = sanitizeAppIconTheme(patch.appIconTheme)
  if (nextAppIconTheme) {
    writeStoredSetting('appIconTheme', nextAppIconTheme)
  }

  const nextViewMode = sanitizeViewMode(patch.defaultViewMode)
  if (nextViewMode) {
    writeStoredSetting('defaultViewMode', nextViewMode)
  }

  if (typeof patch.autoRefresh === 'boolean') {
    writeStoredSetting('autoRefresh', patch.autoRefresh)
  }

  if (typeof patch.confirmDestructiveActions === 'boolean') {
    writeStoredSetting('confirmDestructiveActions', patch.confirmDestructiveActions)
  }

  if (typeof patch.showMenuBar === 'boolean') writeStoredSetting('showMenuBar', patch.showMenuBar)
  if (typeof patch.launchAtLogin === 'boolean' && canLaunchAtLogin()) app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin })
  if (patch.trashRetentionDays !== undefined) {
    writeStoredSetting('trashRetentionDays', patch.trashRetentionDays)
    applyTrashRetention()
  }

  if (patch.hiddenAppIds) {
    const validIds = new Set(getAppDefinitions().map((app) => app.id))
    const hiddenAppIds = Array.from(
      new Set(
        patch.hiddenAppIds
          .map((id) => String(id).trim().toLowerCase())
          .filter((id) => validIds.has(id))
      )
    )
    writeStoredSetting('hiddenAppIds', hiddenAppIds)
  }


  return getAppSettings()
}
