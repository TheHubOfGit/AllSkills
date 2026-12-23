import { useCallback, useEffect, useState } from 'react'
import type {
  AppDefinition,
  AppSettings,
  AppSettingsPatch,
  HubSetupResult,
  HubSetupStatus,
  IpcResult
} from '../lib/types'

const isElectron = typeof window !== 'undefined' && !!window.skillManager
const PREVIEW_SETTINGS_KEY = 'allskills.preview.settings'
const PREVIEW_HUB_SETUP_KEY = 'allskills.preview.hubSetup'

const previewAppCatalog: AppDefinition[] = [
  { id: 'gemini', label: 'Antigravity', primary: '~/.gemini/config/skills', paths: ['~/.gemini/config/skills', '~/.gemini/antigravity/skills', '~/.gemini/skills'], source: 'built-in', discoveryRoots: [
    { path: '~/.gemini/config/plugins', source: 'plugin' },
    { path: '~/.gemini/antigravity/builtin/skills', source: 'built-in' },
    { path: '~/.gemini/antigravity-cli/skills', source: 'cli' },
    { path: '~/.gemini/antigravity-cli/plugins', source: 'plugin' }
  ] },
  { id: 'cursor', label: 'Cursor', primary: '~/.cursor/skills', paths: ['~/.cursor/skills'], source: 'built-in', discoveryRoots: [
    { path: '~/.cursor/skills-cursor', source: 'built-in' }
  ] },
  { id: 'claude', label: 'Claude', primary: '~/.claude/skills', paths: ['~/.claude/skills'], source: 'built-in' },
  { id: 'codex', label: 'Codex', primary: '~/.codex/skills', paths: ['~/.codex/skills'], source: 'built-in' },
  { id: 'copilot', label: 'Copilot', primary: '~/.copilot/skills', paths: ['~/.copilot/skills'], source: 'built-in' },
  { id: 'openclaw', label: 'OpenClaw', primary: '~/.openclaw/skills', paths: ['~/.openclaw/skills'], source: 'built-in' },
  { id: 'opencode', label: 'OpenCode', primary: '~/.config/opencode/skills', paths: ['~/.config/opencode/skills'], source: 'built-in' },
  { id: 'hermes', label: 'Hermes', primary: '~/.hermes/skills', paths: ['~/.hermes/skills'], source: 'built-in' }
]

const defaultSettings: AppSettings = {
  theme: 'dark',
  appIconTheme: 'dark',
  defaultViewMode: 'grid',
  autoRefresh: true,
  confirmDestructiveActions: true,
  showMenuBar: true,
  launchAtLogin: false,
  trashRetentionDays: 0,
  hubPath: '~/.allskills',
  hubPathSource: 'default',
  hiddenAppIds: [],
  customApps: [],
  appCatalog: previewAppCatalog
}

const defaultHubSetupStatus: HubSetupStatus = {
  shouldPrompt: false,
  hubExists: true,
  hubHasSkills: true,
  skillCount: 0,
  legacyHubExists: false,
  canCreate: false,
  canMigrateLegacy: false,
  promptHandled: true,
  hubPath: '~/.allskills',
  defaultHubPath: '~/.allskills',
  hubPathSource: 'default'
}

function loadPreviewSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(PREVIEW_SETTINGS_KEY)
    if (!raw) {
      return defaultSettings
    }

    const stored = JSON.parse(raw) as Partial<AppSettings>
    return {
      ...defaultSettings,
      ...stored,
      // Refresh built-in labels/paths after an app update, preserving custom apps.
      appCatalog: [...previewAppCatalog, ...(stored.appCatalog || []).filter((app) => app.source === 'custom')]
    }
  } catch {
    return defaultSettings
  }
}

