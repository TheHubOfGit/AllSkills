import { Modal } from './Modal'
import { useEffect, useMemo, useState } from 'react'
import {
  AppWindow,
  ArrowRightLeft,
  Columns3,
  FolderOpen,
  List,
  Moon,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Trash2,
  PanelTop,
  Power,
  X
} from 'lucide-react'
import type { AppSettings, CustomAppDefinition, HubSetupStatus } from '../lib/types'
import { cn } from '../lib/utils'
import { AppIcon } from './AppIcon'
import allSkillsLogo from '../assets/allskills-logo.png'
import allSkillsLogoLight from '../assets/allskills-logo-light.png'

type SettingsSection = 'general' | 'apps' | 'appearance' | 'behavior'

interface SettingsModalProps {
  open: boolean
  settings: AppSettings
  hubSetupStatus: HubSetupStatus
  onClose: () => void
  onSave: (nextSettings: AppSettings) => Promise<void>
  onBrowseDirectory: () => Promise<string | null>
  onOpenHubSetup: () => void
}

function nextCustomId(apps: CustomAppDefinition[]): string {
  const used = new Set(apps.map((app) => app.id))
  let suffix = 1
  while (used.has(suffix === 1 ? 'custom-app' : `custom-app-${suffix}`)) suffix += 1
  return suffix === 1 ? 'custom-app' : `custom-app-${suffix}`
}

