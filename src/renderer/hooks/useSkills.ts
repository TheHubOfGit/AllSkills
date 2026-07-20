import { useState, useEffect, useCallback, useRef } from 'react'
import type { AppStatus, IpcResult, SkillInfo, SkillsData } from '../lib/types'

const isElectron = typeof window !== 'undefined' && !!window.skillManager

interface UseSkillsReturn {
  data: SkillsData | null
  appStatus: Record<string, AppStatus> | null
  masterPath: string
  apps: string[]
  loading: boolean
  refreshing: boolean
  error: string | null
  refresh: () => Promise<void>
  pauseSkillLink: (skill: string, app: string) => Promise<void>
  resumeSkillLink: (skill: string, app: string) => Promise<void>
  linkSkill: (skill: string, app: string, alias?: string) => Promise<void>
  unlinkSkill: (skill: string, app: string) => Promise<void>
  renameSkill: (oldName: string, newName: string) => Promise<void>
  removeSkill: (skill: string) => Promise<void>
  pauseApp: (app: string) => Promise<{ count: number }>
  resumeApp: (app: string) => Promise<{ count: number }>
  importSkill: (path: string) => Promise<{ name?: string }>
  importAllUnmanaged: (appFilter?: string) => Promise<{ count: number }>
  syncAll: () => Promise<{ healthy: number; broken: number }>
  repairAll: () => Promise<{ fixed: number }>
}

function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function ensureOk<T extends IpcResult>(result: T): T {
  if (!result.ok) {
    throw new Error(result.error || 'Operation failed')
  }
  return result
}

