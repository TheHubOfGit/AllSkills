import { useCallback, useEffect, useState } from 'react'
import type {
  AppSettings,
  AppSettingsPatch,
  HubSetupResult,
  HubSetupStatus,
  IpcResult
} from '../lib/types'

const isElectron = typeof window !== 'undefined' && !!window.skillManager
const PREVIEW_SETTINGS_KEY = 'allskills.preview.settings'
const PREVIEW_HUB_SETUP_KEY = 'allskills.preview.hubSetup'

const defaultSettings: AppSettings = {
  theme: 'dark',
  defaultViewMode: 'grid',
  autoRefresh: true,
  confirmDestructiveActions: true,
  hubPath: '~/.allskills',
  hubPathSource: 'default'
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

    return {
      ...defaultSettings,
      ...(JSON.parse(raw) as Partial<AppSettings>)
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

  const refresh = useCallback(async () => {
    try {
      setLoading(true)

      if (!isElectron) {
        setSettings(loadPreviewSettings())
        setHubSetupStatus(loadPreviewHubSetupStatus())
        return
      }

      const [settingsResult, hubSetupResult] = await Promise.all([
        window.skillManager.getSettings(),
        window.skillManager.getHubSetupStatus()
      ])

      if (settingsResult.ok && settingsResult.data) {
        setSettings(settingsResult.data)
      }

      if (hubSetupResult.ok && hubSetupResult.data) {
        setHubSetupStatus(hubSetupResult.data)
      }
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
        const nextSettings = { ...settings, ...patch }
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
    refresh,
    saveSettings,
    browseHubDirectory,
    runHubSetup,
    dismissHubSetupPrompt
  }
}