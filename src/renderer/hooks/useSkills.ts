import { useState, useEffect, useCallback, useRef } from 'react'
import type { AppStatus, BatchResult, IpcResult, SkillsData } from '../lib/types'
import { previewSkills } from '../lib/preview'

export const isDesktop = typeof window !== 'undefined' && Boolean(window.skillManager)

function ensureOk<T extends IpcResult>(result: T): T {
  if (!result.ok) throw new Error(result.error || 'Operation failed')
  return result
}

export function useSkills() {
  const [data, setData] = useState<SkillsData | null>(null)
  const [appStatus, setAppStatus] = useState<Record<string, AppStatus> | null>(null)
  const [masterPath, setMasterPath] = useState('')
  const [apps, setApps] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const mounted = useRef(false)
  const inFlight = useRef<Promise<void> | null>(null)
  const refreshAgain = useRef(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  // Coalesce watcher bursts; a change during a fetch always gets one fresh pass.
  const refresh = useCallback((): Promise<void> => {
    refreshAgain.current = true
    if (inFlight.current) return inFlight.current
    const work = async () => {
      if (mounted.current) setRefreshing(true)
      try {
        while (refreshAgain.current && mounted.current) {
          refreshAgain.current = false
          if (!isDesktop) {
            setData(previewSkills)
            const ids = ['gemini', 'cursor', 'claude', 'codex', 'copilot', 'openclaw', 'opencode', 'hermes']
            setApps(ids)
            setMasterPath('~/.allskills')
            setAppStatus(Object.fromEntries(ids.map((app) => {
              const active = previewSkills.skills.filter((skill) => skill.links[app]).length
              const inactive = previewSkills.skills.filter((skill) => skill.inactive.includes(app)).length
              return [app, { active, inactive, excluded: active === 0 && inactive > 0 }]
            })))
          } else {
            const [skills, status, hub, catalog] = await Promise.all([
              window.skillManager.getSkills(), window.skillManager.getAppStatus(),
              window.skillManager.getMasterPath(), window.skillManager.getApps()
            ])
            if (!mounted.current) return
            ensureOk(skills)
            ensureOk(status)
            if (!skills.data || !status.data) throw new Error('The app returned an incomplete skill snapshot.')
            setData(skills.data)
            setAppStatus(status.data)
            setMasterPath(hub)
            setApps(catalog.map((app) => app.id))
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
    void refresh()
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
  const removeSkill = useCallback(async (skill: string) => { await mutate(() => window.skillManager.removeSkill(skill)) }, [mutate])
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
    if (!isDesktop) { await refresh(); return { healthy: previewSkills.healthy, broken: previewSkills.broken, missing: 0 } }
    const result = await mutate(() => window.skillManager.syncSkills(false))
    return { healthy: result.healthy ?? 0, broken: result.broken ?? 0, missing: result.missing ?? 0 }
  }, [mutate, refresh])
  const repairAll = useCallback(async () => {
    const result = await mutate(() => window.skillManager.syncSkills(true))
    return { fixed: result.fixed ?? 0, remaining: result.remaining ?? 0, missing: result.missing ?? 0, failures: result.failures ?? [] }
  }, [mutate])

  return { data, appStatus, masterPath, apps, loading, refreshing, error, lastUpdated,
    mutating: pendingCount > 0, refresh, pauseSkillLink, resumeSkillLink, linkSkill,
    unlinkSkill, renameSkill, removeSkill, pauseApp, resumeApp, importSkill, importAllUnmanaged, syncAll, repairAll }
}
