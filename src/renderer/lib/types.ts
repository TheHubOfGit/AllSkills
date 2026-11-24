export interface SkillLink {
  path: string
  healthy: boolean
}

export interface SkillInfo {
  name: string
  type: string
  path: string
  sourceMissing?: boolean
  hubPath?: string
  description: string
  links: Record<string, SkillLink>
  inactive: string[]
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

export interface BatchResult {
  count: number
  failures: Array<{ name: string; error: string }>
}

export interface AppStatus {
  active: number
  inactive: number
  excluded: boolean
}

export type AppTheme = 'dark' | 'light'
export type AppIconTheme = 'dark' | 'light'
export type ViewModeSetting = 'grid' | 'kanban'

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
  discoveryRoots?: Array<{ path: string; source: 'plugin' | 'built-in' | 'cli' }>
}

export interface AppSettings {
  theme: AppTheme
  appIconTheme: AppIconTheme
  defaultViewMode: ViewModeSetting
  autoRefresh: boolean
  confirmDestructiveActions: boolean
  hubPath: string
  hubPathSource: 'env' | 'custom' | 'default'
  hiddenAppIds: string[]
  customApps: CustomAppDefinition[]
  appCatalog: AppDefinition[]
}

export interface AppSettingsPatch {
  theme?: AppTheme
  appIconTheme?: AppIconTheme
  defaultViewMode?: ViewModeSetting
  autoRefresh?: boolean
  confirmDestructiveActions?: boolean
  sourceMissing?: boolean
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

export interface HubSetupResult {
  settings: AppSettings
  status: HubSetupStatus
}

export interface IpcResult<T = any> {
  ok: boolean
  error?: string
  data?: T
  [key: string]: any
}

declare global {
  interface Window {
    skillManager: {
      getSkills: () => Promise<IpcResult<SkillsData>>
      importSkill: (path: string) => Promise<IpcResult>
      importAll: (app?: string) => Promise<IpcResult>
      linkSkill: (skill: string, app: string, alias?: string) => Promise<IpcResult>
      unlinkSkill: (skill: string, app: string) => Promise<IpcResult>
      deactivateSkill: (skill: string, app: string) => Promise<IpcResult>
      activateSkill: (skill: string, app: string) => Promise<IpcResult>
      deactivateApp: (app: string) => Promise<IpcResult>
      activateApp: (app: string) => Promise<IpcResult>
      getAppStatus: () => Promise<IpcResult<Record<string, AppStatus>>>
      renameSkill: (oldName: string, newName: string) => Promise<IpcResult>
      removeSkill: (skill: string) => Promise<IpcResult>
      syncSkills: (fix: boolean) => Promise<IpcResult>
      getMasterPath: () => Promise<string>
      getApps: () => Promise<AppDefinition[]>
      getSettings: () => Promise<IpcResult<AppSettings>>
      updateSettings: (patch: AppSettingsPatch) => Promise<IpcResult<AppSettings>>
      chooseHubDirectory: () => Promise<IpcResult & { path?: string | null }>
      chooseSkillPath: () => Promise<IpcResult & { path?: string | null }>
      revealPath: (path: string) => Promise<IpcResult>
      getHubSetupStatus: () => Promise<IpcResult<HubSetupStatus>>
      runHubSetup: (migrateLegacy: boolean) => Promise<IpcResult<HubSetupResult>>
      dismissHubSetupPrompt: () => Promise<IpcResult<HubSetupStatus>>
      onSkillsChanged: (callback: () => void) => () => void
    }
  }
}
