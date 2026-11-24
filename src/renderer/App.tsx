import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { Toaster, toast } from 'sonner'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { useSkills, isDesktop } from './hooks/useSkills'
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
import { SkillDetailsModal } from './components/SkillDetailsModal'
import { filterSkills, skillState, type SortOrder, type StatusFilter } from './lib/skill-filters'
import type { BatchResult, SkillInfo } from './lib/types'
import type { AppSettings, AppSettingsPatch } from './lib/types'

export type ViewMode = 'grid' | 'kanban'
export type { StatusFilter } from './lib/skill-filters'
const EMPTY_SKILLS: SkillInfo[] = []

function reportBatch(result: BatchResult, verb: string) {
  if (result.failures.length) {
    toast.warning(`${verb} ${result.count}. ${result.failures.length} could not be completed.`, { description: result.failures.map((failure) => `${failure.name}: ${failure.error}`).join('\n'), duration: 12000 })
  } else toast.success(`${verb} ${result.count} skill${result.count === 1 ? '' : 's'}`)
}

export default function App() {
  const {
    data,
    appStatus,
    masterPath,
    apps: backendApps,
    loading,
    refreshing,
    mutating,
    lastUpdated,
    unlinkSkill,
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
    error: settingsError,
    hubSetupStatus,
    saveSettings,
    browseHubDirectory,
    runHubSetup,
    dismissHubSetupPrompt,
    refresh: refreshSettings
  } = useSettings()
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<SortOrder>('name')
  const [inspectedSkill, setInspectedSkill] = useState<string | null>(null)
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
      if (document.visibilityState === 'visible') void refresh()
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

  const appDefinitions = useMemo(() => settings.appCatalog.length
    ? settings.appCatalog
    : backendApps.map((id) => ({ id, label: id, primary: '', paths: [], source: 'built-in' as const })), [settings.appCatalog, backendApps])
  const hiddenAppIds = useMemo(() => new Set(settings.hiddenAppIds), [settings.hiddenAppIds])
  const visibleAppDefinitions = useMemo(
    () => appDefinitions.filter((app) => !hiddenAppIds.has(app.id)),
    [appDefinitions, hiddenAppIds]
  )
  const apps = useMemo(
    () => visibleAppDefinitions.map((app) => app.id),
    [visibleAppDefinitions]
  )
  const visibleAppSet = useMemo(() => new Set(apps), [apps])
  const appLabels = useMemo(
    () => Object.fromEntries(appDefinitions.map((app) => [app.id, app.label])),
    [appDefinitions]
  )

  useEffect(() => {
    if (filterApp && !visibleAppSet.has(filterApp)) setFilterApp(null)
  }, [filterApp, visibleAppSet])

  const skills = data?.skills || EMPTY_SKILLS
  const visibleOrphans = useMemo(
    () => (data?.orphanDetails || []).filter((orphan) => visibleAppSet.has(orphan.app)),
    [data?.orphanDetails, visibleAppSet]
  )
  const discoveredCounts = useMemo(() => visibleOrphans.reduce<Record<string, number>>((counts, skill) => {
    counts[skill.app] = (counts[skill.app] || 0) + 1
    return counts
  }, {}), [visibleOrphans])
  const unlinkedCount = useMemo(
    () =>
      skills.filter(
        (skill) =>
          !Object.keys(skill.links).some((app) => visibleAppSet.has(app)) &&
          !skill.inactive.some((app) => visibleAppSet.has(app))
      ).length,
    [skills, visibleAppSet]
  )

  const filteredSkills = useMemo(() => filterSkills(skills, {
    query: searchQuery, app: filterApp, status: statusFilter, visibleApps: visibleAppSet, labels: appLabels, sort: sortOrder
  }), [skills, searchQuery, filterApp, statusFilter, visibleAppSet, appLabels, sortOrder])
  const filteredOrphans = useMemo(() => visibleOrphans.filter((orphan) => {
    if (filterApp && orphan.app !== filterApp) return false
    const haystack = `${orphan.name} ${orphan.description || ''} ${orphan.path} ${orphan.app} ${orphan.source || ''} ${appLabels[orphan.app] || ''}`.toLowerCase()
    return searchQuery.toLowerCase().trim().split(/\s+/).every((word) => haystack.includes(word))
  }), [visibleOrphans, filterApp, searchQuery, appLabels])
  const counts = useMemo(() => {
    const states = skills.map((skill) => skillState(skill, visibleAppSet))
    return {
      missing: states.filter((state) => state.missing).length,
      broken: states.filter((state) => state.broken > 0).length,
      paused: states.filter((state) => state.paused > 0).length,
      healthy: states.filter((state) => !state.missing && state.links > 0 && !state.broken).length
    }
  }, [skills, visibleAppSet])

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
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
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

    try {
      const result = await window.skillManager.revealPath(targetPath)
      if (!result.ok) throw new Error(result.error || 'Unable to reveal path')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to reveal path') }
  }, [])

  const handleCopyHubPath = useCallback(async () => {
    if (!masterPath) return

    try { await navigator.clipboard.writeText(masterPath); toast.success('Hub path copied') }
    catch { toast.error('Unable to copy the hub path') }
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
      if (result.broken || result.missing) toast.warning(`Checked links: ${result.broken} broken, ${result.missing} missing sources`)
      else toast.success(`All ${result.healthy} checked links are healthy`)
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
      if (result.remaining || result.missing || result.failures.length) toast.warning(`Repaired ${result.fixed} links. ${result.remaining} broken links and ${result.missing} missing sources remain.`, { description: result.failures.map((failure: { name: string; error: string }) => `${failure.name}: ${failure.error}`).join('\n'), duration: 12000 })
      else toast.success(result.fixed ? `Repaired ${result.fixed} links` : 'No broken links need repair')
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
      reportBatch(result, 'Imported')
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
        throw e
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
        toast.success(`Linked '${skill}' → ${appLabels[app] || app}`)
      } catch (e: any) {
        throw e
      }
    },
    [linkSkill, appLabels]
  )

  const handlePause = useCallback(
    async (skill: string, app: string) => {
      try {
        await pauseSkillLink(skill, app)
        toast.success(`Paused '${skill}' in ${appLabels[app] || app}`)
      } catch (e: any) {
        toast.error(e.message || 'Pause failed')
      }
    },
    [pauseSkillLink, appLabels]
  )

  const handleResume = useCallback(
    async (skill: string, app: string) => {
      try {
        await resumeSkillLink(skill, app)
        toast.success(`Resumed '${skill}' in ${appLabels[app] || app}`)
      } catch (e: any) {
        toast.error(e.message || 'Resume failed')
      }
    },
    [resumeSkillLink, appLabels]
  )

  const handleRename = useCallback(
    async (oldName: string, newName: string) => {
      try {
        await renameSkill(oldName, newName)
        toast.success(`Renamed '${oldName}' → '${newName}'`)
      } catch (e: any) {
        throw e
      }
    },
    [renameSkill]
  )

  const handleRemove = useCallback(
    async (skill: string) => {
      if (
        !confirmAction(
          `Remove '${skill}' and its active app links? Its source will be kept in the hub’s .trash folder for recovery.`
        )
      ) {
        return
      }

      try {
        await removeSkill(skill)
        toast.success(`Removed '${skill}'. Its source is retained in the hub’s .trash folder.`)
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
        appIconTheme: nextSettings.appIconTheme,
        defaultViewMode: nextSettings.defaultViewMode,
        autoRefresh: nextSettings.autoRefresh,
        confirmDestructiveActions: nextSettings.confirmDestructiveActions,
        hiddenAppIds: nextSettings.hiddenAppIds,
        customApps: nextSettings.customApps
      }

      if (settings.hubPathSource !== 'env') {
        const nextHubPath = nextSettings.hubPath.trim()
        if (nextHubPath && nextHubPath !== settings.hubPath) {
          patch.hubPath = nextHubPath
        }
      }

      const result = await saveSettings(patch)
      if (!result.ok || !result.data) {
        throw new Error(result.error || 'Failed to save settings')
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
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Unable to initialize the hub')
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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update setup status')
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
          reportBatch(result, `Resumed in ${appLabels[app] || app}:`)
        } else {
          const managedCount = appStatus?.[app]?.active ?? 0
          if (
            !confirmAction(
              `Pause ${managedCount} managed link${managedCount === 1 ? '' : 's'} in ${appLabels[app] || app}? You can resume any time.`
            )
          ) {
            return
          }
          const result = await pauseApp(app)
          reportBatch(result, `Paused in ${appLabels[app] || app}:`)
        }
      } catch (e: any) {
        toast.error(e.message || 'Operation failed')
      }
    },
    [appStatus, confirmAction, pauseApp, resumeApp, appLabels]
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

  const handleUnlink = useCallback(async (skill: string, app: string) => {
    if (!confirmAction(`Disconnect '${skill}' from ${appLabels[app] || app}? The hub source will be kept.`)) return
    try { await unlinkSkill(skill, app); toast.success('App disconnected') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to disconnect app') }
  }, [confirmAction, unlinkSkill, appLabels])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        document.getElementById('skill-search')?.focus()
      }
      if ((event.metaKey || event.ctrlKey) && event.key === ',' && !mutating) {
        event.preventDefault(); setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [mutating])

  return (
    <>
      <Layout
        masterPath={masterPath}
        appIconTheme={settings.appIconTheme}
        onSync={handleSync}
        onFix={handleFix}
        onImportAll={handleImportAll}
        onImport={() => setImportModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onRevealHubPath={() => handleRevealPath(masterPath)}
        onCopyHubPath={handleCopyHubPath}
        busyAction={busyAction || (mutating ? 'mutation' : null)}
        lastUpdated={lastUpdated}
        preview={!isDesktop}
        refreshing={refreshing}
      >
        {settingsError && <p role="alert" className="form-error">Unable to load settings: {settingsError}</p>}
        {error ? (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-[var(--destructive)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Unable to load skills</p>
                <p className="mt-0.5 text-[var(--destructive)]/80">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refresh()}
              className="inline-flex shrink-0 items-center gap-1.5 self-stretch rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-[var(--destructive)] transition-colors hover:bg-red-500/20 sm:self-auto"
              aria-label="Retry loading skills"
            >
              <RotateCw size={13} />
              Retry
            </button>
          </div>
        ) : null}

        <fieldset disabled={mutating || Boolean(busyAction)} className="min-w-0 flex flex-col gap-4 lg:flex-row lg:items-start">
          <AppToggleBar
            apps={visibleAppDefinitions}
            discoveredCounts={discoveredCounts}
            appStatus={appStatus}
            selectedApp={filterApp}
            totalSkills={skills.length}
            onSelect={setFilterApp}
            onToggle={handleToggleApp}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3 pb-1 pt-1">
              <h2 className="library-title min-w-0 break-words">
                {statusFilter === 'unmanaged' ? 'Unmanaged skills' : filterApp ? `${appLabels[filterApp] || filterApp} skills` : 'Skill library'}
              </h2>
              <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                {mutating ? 'Saving changes…' : `${apps.length} visible apps`}
              </span>
            </div>
            {filterApp && (discoveredCounts[filterApp] || 0) > 0 && <p className="text-xs leading-5 text-[var(--muted-foreground)]">{(appStatus?.[filterApp]?.active || 0) + (appStatus?.[filterApp]?.inactive || 0)} managed skills · {discoveredCounts[filterApp]} installed outside the hub, listed below. Matching names at different source paths are kept separate.</p>}
            <SearchFilter
              sortOrder={sortOrder}
              onSortChange={setSortOrder}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              resultCount={statusFilter === 'unmanaged' ? filteredOrphans.length : filteredSkills.length + filteredOrphans.length}
              totalCount={statusFilter === 'unmanaged' ? visibleOrphans.length : skills.length + visibleOrphans.length}
              hasActiveFilters={hasActiveFilters}
              onClearFilters={clearFilters}
            />

            <StatsBar
              total={data?.total || 0}
              healthy={counts.healthy}
              broken={counts.broken}
              missing={counts.missing}
              paused={counts.paused}
              orphans={visibleOrphans.length}
              unlinked={unlinkedCount}
              loading={loading && !data}
              activeFilter={statusFilter}
              onFilterChange={handleStatusFilterChange}
            />

            {statusFilter === 'unmanaged' || (!loading && !filteredSkills.length && filteredOrphans.length > 0) ? null : viewMode === 'grid' || (!filteredSkills.length && !loading) ? (
              <SkillGrid
                onInspect={setInspectedSkill}
                skills={filteredSkills}
                apps={apps}
                appLabels={appLabels}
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
                onImport={() => setImportModalOpen(true)}
              />
            ) : (
              <SkillKanban
                onInspect={setInspectedSkill}
                skills={filteredSkills}
                apps={apps}
                appLabels={appLabels}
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

            {statusFilter === 'unmanaged' && !filteredOrphans.length && <section className="empty-state"><h2>No unmanaged skills match</h2><p>Choose another app or clear your filters.</p><button className="secondary-button mt-4" onClick={clearFilters}>Clear filters</button></section>}
            <div ref={orphanSectionRef}>
              <OrphanSection
                orphans={filteredOrphans}
                appLabels={appLabels}
                onImport={handleImportOrphan}
                forceExpanded={statusFilter === 'unmanaged' || Boolean(filterApp) || Boolean(searchQuery.trim())}
                onRevealPath={handleRevealPath}
              />
            </div>
          </div>
        </fieldset>
      </Layout>

      <SkillDetailsModal skill={skills.find((skill) => skill.name === inspectedSkill)} appLabels={appLabels} busy={mutating} onClose={() => setInspectedSkill(null)} onReveal={handleRevealPath} onLink={(skill) => { setInspectedSkill(null); setLinkModal({ open: true, skill }) }} onUnlink={handleUnlink} />
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImport}
        onBrowsePath={handleBrowseSkillPath}
      />

      <LinkModal
        open={linkModal.open}
        skill={linkModal.skill}
        apps={apps.filter((app) => !skills.find((skill) => skill.name === linkModal.skill)?.links[app])}
        appLabels={appLabels}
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
