import { AlertTriangle, FolderPlus, Import, X } from 'lucide-react'
import type { HubSetupStatus } from '../lib/types'

interface HubSetupModalProps {
  open: boolean
  status: HubSetupStatus
  busy: boolean
  onClose: () => void
  onDismiss: () => Promise<void>
  onCreate: () => Promise<void>
  onCreateAndMigrate: () => Promise<void>
}

export function HubSetupModal({
  open,
  status,
  busy,
  onClose,
  onDismiss,
  onCreate,
  onCreateAndMigrate
}: HubSetupModalProps) {
  if (!open) return null

  const title = status.canMigrateLegacy
    ? 'Set up your shared skill hub'
    : status.canCreate
      ? 'Create your shared skill hub'
      : 'Shared hub status'

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--modal-overlay)] px-4 backdrop-blur-md"
      onClick={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <div className="w-full max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--modal-surface)] p-5 shadow-[0_24px_80px_rgba(15,23,42,0.18)]">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
              Hub setup
            </p>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
              {title}
            </h2>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              AllSkills stores shared skills in a central hub before linking them into each app.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-[var(--border)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--secondary)]/35 p-4">
            <div className="flex items-start gap-3">
              <FolderPlus className="mt-0.5 text-[var(--primary)]" size={18} />
              <div>
                <h3 className="text-base font-semibold text-[var(--foreground)]">
                  Shared hub location
                </h3>
                <p className="mt-1 break-all text-sm text-[var(--muted-foreground)]">
                  {status.hubPath}
                </p>
              </div>
            </div>
          </div>

          {status.canMigrateLegacy ? (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 text-amber-400" size={18} />
                <div>
                  <h3 className="text-base font-semibold text-[var(--foreground)]">
                    Legacy skills found
                  </h3>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    A legacy skills directory was found at `~/.agents/skills`. You can migrate it into AllSkills now or create a fresh hub and handle migration later.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {!status.canMigrateLegacy && !status.canCreate ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)]/60 p-4">
              <p className="text-sm text-[var(--muted-foreground)]">
                {status.hubHasSkills
                  ? `This hub is already initialized with ${status.skillCount} managed skill${status.skillCount === 1 ? '' : 's'}.`
                  : 'This hub already exists. You can keep using it as-is or choose a different location from Settings.'}
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-4 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] disabled:opacity-50"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={onCreate}
            disabled={busy || !status.canCreate}
            className="rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)] disabled:opacity-50"
          >
            {busy ? 'Working…' : status.hubExists ? 'Initialize current hub' : 'Create empty hub'}
          </button>
          {status.canMigrateLegacy ? (
            <button
              type="button"
              onClick={onCreateAndMigrate}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
            >
              <Import size={16} />
              {busy ? 'Migrating…' : 'Create and migrate'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
