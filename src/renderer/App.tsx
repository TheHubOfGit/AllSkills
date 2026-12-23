import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { Toaster, toast } from 'sonner'
import { AlertTriangle, CirclePause, CopyCheck, Gauge, Play, RotateCw, Wrench, Download } from 'lucide-react'
import { useSkills, isDesktop } from './hooks/useSkills'
import { useSettings } from './hooks/useSettings'
import { Layout } from './components/Layout'
import { StatsBar } from './components/StatsBar'
import { SearchFilter } from './components/SearchFilter'
import { AppNavigation } from './components/AppNavigation'
import { SkillGrid } from './components/SkillGrid'
import { SkillKanban } from './components/SkillKanban'
import { OrphanSection } from './components/OrphanSection'
import { ImportModal } from './components/ImportModal'
import { LinkModal } from './components/LinkModal'
import { RenameModal } from './components/RenameModal'
import { HubSetupModal } from './components/HubSetupModal'
import { SettingsModal } from './components/SettingsModal'
import { SkillDetailsModal } from './components/SkillDetailsModal'
import { TrashModal, reportRestore } from './components/TrashModal'
import { DuplicatesModal } from './components/DuplicatesModal'
import { ProfileEditModal, ProfileSwitchModal, reportPlan } from './components/ProfileModals'
import { TagModal } from './components/TagModal'
import { CostModal } from './components/CostModal'
import { InstallModal, UpdatesModal } from './components/GitHubModal'
import { tagLabel } from './components/TagEditor'
import { confirm } from './lib/confirm'
import { appCosts, FAVORITE, formatTokens, message } from './lib/library'
import { filterLibrary, type SortOrder, type StatusFilter } from './lib/skill-filters'
import type { BatchResult, SkillInfo } from './lib/types'
import type { AppSettings, AppSettingsPatch } from './lib/types'

export type ViewMode = 'grid' | 'kanban'
export type { StatusFilter } from './lib/skill-filters'
type Tool = { type: 'trash' | 'duplicates' | 'install' | 'updates' | 'cost' } | { type: 'profile' | 'switch'; id: string | null } | { type: 'tag'; tag?: string }
const EMPTY_SKILLS: SkillInfo[] = []

function reportBatch(result: BatchResult, verb: string) {
  if (result.failures.length) {
    toast.warning(`${verb} ${result.count}. ${result.failures.length} could not be completed.`, { description: result.failures.map((failure) => `${failure.name}: ${failure.error}`).join('\n'), duration: 12000 })
  } else toast.success(`${verb} ${result.count} skill${result.count === 1 ? '' : 's'}`)
}