function loadPreviewHubSetupStatus(): HubSetupStatus {
  try {
    const raw = window.localStorage.getItem(PREVIEW_HUB_SETUP_KEY)
    if (!raw) {
      return defaultHubSetupStatus
    }

    return {
      ...defaultHubSetupStatus,
      ...(JSON.parse(raw) as Partial<HubSetupStatus>)
    }
  } catch {
    return defaultHubSetupStatus
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [hubSetupStatus, setHubSetupStatus] =
    useState<HubSetupStatus>(defaultHubSetupStatus)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)

      if (!isElectron) {
        setSettings(loadPreviewSettings())
        setHubSetupStatus(loadPreviewHubSetupStatus())
        return
      }

      const [settingsResult, hubSetupResult] = await Promise.all([
        window.skillManager.getSettings(),
        window.skillManager.getHubSetupStatus()
      ])

      if (!settingsResult.ok || !hubSetupResult.ok) throw new Error(settingsResult.error || hubSetupResult.error || 'Unable to load settings')

      if (settingsResult.ok && settingsResult.data) {
        setSettings(settingsResult.data)
      }

      if (hubSetupResult.ok && hubSetupResult.data) {
        setHubSetupStatus(hubSetupResult.data)
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to load settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<IpcResult<AppSettings>> => {
      if (!isElectron) {
        const customApps = patch.customApps ?? settings.customApps
        const customCatalog: AppDefinition[] = customApps.map((app) => ({
          id: app.id,
          label: app.label,
          primary: app.path,
          paths: [app.path],
          source: 'custom'
        }))
        const nextSettings = {
          ...settings,
          ...patch,
          customApps,
          appCatalog: [...previewAppCatalog, ...customCatalog]
        }
        window.localStorage.setItem(
          PREVIEW_SETTINGS_KEY,
          JSON.stringify(nextSettings)
        )
        setSettings(nextSettings)
        return { ok: true, data: nextSettings }
      }

      const result = await window.skillManager.updateSettings(patch)
      if (result.ok && result.data) {
        setSettings(result.data)

        const hubSetupResult = await window.skillManager.getHubSetupStatus()
        if (hubSetupResult.ok && hubSetupResult.data) {
          setHubSetupStatus(hubSetupResult.data)
        }
      }
      return result
    },
    [settings]
  )

  const browseHubDirectory = useCallback(async (): Promise<string | null> => {
    if (!isElectron) {
      return null
    }

    const result = await window.skillManager.chooseHubDirectory()
    if (!result.ok) {
      throw new Error(result.error || 'Unable to choose a directory.')
    }

    return result.path || null
  }, [])

  const runHubSetup = useCallback(
    async (migrateLegacy: boolean): Promise<IpcResult<HubSetupResult>> => {
      if (!isElectron) {
        const nextStatus: HubSetupStatus = {
          ...hubSetupStatus,
          shouldPrompt: false,
          promptHandled: true,
          hubExists: true,
          hubHasSkills: false,
          skillCount: 0,
          canCreate: false,
          canMigrateLegacy: false
        }

        window.localStorage.setItem(
          PREVIEW_HUB_SETUP_KEY,
          JSON.stringify(nextStatus)
        )
        setHubSetupStatus(nextStatus)

        return {
          ok: true,
          data: {
            settings,
            status: nextStatus
          }
        }
      }

      const result = await window.skillManager.runHubSetup(migrateLegacy)
      if (result.ok && result.data) {
        setSettings(result.data.settings)
        setHubSetupStatus(result.data.status)
      }
      return result
    },
    [hubSetupStatus, settings]
  )

  const dismissHubSetupPrompt = useCallback(async (): Promise<IpcResult<HubSetupStatus>> => {
    if (!isElectron) {
      const nextStatus: HubSetupStatus = {
        ...hubSetupStatus,
        shouldPrompt: false,
        promptHandled: true
      }

      window.localStorage.setItem(
        PREVIEW_HUB_SETUP_KEY,
        JSON.stringify(nextStatus)
      )
      setHubSetupStatus(nextStatus)
      return { ok: true, data: nextStatus }
    }

    const result = await window.skillManager.dismissHubSetupPrompt()
    if (result.ok && result.data) {
      setHubSetupStatus(result.data)
    }
    return result
  }, [hubSetupStatus])

  return {
    settings,
    hubSetupStatus,
    loading,
    error,
    refresh,
    saveSettings,
    browseHubDirectory,
    runHubSetup,
    dismissHubSetupPrompt
  }
}
