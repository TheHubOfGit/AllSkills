import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { Toaster, toast } from 'sonner'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { useSkills } from './hooks/useSkills'
import { useSettings } from './hooks/useSettings'
import { Layout } from './components/Layout'
import { StatsBar } from './components/StatsBar'
import { SearchFilter } from './components/SearchFilter'
import { AppToggleBar } from './components/AppToggleBar'
import { SkillGrid } from './components/SkillGrid'
import { SkillKanban } from './components/SkillKanban'
import { OrphanSection } from './components/OrphanSection'
import { ImportModal } from './components/ImportModal'
import { LinkModal } from './components/LinkModal'
import { RenameModal } from './components/RenameModal'
import { HubSetupModal } from './components/HubSetupModal'
import { SettingsModal } from './components/SettingsModal'
import type { AppSettings, AppSettingsPatch } from './lib/types'

export type ViewMode = 'grid' | 'kanban'
export type StatusFilter = 'all' | 'broken' | 'unlinked' | 'unmanaged'

export default function App() {
  const {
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
    linkSkill,
    renameSkill,
    removeSkill,
    pauseApp,
    resumeApp,
    importSkill,
    importAllUnmanaged,
    syncAll,
    repairAll
  } = useSkills()
  const {
    settings,
    hubSetupStatus,
    saveSettings,
    browseHubDirectory,
    runHubSetup,
    dismissHubSetupPrompt,
    refresh: refreshSettings
  } = useSettings()
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterApp, setFilterApp] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [hubSetupOpen, setHubSetupOpen] = useState(false)
  const [hubSetupBusy, setHubSetupBusy] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const orphanSectionRef = useRef<HTMLDivElement | null>(null)
  const [linkModal, setLinkModal] = useState<{ open: boolean; skill: string }>({
    open: false,
    skill: ''
  })
  const [renameModal, setRenameModal] = useState<{ open: boolean; skill: string }>({
    open: false,
    skill: ''
  })

  useEffect(() => {
    setViewMode(settings.defaultViewMode)
  }, [settings.defaultViewMode])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    if (!settings.autoRefresh) {
      return
    }

    const intervalId = window.setInterval(() => {
      refresh().catch(() => undefined)
    }, 30000)

    return () => window.clearInterval(intervalId)
  }, [refresh, settings.autoRefresh])

  useEffect(() => {
    if (hubSetupStatus.shouldPrompt) {
      setHubSetupOpen(true)
    }
  }, [hubSetupStatus.shouldPrompt])

  const confirmAction = useCallback(
    (message: string) => {
      if (!settings.confirmDestructiveActions) {
        return true
      }
      return window.confirm(message)
    },
    [settings.confirmDestructiveActions]
  )

  const skills = data?.skills || []
  const unlinkedCount = useMemo(
    () =>
      skills.filter(
        (skill) =>
          Object.keys(skill.links).length === 0 && skill.inactive.length === 0
      ).length,
    [skills]
  )

  const filteredSkills = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return skills.filter((skill) => {
      if (query) {
        const linkedApps = Object.keys(skill.links)
        const haystack = [
          skill.name,
          skill.description,
          skill.path,
          skill.hubPath || '',
          ...linkedApps,
          ...skill.inactive
        ]
          .join(' ')
          .toLowerCase()

        if (!haystack.includes(query)) return false
      }

      if (filterApp) {
        const hasLink = skill.links[filterApp] || skill.inactive.includes(filterApp)
        if (!hasLink) return false
      }

      if (statusFilter === 'broken') {
        return Object.values(skill.links).some((link) => !link.healthy)
      }

      if (statusFilter === 'unlinked') {
        return Object.keys(skill.links).length === 0 && skill.inactive.length === 0
      }

      return true
    })
  }, [filterApp, searchQuery, skills, statusFilter])

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || Boolean(filterApp) || statusFilter !== 'all'

  const clearFilters = useCallback(() => {
    setSearchQuery('')
    setFilterApp(null)
    setStatusFilter('all')
  }, [])

  const handleStatusFilterChange = useCallback((nextFilter: StatusFilter) => {
    setStatusFilter(nextFilter)

    if (nextFilter === 'unmanaged') {
      window.setTimeout(() => {
        orphanSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start'
        })
      }, 40)
    }
  }, [])

  const handleRevealPath = useCallback(async (targetPath: string) => {
    if (!targetPath) return

    if (!window.skillManager?.revealPath) {
      toast.info('Reveal is available in the desktop app')
      return
    }

    const result = await window.skillManager.revealPath(targetPath)
    if (!result.ok) {
      toast.error(result.error || 'Unable to reveal path')
    }
  }, [])

  const handleCopyHubPath = useCallback(async () => {
    if (!masterPath) return

    await navigator.clipboard.writeText(masterPath)
    toast.success('Hub path copied')
  }, [masterPath])

  const handleBrowseSkillPath = useCallback(async () => {
    if (!window.skillManager?.chooseSkillPath) {
      toast.info('Browse is available in the desktop app')
      return null
    }

    const result = await window.skillManager.chooseSkillPath()
    if (!result.ok) {
      toast.error(result.error || 'Unable to choose a skill')
      return null
    }

    return result.path || null
  }, [])

  const handleSync = useCallback(async () => {
    if (busyAction) return

    setBusyAction('sync')
    try {
      const result = await syncAll()
      toast.success(`Sync: ${result.healthy} healthy, ${result.broken} broken`)
    } catch (e: any) {
      toast.error(e.message || 'Sync failed')
    } finally {
      setBusyAction(null)
    }
  }, [busyAction, syncAll])

  const handleFix = useCallback(async () => {
    if (busyAction) return

    if (
      !confirmAction(
        'Recreate broken links where the app can determine the correct target?'
      )
    ) {
      return
    }

    setBusyAction('fix')
    try {
      const result = await repairAll()
      toast.success(`Fixed ${result.fixed} broken links`)
    } catch (e: any) {
      toast.error(e.message || 'Repair failed')
    } finally {
      setBusyAction(null)
    }
  }, [busyAction, confirmAction, repairAll])

  const handleImportAll = useCallback(async () => {
    if (busyAction) return

    if (
      !confirmAction(
        'Import unmanaged skills from every supported app into the shared hub?'
      )
    ) {
      return
    }

    setBusyAction('importAll')
    try {
      const result = await importAllUnmanaged()
      toast.success(`Imported ${result.count} skill(s)`)
    } catch (e: any) {
      toast.error(e.message || 'Import failed')
    } finally {
      setBusyAction(null)
    }
  }, [busyAction, confirmAction, importAllUnmanaged])

  const handleImport = useCallback(
    async (path: string) => {
      setBusyAction('import')
      try {
        const result = await importSkill(path)
        toast.success(`Imported '${result.name ?? path}'`)
      } catch (e: any) {
        toast.error(e.message || 'Import failed')
      } finally {
        setBusyAction(null)
      }
    },
    [importSkill]
  )

  const handleLink = useCallback(
    async (skill: string, app: string, alias?: string) => {
      try {
        await linkSkill(skill, app, alias)
        toast.success(`Linked '${skill}' → ${app}`)
      } catch (e: any) {
        toast.error(e.message || 'Link failed')
      }
    },
    [linkSkill]
  )

  const handlePause = useCallback(
    async (skill: string, app: string) => {
      try {
        await pauseSkillLink(skill, app)
        toast.success(`Paused '${skill}' in ${app}`)
      } catch (e: any) {
        toast.error(e.message || 'Pause failed')
      }
    },
    [pauseSkillLink]
  )

  const handleResume = useCallback(
    async (skill: string, app: string) => {
      try {
        await resumeSkillLink(skill, app)
        toast.success(`Resumed '${skill}' in ${app}`)
      } catch (e: any) {
        toast.error(e.message || 'Resume failed')
      }
    },
    [resumeSkillLink]
  )

  const handleRename = useCallback(
    async (oldName: string, newName: string) => {
      try {
        await renameSkill(oldName, newName)
        toast.success(`Renamed '${oldName}' → '${newName}'`)
      } catch (e: any) {
        toast.error(e.message || 'Rename failed')
      }
    },
    [renameSkill]
  )

  const handleRemove = useCallback(
    async (skill: string) => {
      if (
        !confirmAction(
          `Remove '${skill}' from the hub and delete all managed links to it?`
        )
      ) {
        return
      }

      try {
        await removeSkill(skill)
        toast.success(`Removed '${skill}'`)
      } catch (e: any) {
        toast.error(e.message || 'Remove failed')
      }
    },
    [confirmAction, removeSkill]
  )

  const handleSaveSettings = useCallback(
    async (nextSettings: AppSettings) => {
      const patch: AppSettingsPatch = {
        theme: nextSettings.theme,
        defaultViewMode: nextSettings.defaultViewMode,
        autoRefresh: nextSettings.autoRefresh,
        confirmDestructiveActions: nextSettings.confirmDestructiveActions
      }

      if (settings.hubPathSource !== 'env') {
        const nextHubPath = nextSettings.hubPath.trim()
        if (nextHubPath && nextHubPath !== settings.hubPath) {
          patch.hubPath = nextHubPath
        }
      }

      const result = await saveSettings(patch)
      if (!result.ok || !result.data) {
        toast.error(result.error || 'Failed to save settings')
        return
      }

      if (patch.hubPath && patch.hubPath !== settings.hubPath) {
        toast.success(`Skill hub moved to ${result.data.hubPath}`)
      } else {
        toast.success('Settings saved')
      }

      setViewMode(result.data.defaultViewMode)
      setSettingsOpen(false)
      await refresh()
    },
    [refresh, saveSettings, settings.hubPath, settings.hubPathSource]
  )

  const handleRunHubSetup = useCallback(
    async (migrateLegacy: boolean) => {
      setHubSetupBusy(true)
      try {
        const result = await runHubSetup(migrateLegacy)
        if (!result.ok || !result.data) {
          toast.error(result.error || 'Unable to initialize the hub')
          return
        }

        setHubSetupOpen(false)
        await Promise.all([refresh(), refreshSettings()])

        toast.success(
          migrateLegacy
            ? 'Skill hub created and legacy skills migrated'
            : 'Skill hub initialized'
        )
      } finally {
        setHubSetupBusy(false)
      }
    },
    [refresh, refreshSettings, runHubSetup]
  )

  const handleDismissHubSetup = useCallback(async () => {
    setHubSetupBusy(true)
    try {
      const result = await dismissHubSetupPrompt()
      if (!result.ok) {
        toast.error(result.error || 'Unable to dismiss the setup prompt')
        return
      }
      setHubSetupOpen(false)
    } finally {
      setHubSetupBusy(false)
    }
  }, [dismissHubSetupPrompt])

  const handleToggleApp = useCallback(
    async (app: string, enabled: boolean) => {
      try {
        if (enabled) {
          // Activation is non-destructive — apply immediately.
          const result = await resumeApp(app)
          toast.success(`Resumed ${result.count} skills in ${app}`)
        } else {
          const managedCount = appStatus?.[app]?.active ?? 0
          if (
            !confirmAction(
              `Pause ${managedCount} managed link${managedCount === 1 ? '' : 's'} in ${app}? You can resume any time.`
            )
          ) {
            return
          }
          const result = await pauseApp(app)
          toast.success(`Paused ${result.count} skills in ${app}`)
        }
      } catch (e: any) {
        toast.error(e.message || 'Operation failed')
      }
    },
    [appStatus, confirmAction, pauseApp, resumeApp]
  )

  const handleImportOrphan = useCallback(
    async (path: string) => {
      try {
        const result = await importSkill(path)
        toast.success(`Imported '${result.name ?? path}'`)
      } catch (e: any) {
        toast.error(e.message || 'Import failed')
      }
    },
    [importSkill]
  )

  return (
    <>
      <Layout
        masterPath={masterPath}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onSync={handleSync}
        onFix={handleFix}
        onImportAll={handleImportAll}
        onImport={() => setImportModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onRevealHubPath={() => handleRevealPath(masterPath)}
        onCopyHubPath={handleCopyHubPath}
        busyAction={busyAction}
        refreshing={refreshing}
      >
        {error ? (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Unable to load skills</p>
                <p className="mt-0.5 text-red-200/80">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refresh()}
              className="inline-flex shrink-0 items-center gap-1.5 self-stretch rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20 sm:self-auto"
              aria-label="Retry loading skills"
            >
              <RotateCw size={13} />
              Retry
            </button>
          </div>
        ) : null}

        <StatsBar
          total={data?.total || 0}
          healthy={data?.healthy || 0}
          broken={data?.broken || 0}
          orphans={data?.orphans || 0}
          unlinked={unlinkedCount}
          loading={loading && !data}
          activeFilter={statusFilter}
          onFilterChange={handleStatusFilterChange}
        />

        <SearchFilter
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filterApp={filterApp}
          onFilterAppChange={setFilterApp}
          apps={apps}
          resultCount={filteredSkills.length}
          totalCount={skills.length}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
        />

        <AppToggleBar
          apps={apps}
          appStatus={appStatus}
          onToggle={handleToggleApp}
        />

        {viewMode === 'grid' ? (
          <SkillGrid
            skills={filteredSkills}
            apps={apps}
            loading={loading && !data}
            masterPath={masterPath}
            onLink={(skill: string) => setLinkModal({ open: true, skill })}
            onRename={(skill: string) => setRenameModal({ open: true, skill })}
            onRemove={handleRemove}
            onRemoveLink={handlePause}
            onActivate={handleResume}
            onRevealPath={handleRevealPath}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearFilters}
          />
        ) : (
          <SkillKanban
            skills={filteredSkills}
            apps={apps}
            loading={loading && !data}
            masterPath={masterPath}
            onLink={(skill: string) => setLinkModal({ open: true, skill })}
            onRename={(skill: string) => setRenameModal({ open: true, skill })}
            onRemove={handleRemove}
            onRemoveLink={handlePause}
            onActivate={handleResume}
            onRevealPath={handleRevealPath}
          />
        )}

        <div ref={orphanSectionRef}>
          <OrphanSection
            orphans={data?.orphanDetails || []}
            onImport={handleImportOrphan}
            forceExpanded={statusFilter === 'unmanaged'}
            onRevealPath={handleRevealPath}
          />
        </div>
      </Layout>

      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImport}
        onBrowsePath={handleBrowseSkillPath}
      />

      <LinkModal
        open={linkModal.open}
        skill={linkModal.skill}
        apps={apps}
        onClose={() => setLinkModal({ open: false, skill: '' })}
        onLink={handleLink}
      />

      <RenameModal
        open={renameModal.open}
        skill={renameModal.skill}
        onClose={() => setRenameModal({ open: false, skill: '' })}
        onRename={handleRename}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        hubSetupStatus={hubSetupStatus}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
        onBrowseDirectory={browseHubDirectory}
        onOpenHubSetup={() => {
          setSettingsOpen(false)
          setHubSetupOpen(true)
        }}
      />

      <HubSetupModal
        open={hubSetupOpen}
        status={hubSetupStatus}
        busy={hubSetupBusy}
        onClose={() => setHubSetupOpen(false)}
        onDismiss={handleDismissHubSetup}
        onCreate={() => handleRunHubSetup(false)}
        onCreateAndMigrate={() => handleRunHubSetup(true)}
      />

      <Toaster
        theme={settings.theme}
        position="bottom-right"
        toastOptions={{
          style: {
            background:
              settings.theme === 'dark' ? 'oklch(0.2 0.005 285)' : '#ffffff',
            border:
              settings.theme === 'dark'
                ? '1px solid oklch(0.3 0.005 285)'
                : '1px solid #d6deea',
            color: settings.theme === 'dark' ? 'oklch(0.922 0 0)' : '#132033'
          }
        }}
      />
    </>
  )
}
