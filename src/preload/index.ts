import { contextBridge, ipcRenderer } from 'electron'

const LIBRARY_ACTIONS = new Set([
  'state', 'listTrash', 'restoreTrash', 'deleteTrash',
  'files', 'readFile', 'saveMarkdown', 'openFile', 'updateTags',
  'saveProfile', 'deleteProfile', 'planProfile', 'applyProfile', 'pauseEverything', 'switchBack',
  'findDuplicates', 'compareCopies', 'mergeDuplicates', 'mergeIdentical',
  'githubList', 'githubStage', 'githubRead', 'githubDiscard', 'githubInstall',
  'knownSources', 'connectKnownSources', 'checkUpdates', 'stageUpdate', 'finishUpdate'
])

const api = {
  getSkills: () => ipcRenderer.invoke('skills:list'),
  importSkill: (path: string) => ipcRenderer.invoke('skills:import', path),
  importAll: (app?: string) => ipcRenderer.invoke('skills:importAll', app),
  linkSkill: (skill: string, app: string, alias?: string) =>
    ipcRenderer.invoke('skills:link', skill, app, alias),
  unlinkSkill: (skill: string, app: string) =>
    ipcRenderer.invoke('skills:unlink', skill, app),
  deactivateSkill: (skill: string, app: string) =>
    ipcRenderer.invoke('skills:deactivate', skill, app),
  activateSkill: (skill: string, app: string) =>
    ipcRenderer.invoke('skills:activate', skill, app),
  deactivateApp: (app: string) =>
    ipcRenderer.invoke('skills:deactivateApp', app),
  activateApp: (app: string) =>
    ipcRenderer.invoke('skills:activateApp', app),
  getAppStatus: () => ipcRenderer.invoke('skills:appStatus'),
  renameSkill: (oldName: string, newName: string) =>
    ipcRenderer.invoke('skills:rename', oldName, newName),
  removeSkill: (skill: string) => ipcRenderer.invoke('skills:remove', skill),
  syncSkills: (fix: boolean) => ipcRenderer.invoke('skills:sync', fix),
  getMasterPath: () => ipcRenderer.invoke('app:getMasterPath'),
  getApps: () => ipcRenderer.invoke('app:getApps'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Record<string, unknown>) =>
    ipcRenderer.invoke('settings:update', patch),
  chooseHubDirectory: () => ipcRenderer.invoke('settings:chooseHubDirectory'),
  chooseSkillPath: () => ipcRenderer.invoke('settings:chooseSkillPath'),
  revealPath: (path: string) => ipcRenderer.invoke('app:revealPath', path),
  getHubSetupStatus: () => ipcRenderer.invoke('settings:getHubSetupStatus'),
  runHubSetup: (migrateLegacy: boolean) =>
    ipcRenderer.invoke('settings:runHubSetup', migrateLegacy),
  dismissHubSetupPrompt: () =>
    ipcRenderer.invoke('settings:dismissHubSetupPrompt'),
  library: (action: string, ...args: unknown[]) => {
    if (!LIBRARY_ACTIONS.has(action)) return Promise.reject(new Error('Unknown library action.'))
    return ipcRenderer.invoke(`library:${action}`, ...args)
  },
  onSkillsChanged: (callback: () => void) => {
    const listener = (): void => callback()
    ipcRenderer.on('skills:changed', listener)
    return (): void => {
      ipcRenderer.removeListener('skills:changed', listener)
    }
  }
}

contextBridge.exposeInMainWorld('skillManager', api)

export type SkillManagerAPI = typeof api
