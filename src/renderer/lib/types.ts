export interface SkillLink {
  path: string
  healthy: boolean
  /** The app can use the skill, but an extra copy of the link is missing. */
  incomplete?: boolean
}

export interface SkillIssue { severity: 'error' | 'warning' | 'suggestion'; code: string; message: string }
export interface SkillOrigin { repo: string; ref: string; path: string; commit: string; installedAt: string }

export interface SkillInfo {
  id?: string
  tags?: string[]
  origin?: SkillOrigin
  issues?: SkillIssue[]
  listedChars?: number
  fullChars?: number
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
  listedChars?: number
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

export interface TrashItem {
  id: string; name: string; kind: 'skill' | 'duplicate' | 'version'; removedAt: string; size: number; apps: string[]
  originalPath?: string; recoverable: boolean; nameTaken: boolean; versionOf?: string
}
export type FileKind = 'text' | 'script' | 'binary'
export interface SkillFile { path: string; size: number; kind: FileKind }
export interface FileContent { path: string; content: string; hash: string; truncated: boolean; kind: FileKind }
export interface FileChange { path: string; change: 'added' | 'removed' | 'changed'; before: string | null; after: string | null; script: boolean }
export interface SkillFiles { files: SkillFile[]; truncated: boolean; markdown: FileContent | null }
export interface LinkChange { skill: string; app: string }
export interface ProfilePlan { activate: LinkChange[]; pause: LinkChange[]; blocked: Array<LinkChange & { reason: string }> }
export interface ProfileSummary { id: string; name: string; apps: string[]; links: number; skills: number }
export interface LibraryState {
  profiles: ProfileSummary[]; activeProfile: string | null; modified: boolean; previous: { name: string | null } | null; trashCount: number
}
export interface DuplicateCopy { path: string; app: string | null; location: 'hub' | 'app' | 'shared'; readOnly: boolean; version: number; modified: string }
export interface DuplicateGroup { name: string; identical: boolean; copies: DuplicateCopy[]; redundant: number; installer: string | null }
export interface RemoteSkill { name: string; path: string; files: number; size: number; scripts: number; inHub: boolean; problem: string | null }
export interface RemoteListing { repo: string; ref: string; commit: string; skills: RemoteSkill[] }
export interface StagedSkill { name: string; path: string; description: string; files: SkillFile[]; markdown: FileContent | null; issues: SkillIssue[]; inHub: boolean }
export interface UpdateStatus { skill: string; repo: string; state: 'current' | 'available' | 'missing' | 'failed'; edited: boolean; detail?: string }

/** Actions served by src/main/ipc-library.ts. */
export interface LibraryActions {
  state: () => LibraryState
  listTrash: () => TrashItem[]
  restoreTrash: (id: string, name?: string) => { name: string; paused: string[] }
  deleteTrash: (ids: string[]) => number
  files: (skill: string) => SkillFiles
  readFile: (skill: string, path: string) => FileContent
  saveMarkdown: (skill: string, content: string, expectedHash: string) => FileContent
  openFile: (skill: string, path: string) => { revealed: boolean }
  updateTags: (skills: string[], add: string[], remove: string[]) => void
  saveProfile: (profile: { id?: string; name: string; apps: string[]; tag?: string; capture?: boolean }) => string
  deleteProfile: (id: string) => void
  planProfile: (id: string) => ProfilePlan
  applyProfile: (id: string) => ProfilePlan
  pauseEverything: () => ProfilePlan
  switchBack: () => ProfilePlan
  findDuplicates: () => DuplicateGroup[]
  compareCopies: (name: string, before: string, after: string) => FileChange[]
  mergeDuplicates: (name: string, keep: string, replaceDifferent?: boolean) => { linked: number }
  mergeIdentical: (names: string[]) => BatchResult
  githubList: (source: string) => RemoteListing
  githubStage: (source: string, commit: string, paths: string[]) => { token: string; skills: StagedSkill[] }
  githubRead: (token: string, skill: string, path: string) => FileContent
  githubDiscard: (token: string) => void
  githubInstall: (token: string, apps: string[]) => { installed: string[]; failures: BatchResult['failures'] }
  knownSources: () => Array<{ skill: string; repo: string }>
  connectKnownSources: () => number
  checkUpdates: () => UpdateStatus[]
  stageUpdate: (skill: string) => { token: string; edited: boolean; changes: FileChange[] }
  finishUpdate: (token: string, action: 'replace' | 'both' | 'skip') => { kept: string | null }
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
  defaultViewMode?: ViewModeSetting
  autoRefresh?: boolean
  confirmDestructiveActions?: boolean
  showMenuBar?: boolean
  launchAtLogin?: boolean
  trashRetentionDays?: number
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
      /** Only where the web view can't ask by itself. */
      confirm?: (message: string) => Promise<boolean>
      getHubSetupStatus: () => Promise<IpcResult<HubSetupStatus>>
      runHubSetup: (migrateLegacy: boolean) => Promise<IpcResult<HubSetupResult>>
      dismissHubSetupPrompt: () => Promise<IpcResult<HubSetupStatus>>
      library: (action: string, ...args: unknown[]) => Promise<IpcResult>
      onSkillsChanged: (callback: () => void) => () => void
    }
  }
}
