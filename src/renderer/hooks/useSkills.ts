import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { AppStatus, BatchResult, IpcResult, LibraryState, SkillsData } from '../lib/types'
import { previewLibrary, previewSkills } from '../lib/preview'
import { EMPTY_LIBRARY, readLibrary, type LibraryCall } from '../lib/library'

export const isDesktop = typeof window !== 'undefined' && Boolean(window.skillManager)

function ensureOk<T extends IpcResult>(result: T): T {
  if (!result.ok) throw new Error(result.error || 'Operation failed')
  return result
}

function computeAppStatus(data: SkillsData | null, apps: string[]): Record<string, AppStatus> | null {
  if (!data) return null
  const status: Record<string, AppStatus> = {}
  for (let i = 0; i < apps.length; i += 1) {
    status[apps[i]] = { active: 0, inactive: 0, excluded: false }
  }
  for (let i = 0; i < data.skills.length; i += 1) {
    const skill = data.skills[i]
    for (const app in skill.links) {
      if (status[app]) status[app].active++
    }
    for (let j = 0; j < skill.inactive.length; j += 1) {
      const app = skill.inactive[j]
      if (status[app]) status[app].inactive++
    }
  }
  for (let i = 0; i < apps.length; i += 1) {
    const entry = status[apps[i]]
    entry.excluded = entry.active === 0 && entry.inactive > 0
  }
  return status
}

/** Keep the current value when a refresh finds nothing new, so the library isn't rendered again. */
const keepSame = <T,>(next: T) => (current: T): T => JSON.stringify(current) === JSON.stringify(next) ? current : next