export function SettingsModal({
  open,
  settings,
  hubSetupStatus,
  onClose,
  onSave,
  onBrowseDirectory,
  onOpenHubSetup
}: SettingsModalProps) {
  const onMac = document.documentElement.dataset.platform === 'darwin'
  const [draft, setDraft] = useState(settings)
  const [section, setSection] = useState<SettingsSection>('apps')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setError(null)
      setDraft(settings)
      setSection('apps')
    }
  }, [open, settings])

  const builtInApps = useMemo(
    () => settings.appCatalog.filter((app) => app.source === 'built-in'),
    [settings.appCatalog]
  )

  if (!open) return null

  const hubLocked = settings.hubPathSource === 'env'
  const hiddenIds = new Set(draft.hiddenAppIds)

  function setAppVisible(id: string, visible: boolean) {
    setDraft((current) => ({
      ...current,
      hiddenAppIds: visible
        ? current.hiddenAppIds.filter((appId) => appId !== id)
        : Array.from(new Set([...current.hiddenAppIds, id]))
    }))
  }

  function updateCustomApp(id: string, patch: Partial<CustomAppDefinition>) {
    setDraft((current) => ({
      ...current,
      customApps: current.customApps.map((app) =>
        app.id === id ? { ...app, ...patch, id: app.id } : app
      )
    }))
  }

  function removeCustomApp(id: string) {
    setDraft((current) => ({
      ...current,
      customApps: current.customApps.filter((app) => app.id !== id),
      hiddenAppIds: current.hiddenAppIds.filter((appId) => appId !== id)
    }))
  }

  function addCustomApp() {
    setDraft((current) => {
      const id = nextCustomId(current.customApps)
      return {
        ...current,
        customApps: [...current.customApps, { id, label: '', path: '' }]
      }
    })
  }

  async function handleBrowse() {
    try {
      const selectedPath = await onBrowseDirectory()
      if (selectedPath) setDraft((current) => ({ ...current, hubPath: selectedPath }))
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to choose a directory.') }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    setError(null)
    setSaving(true)
    try {
      await onSave(draft)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save settings.')
    } finally {
      setSaving(false)
    }
  }

  const navItems = [
    { id: 'general' as const, label: 'General', icon: Settings2 },
    { id: 'apps' as const, label: 'Apps', icon: AppWindow },
    { id: 'appearance' as const, label: 'Appearance', icon: SlidersHorizontal },
    { id: 'behavior' as const, label: 'Behavior', icon: ShieldAlert }
  ]
  const activeSection = navItems.find((item) => item.id === section) ?? navItems[0]
  const sectionDescription = {
    general: 'Manage your shared skill hub and where skills live on this device.',
    apps: 'Choose the apps shown in your workspace. Hidden apps keep their links and remain available for background sync and imports.',
    appearance: 'Choose your theme, app icon, and default workspace layout.',
    behavior: 'Control automatic refresh and confirmations for destructive actions.'
  }[section]

  return (
    <Modal open={open} title="Settings" busy={saving} onClose={onClose} wide>
      <form onSubmit={handleSubmit} aria-busy={saving} className="settings-shell">
        <aside className="settings-sidebar">
          <h2 className="settings-sidebar-heading">Settings</h2>
          <nav aria-label="Settings sections" className="settings-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={saving}
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
                className="settings-nav-item"
              >
                <item.icon size={17} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div className="settings-main">
          <header className="settings-header">
            <div className="settings-header-copy">
              <h2
                tabIndex={-1}
                data-modal-autofocus="true"
                className="settings-section-title outline-none"
              >
                {activeSection.label}
              </h2>
              <p className="settings-section-description">{sectionDescription}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="settings-close"
              aria-label="Close settings"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <nav aria-label="Settings sections" className="settings-mobile-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={saving}
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
                className="settings-nav-item"
              >
                <item.icon size={16} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <fieldset disabled={saving} aria-label={`${activeSection.label} settings`} className="settings-content">
            {section === 'apps' ? (
              <div className="space-y-6">
                <section>
                  <h3 className="settings-subhead">Built-in apps</h3>
                  <ul className="settings-list">
                    {builtInApps.map((app) => {
                      const visible = !hiddenIds.has(app.id)
                      const extraSources = app.paths.length > 1 || Boolean(app.discoveryRoots?.length)
                      return (
                        <li key={app.id} className="settings-app-row">
                          <AppIcon appId={app.id} label={app.label} size={16} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-medium text-[var(--foreground)]">{app.label}</p>
                              <span className="status-text status-muted">Built-in</span>
                            </div>
                            <p className="mt-1 truncate font-mono text-xs text-[var(--muted-foreground)]" title={app.primary}>
                              {app.primary}
                            </p>
                            {extraSources ? (
                              <details className="mt-2">
                                <summary className="cursor-pointer text-xs font-medium text-[var(--primary)]">
                                  All skill sources ({app.paths.length + (app.discoveryRoots?.length || 0)})
                                </summary>
                                <ul className="mt-2 space-y-2">
                                  {app.paths.map((directory) => (
                                    <li key={directory} className="break-all font-mono text-xs text-[var(--muted-foreground)]">
                                      {directory}
                                    </li>
                                  ))}
                                  {app.discoveryRoots?.map((root) => (
                                    <li key={root.path} className="text-xs text-[var(--muted-foreground)]">
                                      <span className="block break-all font-mono">{root.path}</span>
                                      <span>
                                        {root.source === 'plugin' ? 'Plugins' : root.source === 'cli' ? 'CLI' : 'Built-in'} · Read only
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            ) : null}
                          </div>
                          <VisibilitySwitch visible={visible} label={app.label} onChange={(next) => setAppVisible(app.id, next)} />
                        </li>
                      )
                    })}
                  </ul>
                </section>

                <section>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="settings-subhead mb-0">Custom apps</h3>
                    <button type="button" onClick={addCustomApp} className="secondary-button">
                      <Plus size={14} aria-hidden="true" />
                      Add custom app
                    </button>
                  </div>
                  <ul className="settings-list">
                    {draft.customApps.map((app) => {
                      const visible = !hiddenIds.has(app.id)
                      return (
                        <li key={app.id} className="settings-app-row settings-app-row-custom">
                          <AppIcon appId={app.id} label={app.label || 'Custom app'} size={16} />
                          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label htmlFor={`custom-name-${app.id}`} className="form-label">App name</label>
                              <input
                                id={`custom-name-${app.id}`}
                                required
                                value={app.label}
                                onChange={(event) => updateCustomApp(app.id, { label: event.target.value })}
                                placeholder="App name"
                                className="form-control w-full"
                              />
                              <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">ID: {app.id}</span>
                            </div>
                            <div>
                              <label htmlFor={`custom-path-${app.id}`} className="form-label">Skill directory</label>
                              <input
                                id={`custom-path-${app.id}`}
                                required
                                value={app.path}
                                onChange={(event) => updateCustomApp(app.id, { path: event.target.value })}
                                placeholder="~/.example/skills"
                                className="form-control w-full font-mono"
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <VisibilitySwitch visible={visible} label={app.label || app.id} onChange={(next) => setAppVisible(app.id, next)} />
                            <button
                              type="button"
                              onClick={() => removeCustomApp(app.id)}
                              className="icon-button text-[var(--muted-foreground)] hover:text-[var(--destructive)]"
                              aria-label={`Remove ${app.label || app.id}`}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      )
                    })}
                    {draft.customApps.length === 0 ? (
                      <li className="px-4 py-8 text-center text-xs leading-6 text-[var(--muted-foreground)]">
                        No custom apps. Add any directory-based AI agent.
                      </li>
                    ) : null}
                  </ul>
                  <p className="mt-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
                    App identifiers remain stable after creation. App identifiers must be unique and skill directories expand <code>~</code> to your home directory. Changing a path safely recreates managed links; unrelated files are never moved.
                  </p>
                </section>
              </div>
            ) : null}

            {section === 'general' ? (
              <section className="settings-panel space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">Skill Hub</h3>
                  <p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
                    Move the managed skill repository. Active symlinks are recreated against the new hub.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    aria-label="Hub directory"
                    required
                    value={draft.hubPath}
                    disabled={hubLocked || saving}
                    onChange={(event) => setDraft((current) => ({ ...current, hubPath: event.target.value }))}
                    className="form-control min-w-0 flex-1 font-mono"
                  />
                  <button type="button" disabled={hubLocked || saving} onClick={handleBrowse} className="secondary-button shrink-0">
                    <FolderOpen size={14} aria-hidden="true" />
                    Browse
                  </button>
                </div>
                <div className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--modal-panel)] p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--foreground)]">Hub setup and migration</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
                      {hubSetupStatus.hubHasSkills
                        ? `${hubSetupStatus.skillCount} managed skills in the current hub.`
                        : 'The current hub is ready to initialize.'}
                    </p>
                  </div>
                  <button type="button" onClick={onOpenHubSetup} disabled={hubLocked || saving} className="secondary-button shrink-0">
                    <ArrowRightLeft size={14} aria-hidden="true" />
                    Review setup
                  </button>
                </div>
              </section>
            ) : null}

            {section === 'appearance' ? (
              <section className="grid gap-4 md:grid-cols-2">
                <ChoiceGroup
                  title="Theme"
                  options={[{ value: 'dark', label: 'Dark', icon: Moon }, { value: 'light', label: 'Light', icon: Sun }]}
                  value={draft.theme}
                  onChange={(theme) => setDraft((current) => ({ ...current, theme: theme as AppSettings['theme'] }))}
                />
                <ChoiceGroup
                  title="Default view"
                  options={[{ value: 'grid', label: 'List', icon: List }, { value: 'kanban', label: 'Board', icon: Columns3 }]}
                  value={draft.defaultViewMode}
                  onChange={(defaultViewMode) => setDraft((current) => ({ ...current, defaultViewMode: defaultViewMode as AppSettings['defaultViewMode'] }))}
                />
                <AppIconChoice
                  value={draft.appIconTheme}
                  onChange={(appIconTheme) => setDraft((current) => ({ ...current, appIconTheme }))}
                />
              </section>
            ) : null}

            {section === 'behavior' ? (
              <section className="space-y-3">
                <BehaviorToggle
                  icon={RefreshCw}
                  title="Auto-refresh every 30 seconds"
                  description="Keep the workspace current without waiting for a manual sync."
                  enabled={draft.autoRefresh}
                  onChange={(autoRefresh) => setDraft((current) => ({ ...current, autoRefresh }))}
                />
                <BehaviorToggle
                  icon={PanelTop}
                  title={onMac ? 'Show in the menu bar' : 'Show in the system tray'}
                  description={onMac
                    ? 'Closing the window keeps AllSkills here and out of the Dock. Switch profiles and pause skills without opening it.'
                    : 'Switch profiles and pause skills from its menu while AllSkills is running.'}
                  enabled={draft.showMenuBar}
                  onChange={(showMenuBar) => setDraft((current) => ({ ...current, showMenuBar }))}
                />
                <BehaviorToggle
                  icon={Power}
                  title="Open at login"
                  description="Start AllSkills when you sign in. Works in the installed app."
                  enabled={draft.launchAtLogin}
                  onChange={(launchAtLogin) => setDraft((current) => ({ ...current, launchAtLogin }))}
                />
                <BehaviorToggle
                  icon={ShieldAlert}
                  title="Confirm destructive actions"
                  description="Ask before bulk imports, link repairs, and skill removal."
                  enabled={draft.confirmDestructiveActions}
                  onChange={(confirmDestructiveActions) => setDraft((current) => ({ ...current, confirmDestructiveActions }))}
                />
                <label className="settings-panel flex items-center justify-between gap-4">
                  <span>
                    <span className="block text-sm font-medium">Empty old trash</span>
                    <span className="mt-1 block text-xs leading-5 text-[var(--muted-foreground)]">Removed skills and earlier versions older than this are deleted for good.</span>
                  </span>
                  <select className="form-control shrink-0" value={draft.trashRetentionDays}
                    onChange={(event) => setDraft((current) => ({ ...current, trashRetentionDays: Number(event.target.value) }))}>
                    <option value={0}>Never</option>
                    <option value={30}>After 30 days</option>
                    <option value={90}>After 90 days</option>
                  </select>
                </label>
              </section>
            ) : null}
          </fieldset>

          {error && <p role="alert" className="form-error">{error}</p>}
          <footer className="flex justify-end">
            <button type="button" onClick={onClose} disabled={saving} className="secondary-button">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="primary-button">
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </footer>
        </div>
      </form>
    </Modal>
  )
}