export function useSkills(): UseSkillsReturn {
  const [data, setData] = useState<SkillsData | null>(null)
  const [appStatus, setAppStatus] = useState<Record<string, AppStatus> | null>(null)
  const [masterPath, setMasterPath] = useState('')
  const [apps, setApps] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep a ref-mirror of the current data so mutators can compute optimistic
  // updates without re-binding callbacks every render.
  const dataRef = useRef<SkillsData | null>(null)
  useEffect(() => {
    dataRef.current = data
  }, [data])

  const appStatusRef = useRef<Record<string, AppStatus> | null>(null)
  useEffect(() => {
    appStatusRef.current = appStatus
  }, [appStatus])

  const refresh = useCallback(async () => {
    try {
      // Distinguish first load (data === null → show skeleton via `loading`)
      // from subsequent refreshes (keep last-known UI; expose `refreshing`).
      if (dataRef.current === null) {
        setLoading(true)
      } else {
        setRefreshing(true)
      }
      setError(null)

      if (!isElectron) {
        await new Promise((r) => setTimeout(r, 300))
        setData({
          skills: [
            { name: 'code-review', type: 'directory', path: 'code-review/', description: 'Review code changes for correctness, regressions, and missing test coverage.', links: { claude: { path: '~/.claude/skills/code-review', healthy: true }, cursor: { path: '~/.cursor/skills-cursor/code-review', healthy: true }, copilot: { path: '~/.copilot/skills/code-review', healthy: true } }, inactive: ['gemini'] },
            { name: 'debugging', type: 'directory', path: 'debugging/', description: 'Trace failing behavior, isolate the root cause, and propose the smallest reliable fix.', links: { claude: { path: '~/.claude/skills/debugging', healthy: true }, gemini: { path: '~/.gemini/skills/debugging', healthy: true } }, inactive: [] },
            { name: 'testing-helpers', type: 'directory', path: 'testing-helpers/', description: 'Generate targeted test scaffolding and narrow validation workflows for edited code.', links: { cursor: { path: '~/.cursor/skills-cursor/testing-helpers', healthy: false }, codex: { path: '~/.codex/skills/testing-helpers', healthy: true } }, inactive: ['claude'] },
            { name: 'refactoring', type: 'directory', path: 'refactoring/', description: 'Restructure code while preserving behavior and keeping changes incremental.', links: { claude: { path: '~/.claude/skills/refactoring', healthy: true }, cursor: { path: '~/.cursor/skills-cursor/refactoring', healthy: true }, gemini: { path: '~/.gemini/skills/refactoring', healthy: true }, copilot: { path: '~/.copilot/skills/refactoring', healthy: true } }, inactive: [] },
            { name: 'documentation', type: 'file', path: 'documentation.md', description: 'Draft and revise docs with concise technical explanations and examples.', links: { claude: { path: '~/.claude/skills/documentation.md', healthy: true } }, inactive: [] },
            { name: 'git-workflow', type: 'directory', path: 'git-workflow/', description: 'Guide branching, commit hygiene, and safe repository operations during development.', links: {}, inactive: [] },
            { name: 'api-design', type: 'directory', path: 'api-design/', description: 'Design stable interfaces with clear contracts, edge cases, and evolution paths.', links: { gemini: { path: '~/.gemini/skills/api-design', healthy: true }, codex: { path: '~/.codex/skills/api-design', healthy: true }, openclaw: { path: '~/.openclaw/skills/api-design', healthy: true } }, inactive: [] },
            { name: 'performance', type: 'directory', path: 'performance/', description: 'Profile bottlenecks and recommend focused optimizations with measurable impact.', links: { cursor: { path: '~/.cursor/skills-cursor/performance', healthy: true } }, inactive: ['copilot', 'claude'] },
          ],
          total: 8,
          healthy: 14,
          broken: 1,
          orphans: 2,
          orphanDetails: [
            { name: 'old-snippets', app: 'cursor', path: '~/.cursor/skills-cursor/old-snippets', isSymlink: false },
            { name: 'legacy-rules', app: 'claude', path: '~/.claude/skills/legacy-rules', isSymlink: false }
          ]
        })
        setAppStatus({
          gemini: { active: 2, inactive: 1, excluded: false },
          cursor: { active: 3, inactive: 0, excluded: false },
          claude: { active: 3, inactive: 2, excluded: false },
          codex: { active: 2, inactive: 0, excluded: false },
          copilot: { active: 2, inactive: 1, excluded: false },
          openclaw: { active: 1, inactive: 0, excluded: false },
          opencode: { active: 0, inactive: 0, excluded: false }
        })
        return
      }

      const [skillsResult, statusResult] = await Promise.all([
        window.skillManager.getSkills(),
        window.skillManager.getAppStatus()
      ])

      const nextMasterPath = await window.skillManager.getMasterPath()
      setMasterPath(nextMasterPath)

      if (skillsResult.ok) {
        setData(skillsResult.data!)
      } else {
        setError(skillsResult.error || 'Failed to load skills')
      }

      if (statusResult.ok) {
        setAppStatus(statusResult.data!)
      }
    } catch (e: any) {
      setError(e.message || 'Unknown error')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    async function init() {
      if (!isElectron) {
        setMasterPath('~/.allskills')
        setApps(['gemini', 'cursor', 'claude', 'codex', 'copilot', 'openclaw', 'opencode'])
        await refresh()
        return
      }
      const [mp, appsList] = await Promise.all([
        window.skillManager.getMasterPath(),
        window.skillManager.getApps()
      ])
      setMasterPath(mp)
      setApps(appsList)
      await refresh()
    }
    init()
  }, [refresh])

  useEffect(() => {
    if (!isElectron || !window.skillManager.onSkillsChanged) return
    const unsubscribe = window.skillManager.onSkillsChanged(() => {
      refresh()
    })
    return unsubscribe
  }, [refresh])

  // Helper: apply an optimistic update, run IPC, reconcile or rollback.
  const runOptimistic = useCallback(
    async <T extends IpcResult>(
      mutate: (snapshot: SkillsData) => SkillsData,
      mutateStatus: ((snapshot: Record<string, AppStatus>) => Record<string, AppStatus>) | null,
      ipc: () => Promise<T>
    ): Promise<T> => {
      const snapshot = dataRef.current ? clonePlain(dataRef.current) : null
      const statusSnapshot = appStatusRef.current
        ? clonePlain(appStatusRef.current)
        : null

      if (snapshot) {
        try {
          setData(mutate(clonePlain(snapshot)))
        } catch {
          // If the optimistic delta itself throws, skip it and fall back to refresh.
        }
      }
      if (statusSnapshot && mutateStatus) {
        try {
          setAppStatus(mutateStatus(clonePlain(statusSnapshot)))
        } catch {
          // skip optimistic status update
        }
      }

      try {
        const result = await ipc()
        if (!result.ok) {
          if (snapshot) setData(snapshot)
          if (statusSnapshot) setAppStatus(statusSnapshot)
          throw new Error(result.error || 'Operation failed')
        }
        // Background reconcile against server-of-truth.
        refresh().catch(() => undefined)
        return result
      } catch (err) {
        if (snapshot) setData(snapshot)
        if (statusSnapshot) setAppStatus(statusSnapshot)
        throw err
      }
    },
    [refresh]
  )

  const pauseSkillLink = useCallback(
    async (skill: string, app: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target = snap.skills.find((s) => s.name === skill)
          if (!target) return snap
          const wasHealthy = target.links[app]?.healthy
          delete target.links[app]
          if (!target.inactive.includes(app)) target.inactive.push(app)
          if (wasHealthy) snap.healthy = Math.max(0, snap.healthy - 1)
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          if (entry.active > 0) entry.active -= 1
          entry.inactive += 1
          entry.excluded = entry.active === 0 && entry.inactive > 0
          return status
        },
        () => window.skillManager.deactivateSkill(skill, app)
      )
    },
    [runOptimistic]
  )

  const resumeSkillLink = useCallback(
    async (skill: string, app: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target = snap.skills.find((s) => s.name === skill)
          if (!target) return snap
          target.inactive = target.inactive.filter((a) => a !== app)
          // Assume the link will be healthy after activation; the refresh
          // will correct this if not.
          target.links[app] = target.links[app] || {
            path: '',
            healthy: true
          }
          target.links[app].healthy = true
          snap.healthy += 1
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          if (entry.inactive > 0) entry.inactive -= 1
          entry.active += 1
          entry.excluded = entry.active === 0 && entry.inactive > 0
          return status
        },
        () => window.skillManager.activateSkill(skill, app)
      )
    },
    [runOptimistic]
  )

  const linkSkillMutator = useCallback(
    async (skill: string, app: string, alias?: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target = snap.skills.find((s) => s.name === skill)
          if (!target) return snap
          target.links[app] = target.links[app] || { path: '', healthy: true }
          target.links[app].healthy = true
          target.inactive = target.inactive.filter((a) => a !== app)
          snap.healthy += 1
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          entry.active += 1
          entry.excluded = entry.active === 0 && entry.inactive > 0
          return status
        },
        () => window.skillManager.linkSkill(skill, app, alias)
      )
    },
    [runOptimistic]
  )

  const unlinkSkillMutator = useCallback(
    async (skill: string, app: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target = snap.skills.find((s) => s.name === skill)
          if (!target) return snap
          const wasHealthy = target.links[app]?.healthy
          delete target.links[app]
          if (wasHealthy) snap.healthy = Math.max(0, snap.healthy - 1)
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          if (entry.active > 0) entry.active -= 1
          entry.excluded = entry.active === 0 && entry.inactive > 0
          return status
        },
        () => window.skillManager.unlinkSkill(skill, app)
      )
    },
    [runOptimistic]
  )

  const renameSkillMutator = useCallback(
    async (oldName: string, newName: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target: SkillInfo | undefined = snap.skills.find(
            (s) => s.name === oldName
          )
          if (!target) return snap
          target.name = newName
          return snap
        },
        null,
        () => window.skillManager.renameSkill(oldName, newName)
      )
    },
    [runOptimistic]
  )

  const removeSkillMutator = useCallback(
    async (skill: string) => {
      if (!isElectron) return
      await runOptimistic(
        (snap) => {
          const target = snap.skills.find((s) => s.name === skill)
          if (target) {
            const linkedHealthy = Object.values(target.links).filter(
              (l) => l.healthy
            ).length
            const linkedBroken = Object.values(target.links).filter(
              (l) => !l.healthy
            ).length
            snap.healthy = Math.max(0, snap.healthy - linkedHealthy)
            snap.broken = Math.max(0, snap.broken - linkedBroken)
          }
          snap.skills = snap.skills.filter((s) => s.name !== skill)
          snap.total = snap.skills.length
          return snap
        },
        (status) => {
          // Decrement active counts per app this skill was linked to.
          // We don't have the data here; status will reconcile on refresh.
          return status
        },
        () => window.skillManager.removeSkill(skill)
      )
    },
    [runOptimistic]
  )

  const pauseApp = useCallback(
    async (app: string) => {
      if (!isElectron) return { count: 0 }
      // Optimistic: move every link in `app` to inactive across all skills.
      const result = await runOptimistic(
        (snap) => {
          let healthyDelta = 0
          for (const skill of snap.skills) {
            if (skill.links[app]) {
              if (skill.links[app].healthy) healthyDelta += 1
              delete skill.links[app]
              if (!skill.inactive.includes(app)) skill.inactive.push(app)
            }
          }
          snap.healthy = Math.max(0, snap.healthy - healthyDelta)
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          entry.inactive += entry.active
          entry.active = 0
          entry.excluded = entry.inactive > 0
          return status
        },
        () => window.skillManager.deactivateApp(app)
      )
      return { count: (result as any).count ?? 0 }
    },
    [runOptimistic]
  )

  const resumeApp = useCallback(
    async (app: string) => {
      if (!isElectron) return { count: 0 }
      const result = await runOptimistic(
        (snap) => {
          let restored = 0
          for (const skill of snap.skills) {
            if (skill.inactive.includes(app)) {
              skill.inactive = skill.inactive.filter((a) => a !== app)
              skill.links[app] = skill.links[app] || { path: '', healthy: true }
              skill.links[app].healthy = true
              restored += 1
            }
          }
          snap.healthy += restored
          return snap
        },
        (status) => {
          const entry = status[app]
          if (!entry) return status
          entry.active += entry.inactive
          entry.inactive = 0
          entry.excluded = false
          return status
        },
        () => window.skillManager.activateApp(app)
      )
      return { count: (result as any).count ?? 0 }
    },
    [runOptimistic]
  )

  // Non-optimistic — server may alter alias / autodetect descriptions.
  const importSkillMutator = useCallback(
    async (path: string) => {
      if (!isElectron) return { name: undefined }
      const result = ensureOk(await window.skillManager.importSkill(path))
      refresh().catch(() => undefined)
      return { name: (result as any).name as string | undefined }
    },
    [refresh]
  )

  // Non-optimistic — fans out to many imports, server is source of truth.
  const importAllUnmanaged = useCallback(
    async (appFilter?: string) => {
      if (!isElectron) return { count: 0 }
      const result = ensureOk(await window.skillManager.importAll(appFilter))
      refresh().catch(() => undefined)
      return { count: (result as any).count ?? 0 }
    },
    [refresh]
  )

  // Non-optimistic — sync only reports health; doesn't mutate state.
  const syncAllMutator = useCallback(async () => {
    if (!isElectron) return { healthy: 0, broken: 0 }
    const result = ensureOk(await window.skillManager.syncSkills(false))
    refresh().catch(() => undefined)
    return {
      healthy: (result as any).healthy ?? 0,
      broken: (result as any).broken ?? 0
    }
  }, [refresh])

  // Non-optimistic — repair may fix or leave broken links; rely on refresh.
  const repairAll = useCallback(async () => {
    if (!isElectron) return { fixed: 0 }
    const result = ensureOk(await window.skillManager.syncSkills(true))
    refresh().catch(() => undefined)
    return { fixed: (result as any).fixed ?? 0 }
  }, [refresh])

  return {
    data,
    appStatus,
    masterPath,
    apps,
    loading,
    refreshing,
    error,
    refresh,
    pauseSkillLink,
    resumeSkillLink,
    linkSkill: linkSkillMutator,
    unlinkSkill: unlinkSkillMutator,
    renameSkill: renameSkillMutator,
    removeSkill: removeSkillMutator,
    pauseApp,
    resumeApp,
    importSkill: importSkillMutator,
    importAllUnmanaged,
    syncAll: syncAllMutator,
    repairAll
  }
}
