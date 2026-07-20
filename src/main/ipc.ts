import { ipcMain } from 'electron'
import {
  activateSkill,
  deactivateSkill,
  getAppStatus,
  getSkillsData,
  importAll,
  importSkill,
  linkSkill,
  moveHubDirectory,
  removeSkillEntirely,
  renameSkillOp,
  syncAll,
  unlinkSkill
} from './core/operations'
import { loadManifest } from './core/manifest'
import { getMasterPath, VALID_APPS } from './core/config'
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

export function registerIpcHandlers(): void {
  ipcMain.handle('skills:list', async () => {
    try {
      return { ok: true, data: getSkillsData() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('skills:import', async (_event, sourcePath: string) => {
    try {
      const name = importSkill(sourcePath, true)
      return { ok: true, name }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('skills:importAll', async (_event, appFilter?: string) => {
    try {
      const imported = importAll(appFilter)
      return { ok: true, imported, count: imported.length }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle(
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

  ipcMain.handle('skills:unlink', async (_event, skill: string, app: string) => {
    try {
      unlinkSkill(skill, app)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle(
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

  ipcMain.handle(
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

  ipcMain.handle('skills:deactivateApp', async (_event, app: string) => {
    try {
      const manifest = loadManifest()
      let count = 0
      for (const skillName of Object.keys(manifest.skills)) {
        if (manifest.skills[skillName].links[app]) {
          try {
            deactivateSkill(skillName, app)
            count++
          } catch {
            // skip
          }
        }
      }
      return { ok: true, count }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('skills:activateApp', async (_event, app: string) => {
    try {
      const manifest = loadManifest()
      let count = 0
      for (const skillName of Object.keys(manifest.skills)) {
        if (manifest.skills[skillName].inactive?.[app]) {
          try {
            activateSkill(skillName, app)
            count++
          } catch {
            // skip
          }
        }
      }
      return { ok: true, count }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('skills:appStatus', async () => {
    try {
      return { ok: true, data: getAppStatus() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle(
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

  ipcMain.handle('skills:remove', async (_event, skill: string) => {
    try {
      removeSkillEntirely(skill)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('skills:sync', async (_event, fix: boolean) => {
    try {
      const results = syncAll(fix)
      return {
        ok: true,
        healthy: results.healthy.length,
        broken: results.broken.length,
        fixed: results.fixed.length,
        orphans: results.orphans.length
      }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('app:getMasterPath', async () => {
    return getMasterPath()
  })

  ipcMain.handle('app:getApps', async () => {
    return VALID_APPS
  })

  ipcMain.handle('settings:get', async () => {
    try {
      return { ok: true, data: getAppSettings() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:chooseHubDirectory', async () => {
    try {
      return { ok: true, path: await chooseHubDirectory() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:chooseSkillPath', async () => {
    try {
      return { ok: true, path: await chooseSkillPath() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('app:revealPath', async (_event, targetPath: string) => {
    try {
      await revealPath(targetPath)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:getHubSetupStatus', async () => {
    try {
      return { ok: true, data: getHubSetupStatus() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:runHubSetup', async (_event, migrateLegacy: boolean) => {
    try {
      return { ok: true, data: runHubSetup(migrateLegacy) }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:dismissHubSetupPrompt', async () => {
    try {
      return { ok: true, data: dismissHubSetupPrompt() }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })

  ipcMain.handle('settings:update', async (_event, patch) => {
    try {
      return { ok: true, data: updateAppSettings(patch) }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  })
}
