import { ipcMain, type BrowserWindow } from 'electron'
import { registerLibraryHandlers } from './ipc-library'
import {
  activateSkill,
  deactivateSkill,
  getAppStatus,
  getSkillsData,
  importAll,
  importSkill,
  linkSkill,
  removeSkillEntirely,
  renameSkillOp,
  syncAll,
  setAppPaused,
  unlinkSkill
} from './core/operations'
import { getAppDefinitions, getMasterPath } from './core/config'
import {
  chooseHubDirectory,
  chooseSkillPath,
  getAppSettings,
  getHubSetupStatus,
  dismissHubSetupPrompt,
  revealPath,
  runHubSetup,
  updateAppSettings
} from './settings'
import { applyRuntimeAppIcon } from './app-icon'

export function registerIpcHandlers(getWindow: () => BrowserWindow | null, onConfigurationChanged: () => void): void {
  const handle: typeof ipcMain.handle = (channel, listener) => {
    ipcMain.handle(channel, (event, ...args) => {
      const window = getWindow()
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        throw new Error('This request did not come from the AllSkills window.')
      }
      return listener(event, ...args)
    })
  }
  registerLibraryHandlers(handle)

  handle('skills:list', async () => {
    try {
      return { ok: true, data: getSkillsData() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('skills:import', async (_event, sourcePath: string) => {
    try {
      const name = importSkill(sourcePath)
      return { ok: true, name }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('skills:importAll', async (_event, appFilter?: string) => {
    try {
      return { ok: true, ...importAll(appFilter) }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle(
    'skills:link',
    async (_event, skill: string, app: string, alias?: string) => {
      try {
        linkSkill(skill, app, alias)
        return { ok: true }
      } catch (e: any) {
        return { ok: false, error: e.message }
      }
    }
  )

  handle('skills:unlink', async (_event, skill: string, app: string) => {
    try {
      unlinkSkill(skill, app)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle(
    'skills:deactivate',
    async (_event, skill: string, app: string) => {
      try {
        deactivateSkill(skill, app)
        return { ok: true }
      } catch (e: any) {
        return { ok: false, error: e.message }
      }
    }
  )

  handle(
    'skills:activate',
    async (_event, skill: string, app: string) => {
      try {
        activateSkill(skill, app)
        return { ok: true }
      } catch (e: any) {
        return { ok: false, error: e.message }
      }
    }
  )

  handle('skills:deactivateApp', async (_event, app: string) => {
    try { return { ok: true, ...setAppPaused(app, true) } }
    catch (error) { return { ok: false, error: String(error) } }
  })
  handle('skills:activateApp', async (_event, app: string) => {
    try { return { ok: true, ...setAppPaused(app, false) } }
    catch (error) { return { ok: false, error: String(error) } }
  })

  handle('skills:appStatus', async () => {
    try {
      return { ok: true, data: getAppStatus() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle(
    'skills:rename',
    async (_event, oldName: string, newName: string) => {
      try {
        renameSkillOp(oldName, newName)
        return { ok: true }
      } catch (e: any) {
        return { ok: false, error: e.message }
      }
    }
  )

  handle('skills:remove', async (_event, skill: string) => {
    try {
      return { ok: true, trashId: removeSkillEntirely(skill) }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('skills:sync', async (_event, fix: boolean) => {
    try {
      if (typeof fix !== 'boolean') throw new Error('Repair must be true or false.')
      const results = syncAll(fix)
      return {
        ok: true,
        healthy: results.healthy.length,
        broken: results.broken.length,
        fixed: results.fixed.length,
        orphans: results.orphans.length,
        missing: results.missing.length,
        failures: results.failures,
        remaining: results.broken.length - results.fixed.length
      }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('app:getMasterPath', async () => {
    return getMasterPath()
  })

  handle('app:getApps', async () => {
    return getAppDefinitions()
  })

  handle('settings:get', async () => {
    try {
      return { ok: true, data: getAppSettings() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:chooseHubDirectory', async () => {
    try {
      return { ok: true, path: await chooseHubDirectory() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:chooseSkillPath', async () => {
    try {
      return { ok: true, path: await chooseSkillPath() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('app:revealPath', async (_event, targetPath: string) => {
    try {
      await revealPath(targetPath)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:getHubSetupStatus', async () => {
    try {
      return { ok: true, data: getHubSetupStatus() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:runHubSetup', async (_event, migrateLegacy: boolean) => {
    try {
      if (typeof migrateLegacy !== 'boolean') throw new Error('Migration must be true or false.')
      const data = runHubSetup(migrateLegacy)
      onConfigurationChanged()
      return { ok: true, data }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:dismissHubSetupPrompt', async () => {
    try {
      return { ok: true, data: dismissHubSetupPrompt() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  handle('settings:update', async (_event, patch) => {
    try {
      const settings = updateAppSettings(patch)
      applyRuntimeAppIcon(settings.appIconTheme)
      onConfigurationChanged()
      return { ok: true, data: settings }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })
}
