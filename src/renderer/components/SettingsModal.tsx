import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  Columns3,
  FolderOpen,
  LayoutGrid,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  X
} from 'lucide-react'
import type { AppSettings, HubSetupStatus } from '../lib/types'
import { cn } from '../lib/utils'

interface SettingsModalProps {
  open: boolean
  settings: AppSettings
  hubSetupStatus: HubSetupStatus
  onClose: () => void
  onSave: (nextSettings: AppSettings) => Promise<void>
  onBrowseDirectory: () => Promise<string | null>
  onOpenHubSetup: () => void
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
  const [draft, setDraft] = useState(settings)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setDraft(settings)
    }
  }, [open, settings])

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }

    if (open) {
      window.addEventListener('keydown', handleKey)
    }

    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose, open, saving])

  if (!open) return null

  const hubLocked = settings.hubPathSource === 'env'

  async function handleBrowse() {
    const selectedPath = await onBrowseDirectory()
    if (selectedPath) {
      setDraft((current) => ({ ...current, hubPath: selectedPath }))
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      await onSave(draft)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--modal-overlay)] px-4 backdrop-blur-md"
      onClick={(event) => event.target === event.currentTarget && !saving && onClose()}
    >
      <div className="flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--modal-surface)] p-5 shadow-[0_24px_80px_rgba(15,23,42,0.18)]">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
              Preferences
            </p>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
              Settings
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">
              Configure the hub location, appearance, and the default behaviors the app should follow.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-[var(--border)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto pr-1">
          <section className="rounded-lg border border-[var(--border)] bg-[var(--modal-section)] p-4">
            <div className="mb-4">
              <h3 className="text-base font-semibold text-[var(--foreground)]">Skill Hub</h3>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Move the managed skill repository to a different directory. Active symlinks will be recreated against the new hub.
              </p>
            </div>

            <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
              Hub directory
            </label>
            <div className="flex flex-col gap-3 md:flex-row">
              <input
                type="text"
                value={draft.hubPath}
                disabled={hubLocked || saving}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, hubPath: event.target.value }))
                }
                className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--input)] px-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/25 disabled:opacity-60"
              />
              <button
                type="button"
                disabled={hubLocked || saving}
                onClick={handleBrowse}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)] disabled:opacity-60"
              >
                <FolderOpen size={16} />
                Browse
              </button>
            </div>

            <div className="mt-3 rounded-lg border border-[var(--border)]/80 bg-[var(--modal-panel)] px-3 py-2.5 text-sm text-[var(--muted-foreground)]">
              {hubLocked
                ? 'The SKM_HUB environment variable is controlling the hub path, so the app cannot change it here.'
                : 'If the destination already contains skills, the app will merge both hubs and place path conflicts into a backup folder inside the target directory.'}
            </div>

            <div className="mt-3 rounded-lg border border-[var(--border)]/80 bg-[var(--modal-panel)] px-3 py-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="text-sm font-medium text-[var(--foreground)]">
                    Hub setup and migration
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    {hubSetupStatus.canMigrateLegacy
                      ? 'A legacy ~/.agents/skills directory is available for migration.'
                      : hubSetupStatus.hubHasSkills
                        ? `The current hub is initialized with ${hubSetupStatus.skillCount} managed skill${hubSetupStatus.skillCount === 1 ? '' : 's'}.`
                        : hubSetupStatus.hubExists
                          ? 'The current hub exists but does not contain managed skills yet.'
                        : 'The current hub has not been initialized yet.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={hubLocked || saving}
                  onClick={onOpenHubSetup}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)] disabled:opacity-60"
                >
                  <ArrowRightLeft size={16} />
                  {hubSetupStatus.canMigrateLegacy
                    ? 'Create or migrate now'
                    : hubSetupStatus.canCreate
                      ? 'Initialize hub'
                      : 'Review hub setup'}
                </button>
              </div>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--modal-section)] p-4">
              <h3 className="text-base font-semibold text-[var(--foreground)]">Appearance</h3>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Control the color palette and the default way skills are laid out.
              </p>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
                    Theme
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'dark', label: 'Dark', icon: Moon },
                      { value: 'light', label: 'Light', icon: Sun }
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            theme: option.value as AppSettings['theme']
                          }))
                        }
                        className={cn(
                          'flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-all',
                          draft.theme === option.value
                            ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                            : 'border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--accent)]'
                        )}
                      >
                        <option.icon size={16} />
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
                    Default view
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'grid', label: 'Grid', icon: LayoutGrid },
                      { value: 'kanban', label: 'Kanban', icon: Columns3 }
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            defaultViewMode: option.value as AppSettings['defaultViewMode']
                          }))
                        }
                        className={cn(
                          'flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-all',
                          draft.defaultViewMode === option.value
                            ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                            : 'border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--accent)]'
                        )}
                      >
                        <option.icon size={16} />
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--modal-section)] p-4">
              <h3 className="text-base font-semibold text-[var(--foreground)]">Behavior</h3>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Control how automatically the app refreshes and how cautious it should be.
              </p>

              <div className="mt-4 space-y-3">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      autoRefresh: !current.autoRefresh
                    }))
                  }
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg border px-3 py-3 text-left transition-all',
                    draft.autoRefresh
                      ? 'border-emerald-500/30 bg-emerald-500/10'
                      : 'border-[var(--border)] hover:bg-[var(--accent)]'
                  )}
                >
                  <span>
                    <span className="flex items-center gap-2 text-sm font-medium text-[var(--foreground)]">
                      <RefreshCw size={16} />
                      Auto-refresh every 30 seconds
                    </span>
                    <span className="mt-1 block text-xs text-[var(--muted-foreground)]">
                      Keeps the workspace current without waiting for a manual sync.
                    </span>
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                    {draft.autoRefresh ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      confirmDestructiveActions: !current.confirmDestructiveActions
                    }))
                  }
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg border px-3 py-3 text-left transition-all',
                    draft.confirmDestructiveActions
                      ? 'border-amber-500/30 bg-amber-500/10'
                      : 'border-[var(--border)] hover:bg-[var(--accent)]'
                  )}
                >
                  <span>
                    <span className="flex items-center gap-2 text-sm font-medium text-[var(--foreground)]">
                      <ShieldAlert size={16} />
                      Confirm destructive actions
                    </span>
                    <span className="mt-1 block text-xs text-[var(--muted-foreground)]">
                      Ask before bulk imports, link repairs, and skill removal.
                    </span>
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                    {draft.confirmDestructiveActions ? 'On' : 'Off'}
                  </span>
                </button>
              </div>
            </div>
          </section>

          </div>

          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