function VisibilitySwitch({ visible, label, onChange }: { visible: boolean; label: string; onChange: (visible: boolean) => void }) {
  return (
    <label className="settings-switch">
      <input
        type="checkbox"
        role="switch"
        checked={visible}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
        aria-label={`${label} visibility`}
      />
      <span className="settings-switch-track" data-on={visible ? 'true' : 'false'} />
      <span className={visible ? 'text-[var(--success)]' : 'text-[var(--muted-foreground)]'}>
        {visible ? 'Visible' : 'Hidden'}
      </span>
    </label>
  )
}

function ChoiceGroup({ title, options, value, onChange }: { title: string; options: Array<{ value: string; label: string; icon: typeof Moon }>; value: string; onChange: (value: string) => void }) {
  return (
    <div className="settings-panel">
      <h3 className="mb-3 text-sm font-semibold text-[var(--foreground)]">{title}</h3>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border text-xs font-medium transition-colors motion-reduce:transition-none',
              value === option.value
                ? 'border-[var(--selected-border)] bg-[var(--selected)] text-[var(--primary)]'
                : 'border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--accent)]'
            )}
          >
            <option.icon size={15} aria-hidden="true" />
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function AppIconChoice({ value, onChange }: { value: AppSettings['appIconTheme']; onChange: (value: AppSettings['appIconTheme']) => void }) {
  const options = [
    { value: 'dark' as const, label: 'Dark icon', image: allSkillsLogo },
    { value: 'light' as const, label: 'Light icon', image: allSkillsLogoLight }
  ]

  return (
    <div className="settings-panel md:col-span-2">
      <h3 className="text-sm font-semibold text-[var(--foreground)]">App icon</h3>
      <p className="mb-3 mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
        Choose the icon shown in AllSkills and the running desktop app.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            className={cn(
              'flex h-16 items-center gap-3 rounded-[var(--radius-control)] border px-3 text-left text-xs font-medium transition-colors motion-reduce:transition-none',
              value === option.value
                ? 'border-[var(--selected-border)] bg-[var(--selected)] text-[var(--primary)]'
                : 'border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--accent)]'
            )}
          >
            <img src={option.image} alt="" className="h-10 w-10 rounded-[10px] object-cover" />
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function BehaviorToggle({ icon: Icon, title, description, enabled, onChange }: { icon: typeof RefreshCw; title: string; description: string; enabled: boolean; onChange: (enabled: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className={cn(
        'flex w-full items-center justify-between border text-left transition-colors motion-reduce:transition-none',
        enabled ? 'border-[var(--selected-border)] bg-[var(--selected)]' : 'border-[var(--border)] hover:bg-[var(--accent)]'
      )}
    >
      <span className="flex items-start gap-3">
        <Icon size={16} className="mt-0.5 text-[var(--primary)]" aria-hidden="true" />
        <span>
          <span className="block text-sm font-medium text-[var(--foreground)]">{title}</span>
          <span className="mt-1 block text-xs leading-5 text-[var(--muted-foreground)]">{description}</span>
        </span>
      </span>
      <span>{enabled ? 'On' : 'Off'}</span>
    </button>
  )
}