export default function App() {
  const {
    data,
    library,
    changeLibrary,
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
  const [tool, setTool] = useState<Tool | null>(null)
  const [filterTag, setFilterTag] = useState<string | null>(null)
  const [filterApp, setFilterApp] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [hubSetupOpen, setHubSetupOpen] = useState(false)
  const [hubSetupBusy, setHubSetupBusy] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const results = useRef<HTMLDivElement>(null)
  const [linkModal, setLinkModal] = useState<{ open: boolean; skill: string; app?: string }>({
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
    async (message: string) => !settings.confirmDestructiveActions || confirm(message),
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
  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const skill of skills) for (const tag of skill.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1)
    const rank = (tag: string) => tag === FAVORITE ? 0 : 1
    return [...counts].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
  }, [skills])
  const tagNames = useMemo(() => tags.map(([tag]) => tag), [tags])
  useEffect(() => { if (filterTag && !tagNames.includes(filterTag)) setFilterTag(null) }, [filterTag, tagNames])
  const selectedCost = useMemo(() => filterApp ? appCosts(skills, visibleOrphans, [filterApp])[0]?.total || 0 : 0, [skills, visibleOrphans, filterApp])
  const outside = statusFilter === 'unmanaged'
  const { filteredSkills, filteredOrphans, counts } = useMemo(() => filterLibrary(skills, visibleOrphans, {
    query: searchQuery, tag: filterTag, app: filterApp, status: statusFilter, visibleApps: visibleAppSet, labels: appLabels, sort: sortOrder
  }), [skills, visibleOrphans, searchQuery, filterTag, filterApp, statusFilter, visibleAppSet, appLabels, sortOrder])

  useEffect(() => {
    results.current?.scrollTo(0, 0)
  }, [filterApp, filterTag, searchQuery, statusFilter, sortOrder, viewMode])

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || Boolean(filterApp) || Boolean(filterTag) || statusFilter !== 'all'

  const clearFilters = useCallback(() => {
    setSearchQuery('')
    setFilterApp(null)
    setFilterTag(null)
    setStatusFilter('all')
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
      else if (result.incomplete) toast.info(`All links work. ${result.incomplete} extra ${result.incomplete === 1 ? 'copy is' : 'copies are'} missing; Repair broken links adds ${result.incomplete === 1 ? 'it' : 'them'}.`)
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
      !await confirmAction(
        'Recreate broken links and missing extra copies where the app can determine the correct target?'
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
      !await confirmAction(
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
        !await confirmAction(
          `Remove '${skill}' and its active app links? You can restore it from Trash.`
        )
      ) {
        return
      }

      try {
        const trashId = await removeSkill(skill)
        toast.success(`Removed '${skill}'`, { duration: 10000, action: { label: 'Undo', onClick: () => {
          changeLibrary('restoreTrash', trashId).then((result) => reportRestore(result, appLabels), (error) => toast.error(message(error)))
        } } })
      } catch (e: any) {
        toast.error(e.message || 'Remove failed')
      }
    },
    [confirmAction, removeSkill, changeLibrary, appLabels]
  )

  const handleToggleFavorite = useCallback(async (skill: SkillInfo) => {
    const remove = skill.tags?.includes(FAVORITE)
    try { await changeLibrary('updateTags', [skill.name], remove ? [] : [FAVORITE], remove ? [FAVORITE] : []) }
    catch (error) { toast.error(message(error)) }
  }, [changeLibrary])

  const handleSwitchBack = useCallback(async () => {
    try { reportPlan(await changeLibrary('switchBack'), 'Previous setup') } catch (error) { toast.error(message(error)) }
  }, [changeLibrary])

  const handlePauseAll = useCallback(async () => {
    if (!await confirmAction('Pause every hub skill in every app, including hidden apps? You can switch back afterward.')) return
    try { reportPlan(await changeLibrary('pauseEverything'), 'Everything', () => { void handleSwitchBack() }) } catch (error) { toast.error(message(error)) }
  }, [changeLibrary, confirmAction, handleSwitchBack])

  const handleSaveSettings = useCallback(
    async (nextSettings: AppSettings) => {
      const patch: AppSettingsPatch = {
        theme: nextSettings.theme,
        appIconTheme: nextSettings.appIconTheme,
        defaultViewMode: nextSettings.defaultViewMode,
        autoRefresh: nextSettings.autoRefresh,
        confirmDestructiveActions: nextSettings.confirmDestructiveActions,
        hiddenAppIds: nextSettings.hiddenAppIds,
        customApps: nextSettings.customApps,
        showMenuBar: nextSettings.showMenuBar,
        launchAtLogin: nextSettings.launchAtLogin,
        trashRetentionDays: nextSettings.trashRetentionDays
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
      await refresh(true)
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
        await Promise.all([refresh(true), refreshSettings()])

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
            !await confirmAction(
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
    if (!await confirmAction(`Disconnect '${skill}' from ${appLabels[app] || app}? The hub source will be kept.`)) return
    try { await unlinkSkill(skill, app); toast.success('App disconnected') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to disconnect app') }
  }, [confirmAction, unlinkSkill, appLabels])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open], #sidebar[data-open="true"]')) return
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

  const showManaged = !outside && !(error && !data) && (loading || filteredSkills.length > 0 || !filteredOrphans.length)
  const selectedStatus = filterApp ? appStatus?.[filterApp] : null
  const busy = mutating || Boolean(busyAction)
  const selectScope = useCallback((app: string | null, showOutside = false) => {
    setFilterApp(app)
    setFilterTag(null)
    setStatusFilter(showOutside ? 'unmanaged' : 'all')
    if (showOutside) {
      setSortOrder((current) => current === 'name-desc' ? current : 'name')
    }
  }, [])
  const selectTag = useCallback((tag: string | null) => { setFilterApp(null); setStatusFilter('all'); setFilterTag(tag) }, [])
  const openProfile = useCallback((id: string | null) => setTool({ type: id ? 'switch' : 'profile', id }), [])
  const openTrash = useCallback(() => setTool({ type: 'trash' }), [])
  const newTag = useCallback(() => setTool({ type: 'tag' }), [])
  const closeTool = useCallback(() => setTool(null), [])
  const toolProfile = tool && 'id' in tool ? library.profiles.find((profile) => profile.id === tool.id) : undefined
  const toolProps = { appLabels, busy: mutating, changeLibrary, onClose: closeTool }
  const handleOpenLink = useCallback((skill: string, app?: string) => setLinkModal({ open: true, skill, app }), [])
  const handleOpenRename = useCallback((skill: string) => setRenameModal({ open: true, skill }), [])
  const handleOpenImport = useCallback(() => setImportModalOpen(true), [])
  const handleOpenSettings = useCallback(() => setSettingsOpen(true), [])

  const libraryProps = {
    skills: filteredSkills, apps, appLabels, selectedApp: filterApp, loading: loading && !data,
    onLink: handleOpenLink,
    onRename: handleOpenRename,
    onRemove: handleRemove, onRemoveLink: handlePause, onActivate: handleResume,
    onInspect: setInspectedSkill, onRevealPath: handleRevealPath, onToggleFavorite: handleToggleFavorite
  }

  return (
    <>
      <Layout
        title={outside ? 'Outside hub' : filterTag ? tagLabel(filterTag) : filterApp ? appLabels[filterApp] || filterApp : 'Skill library'}
        navigation={
          <fieldset disabled={busy}>
            <AppNavigation
              apps={visibleAppDefinitions}
              discoveredCounts={discoveredCounts}
              appStatus={appStatus}
              selectedApp={filterApp}
              totalSkills={skills.length}
              outside={outside}
              outsideCount={visibleOrphans.length}
              onSelect={selectScope}
              onOpenSettings={handleOpenSettings}
              library={library} tags={tags} selectedTag={filterTag} onSelectTag={selectTag} onNewTag={newTag} onOpenTrash={openTrash}
              onOpenProfile={openProfile} onPauseAll={handlePauseAll} onSwitchBack={handleSwitchBack}
            />
          </fieldset>
        }
        masterPath={masterPath}
        appIconTheme={settings.appIconTheme}
        onSync={handleSync}
        onFix={handleFix}
        onImportAll={handleImportAll}
        onImport={handleOpenImport}
        onTool={(type) => setTool({ type })}
        onOpenSettings={handleOpenSettings}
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

        <fieldset disabled={busy} className="library-controls">
          {!outside && <StatsBar counts={counts} loading={loading && !data}
            activeFilter={statusFilter} onFilterChange={setStatusFilter} />}
          <SearchFilter
            sortOrder={sortOrder}
            onSortChange={setSortOrder}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            resultCount={filteredSkills.length + filteredOrphans.length}
            outside={outside}
          />
          {filterTag && (
            <div className="context-actions">
              <span>Skills tagged {tagLabel(filterTag)}</span>
              <button type="button" className="quiet-button" onClick={() => setTool({ type: 'tag', tag: filterTag })}>Choose skills</button>
            </div>
          )}
          {filterApp && selectedStatus && (
            <div className="context-actions">
              <span>{selectedStatus.active} active · {selectedStatus.inactive} paused · {discoveredCounts[filterApp] || 0} outside hub</span>
              {selectedCost > 0 && <button type="button" className="quiet-button" onClick={() => setTool({ type: 'cost' })} title="Estimated tokens this app loads up front for its skills">
                <Gauge size={14} /> {formatTokens(selectedCost)} tokens
              </button>}
              {selectedStatus.active > 0 && <button type="button" className="quiet-button" onClick={() => handleToggleApp(filterApp, false)}>
                <CirclePause size={14} /> Pause all
              </button>}
              {selectedStatus.inactive > 0 && <button type="button" className="quiet-button" onClick={() => handleToggleApp(filterApp, true)}>
                <Play size={14} /> Resume all
              </button>}
            </div>
          )}
          {statusFilter === 'broken' && counts.broken > 0 && (
            <div className="context-actions">
              <span>Repair checks every app and leaves existing files in place.</span>
              <button type="button" className="secondary-button" onClick={handleFix}><Wrench size={14} /> Repair all links</button>
            </div>
          )}
          {outside && (
            <div className="context-actions">
              <span>Skills installed directly in apps. Read-only skills stay with their provider.</span>
              <button type="button" className="secondary-button" onClick={() => setTool({ type: 'duplicates' })}><CopyCheck size={14} /> Find duplicates</button>
              <button type="button" className="secondary-button" onClick={handleImportAll}><Download size={14} /> Import from all apps</button>
            </div>
          )}
        </fieldset>

        <div ref={results} id="library-results">
          <fieldset disabled={busy} className="min-w-0">
            {showManaged && (viewMode === 'grid' || (!filteredSkills.length && !loading) ? (
                <SkillGrid {...libraryProps} onSelectApp={selectScope} hasActiveFilters={hasActiveFilters} onClearFilters={clearFilters}
                  onImport={handleOpenImport} />
              ) : <SkillKanban {...libraryProps} />)}
            {outside && !filteredOrphans.length && !loading && !error && (
              <section className="empty-state">
                <h2>{searchQuery ? 'No matching skills outside the hub' : 'No skills outside the hub'}</h2>
                <button className="secondary-button mt-4" onClick={clearFilters}>View all skills</button>
              </section>
            )}
            <OrphanSection
              orphans={filteredOrphans}
              appLabels={appLabels}
              onImport={handleImportOrphan}
              standalone={outside}
              forceExpanded={Boolean(filterApp) || Boolean(searchQuery.trim()) || !filteredSkills.length}
              onRevealPath={handleRevealPath}
            />
          </fieldset>
        </div>
      </Layout>

      <SkillDetailsModal skill={skills.find((skill) => skill.name === inspectedSkill)} appLabels={appLabels} allTags={tagNames} busy={mutating} changeLibrary={changeLibrary} onClose={() => setInspectedSkill(null)} onReveal={handleRevealPath} onLink={(skill) => { setInspectedSkill(null); setLinkModal({ open: true, skill }) }} onUnlink={handleUnlink} />
      {tool?.type === 'trash' && <TrashModal {...toolProps} />}
      {tool?.type === 'duplicates' && <DuplicatesModal {...toolProps} />}
      {tool?.type === 'install' && <InstallModal {...toolProps} apps={apps} />}
      {tool?.type === 'updates' && <UpdatesModal {...toolProps} tracked={skills.filter((skill) => skill.origin).length} />}
      {tool?.type === 'cost' && <CostModal skills={skills} outside={visibleOrphans} apps={apps} appLabels={appLabels} initialApp={filterApp} onClose={closeTool} />}
      {tool?.type === 'tag' && <TagModal {...toolProps} tag={tool.tag} skills={skills} />}
      {tool?.type === 'profile' && <ProfileEditModal key={tool.id} {...toolProps} profile={toolProfile} apps={apps} skills={skills} tags={tagNames} />}
      {tool?.type === 'switch' && toolProfile && <ProfileSwitchModal {...toolProps} profile={toolProfile} active={library.activeProfile === toolProfile.id} modified={library.modified}
        onEdit={() => setTool({ type: 'profile', id: toolProfile.id })} onUndo={handleSwitchBack} />}
      <ImportModal
        onGitHub={() => { setImportModalOpen(false); setTool({ type: 'install' }) }}
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImport}
        onBrowsePath={handleBrowseSkillPath}
      />

      <LinkModal
        open={linkModal.open}
        skill={linkModal.skill}
        preferredApp={linkModal.app}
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
            background: 'var(--popover)',
            border: '1px solid var(--border)',
            color: 'var(--foreground)'
          }
        }}
      />
    </>
  )
}
