import { Modal } from './Modal'
import { AlertTriangle, FolderPlus, Import, X } from 'lucide-react'
import type { HubSetupStatus } from '../lib/types'
import { SkillConnectionArtwork } from './AppIcon'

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
  const showArtwork = status.canCreate && !status.hubHasSkills

  return (
    <Modal open={open} title={title} busy={busy} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="min-w-0">
            <span className="status-text status-muted mb-3">
              {status.hubExists ? 'Existing folder' : 'New location'}
            </span>
            <h2
              tabIndex={-1}
              data-modal-autofocus="true"
              className="modal-title outline-none"
            >
              {title}
            </h2>
            <p className="modal-description">
              AllSkills keeps shared skills in one place and links them to your apps.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close hub setup"
            onClick={onClose}
            disabled={busy}
            className="icon-button text-[var(--muted-foreground)]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {showArtwork ? (
          <div className="mb-6 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--modal-section)] px-4 py-5">
            <SkillConnectionArtwork />
          </div>
        ) : null}

        <div className="space-y-4">
          <section className="settings-panel">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-[var(--selected)] text-[var(--primary)]">
                <FolderPlus size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  Shared hub location
                </h3>
                <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
                  One folder for the skills you share across apps.
                </p>
              </div>
            </div>
            <code className="mt-4 block select-text break-all rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--modal-panel)] px-3 py-2.5 font-mono text-xs leading-6 text-[var(--foreground)]">
              {status.hubPath}
            </code>
          </section>

          {status.canMigrateLegacy ? (
            <section className="settings-panel settings-panel-warning">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-[var(--warning)]" size={18} aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">
                    Bring your existing skills along
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                    A legacy skill folder was found at <code className="break-all font-mono text-xs text-[var(--foreground)]">~/.agents/skills</code>. Migrate it into your hub now, or create an empty hub and migrate later.
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          {!status.canMigrateLegacy && !status.canCreate ? (
            <div className="settings-panel">
              <p className="text-sm leading-6 text-[var(--muted-foreground)]">
                {status.hubHasSkills
                  ? `This hub is already initialized with ${status.skillCount} managed skill${status.skillCount === 1 ? '' : 's'}.`
                  : 'This hub already exists. You can keep using it as-is or choose a different location from Settings.'}
              </p>
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <p role="status" className="mr-auto min-w-0 text-xs leading-5 text-[var(--muted-foreground)]">
            {busy ? 'Working on your hub…' : 'You can change the hub location in Settings.'}
          </p>
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="quiet-button"
          >
            {status.canCreate || status.canMigrateLegacy ? 'Not now' : 'Done'}
          </button>
          {status.canCreate ? (
            <button
              type="button"
              onClick={onCreate}
              disabled={busy}
              className={status.canMigrateLegacy ? 'secondary-button' : 'primary-button'}
            >
              {busy ? 'Working…' : status.hubExists ? 'Initialize current hub' : 'Create empty hub'}
            </button>
          ) : null}
          {status.canMigrateLegacy ? (
            <button
              type="button"
              onClick={onCreateAndMigrate}
              disabled={busy}
              className="primary-button"
            >
              {busy ? (
                <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
              ) : (
                <Import size={16} aria-hidden="true" />
              )}
              {busy ? 'Working…' : 'Create and migrate'}
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}