export function useSkills() {
  const [data, setData] = useState<SkillsData | null>(null)
  const [library, setLibrary] = useState<LibraryState>(EMPTY_LIBRARY)
  const [masterPath, setMasterPath] = useState('')
  const [apps, setApps] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const mounted = useRef(false)
  const configLoaded = useRef(false)
  const refreshConfigAgain = useRef(false)
  const inFlight = useRef<Promise<void> | null>(null)
  const refreshAgain = useRef(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const appStatus = useMemo(() => computeAppStatus(data, apps), [data, apps])

  // Coalesce watcher bursts; a change during a fetch always gets one fresh pass.
  const refresh = useCallback((includeConfig = false): Promise<void> => {
    refreshAgain.current = true
    if (includeConfig) refreshConfigAgain.current = true
    if (inFlight.current) return inFlight.current
    const work = async () => {
      if (mounted.current) setRefreshing(true)
      try {
        while (refreshAgain.current && mounted.current) {
          refreshAgain.current = false
          const shouldLoadConfig = !configLoaded.current || refreshConfigAgain.current
          refreshConfigAgain.current = false
          if (!isDesktop) {
            setData(previewSkills)
            setLibrary(previewLibrary)
            if (shouldLoadConfig) {
              setApps(['gemini', 'cursor', 'claude', 'codex', 'copilot', 'openclaw', 'opencode', 'hermes'])
              setMasterPath('~/.allskills')
              configLoaded.current = true
            }
          } else if (shouldLoadConfig) {
            const [skills, hub, catalog] = await Promise.all([
              window.skillManager.getSkills(),
              window.skillManager.getMasterPath(),
              window.skillManager.getApps()
            ])
            if (!mounted.current) return
            ensureOk(skills)
            if (!skills.data) throw new Error('The app returned an incomplete skill snapshot.')
            setData(keepSame<SkillsData | null>(skills.data))
            setMasterPath(hub)
            setApps(catalog.map((app) => app.id))
            configLoaded.current = true
          } else {
            const skills = await window.skillManager.getSkills()
            if (!mounted.current) return
            ensureOk(skills)
            if (!skills.data) throw new Error('The app returned an incomplete skill snapshot.')
            setData(keepSame<SkillsData | null>(skills.data))
          }
          if (isDesktop) {
            const state = await readLibrary('state')
            if (!mounted.current) return
            setLibrary(keepSame(state))
          }
          setError(null)
          setLastUpdated(new Date())
        }
      } catch (error) {
        if (mounted.current) setError(error instanceof Error ? error.message : 'Unable to load skills')
      } finally {
        inFlight.current = null
        if (mounted.current) { setLoading(false); setRefreshing(false) }
      }
    }
    // Defer so the promise ref is assigned before even a synchronous preview completes.
    inFlight.current = Promise.resolve().then(work)
    return inFlight.current
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh(true)
    const unsubscribe = isDesktop ? window.skillManager.onSkillsChanged(() => { void refresh() }) : undefined
    return () => { mounted.current = false; unsubscribe?.() }
  }, [refresh])

  // Serialize writes so a failed action cannot roll back a later action's UI.
  const mutate = useCallback(<T extends IpcResult>(operation: () => Promise<T>): Promise<T> => {
    if (!isDesktop) return Promise.reject(new Error('This browser preview is read-only. Open the desktop app to manage your files.'))
    setPendingCount((count) => count + 1)
    const result = queue.current.then(async () => {
      try { return ensureOk(await operation()) }
      finally { await refresh() }
    })
    queue.current = result.catch(() => undefined)
    return result.finally(() => { if (mounted.current) setPendingCount((count) => count - 1) })
  }, [refresh])

  const pauseSkillLink = useCallback(async (skill: string, app: string) => { await mutate(() => window.skillManager.deactivateSkill(skill, app)) }, [mutate])
  const resumeSkillLink = useCallback(async (skill: string, app: string) => { await mutate(() => window.skillManager.activateSkill(skill, app)) }, [mutate])
  const linkSkill = useCallback(async (skill: string, app: string, alias?: string) => { await mutate(() => window.skillManager.linkSkill(skill, app, alias)) }, [mutate])
  const unlinkSkill = useCallback(async (skill: string, app: string) => { await mutate(() => window.skillManager.unlinkSkill(skill, app)) }, [mutate])
  const renameSkill = useCallback(async (oldName: string, newName: string) => { await mutate(() => window.skillManager.renameSkill(oldName, newName)) }, [mutate])
  const removeSkill = useCallback(async (skill: string) => (await mutate(() => window.skillManager.removeSkill(skill))).trashId as string, [mutate])
  const changeLibrary: LibraryCall = useCallback(async (action, ...args) => (await mutate(() => window.skillManager.library(action, ...args))).data, [mutate])
  const pauseApp = useCallback(async (app: string): Promise<BatchResult> => {
    const result = await mutate(() => window.skillManager.deactivateApp(app))
    return { count: result.count ?? 0, failures: result.failures ?? [] }
  }, [mutate])
  const resumeApp = useCallback(async (app: string): Promise<BatchResult> => {
    const result = await mutate(() => window.skillManager.activateApp(app))
    return { count: result.count ?? 0, failures: result.failures ?? [] }
  }, [mutate])
  const importSkill = useCallback(async (path: string) => {
    const result = await mutate(() => window.skillManager.importSkill(path))
    return { name: result.name as string | undefined }
  }, [mutate])
  const importAllUnmanaged = useCallback(async (app?: string): Promise<BatchResult> => {
    const result = await mutate(() => window.skillManager.importAll(app))
    return { count: result.count ?? 0, failures: result.failures ?? [] }
  }, [mutate])
  const syncAll = useCallback(async () => {
    if (!isDesktop) { await refresh(); return { healthy: previewSkills.healthy, broken: previewSkills.broken, missing: 0, incomplete: 0 } }
    const result = await mutate(() => window.skillManager.syncSkills(false))
    return { healthy: result.healthy ?? 0, broken: result.broken ?? 0, missing: result.missing ?? 0, incomplete: result.incomplete ?? 0 }
  }, [mutate, refresh])
  const repairAll = useCallback(async () => {
    const result = await mutate(() => window.skillManager.syncSkills(true))
    return { fixed: result.fixed ?? 0, remaining: result.remaining ?? 0, missing: result.missing ?? 0, failures: result.failures ?? [] }
  }, [mutate])

  return { data, library, changeLibrary, appStatus, masterPath, apps, loading, refreshing, error, lastUpdated,
    mutating: pendingCount > 0, refresh, pauseSkillLink, resumeSkillLink, linkSkill,
    unlinkSkill, renameSkill, removeSkill, pauseApp, resumeApp, importSkill, importAllUnmanaged, syncAll, repairAll }
}
