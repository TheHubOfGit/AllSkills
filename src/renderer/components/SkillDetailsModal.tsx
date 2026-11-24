import { Copy, FolderOpen, Link2, X } from 'lucide-react'
import { toast } from 'sonner'
import type { SkillInfo } from '../lib/types'
import { AppIcon } from './AppIcon'
import { Modal } from './Modal'

export function SkillDetailsModal({ skill, appLabels, busy, onClose, onReveal, onLink, onUnlink }: {
  skill?: SkillInfo; appLabels: Record<string, string>; busy: boolean; onClose: () => void
  onReveal: (path: string) => void; onLink: (name: string) => void; onUnlink: (name: string, app: string) => void
}) {
  if (!skill) return null
  const connections = [...new Set([...Object.keys(skill.links), ...skill.inactive])]
  const source = skill.hubPath || skill.path

  return (
    <Modal open title={`${skill.name} details`} busy={busy} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="min-w-0">
            <p className="mb-1.5 text-xs font-medium text-[var(--muted-foreground)]">
              {skill.type === 'file' ? 'File skill' : 'Directory skill'}
            </p>
            <h2 className="modal-title break-words">{skill.name}</h2>
          </div>
          <button
            type="button"
            className="icon-button text-[var(--muted-foreground)]"
            aria-label="Close skill details"
            onClick={onClose}
            disabled={busy}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {skill.sourceMissing && (
          <p className="form-error mb-4" role="status">
            The source is missing. Restore it at the path below, then refresh. Its links and settings have been retained.
          </p>
        )}
        <p className="mb-6 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--muted-foreground)]">
          {skill.description || 'No description found in this skill.'}
        </p>

        <h3 className="mb-2 text-sm font-semibold">Source location</h3>
        <div className="mb-6 flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--modal-panel)] p-3">
          <code className="min-w-0 flex-1 basis-48 break-all font-mono text-xs leading-5 text-[var(--muted-foreground)]">
            {source}
          </code>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className="icon-button"
              aria-label="Copy source path"
              title="Copy source path"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(source)
                  toast.success('Source path copied')
                } catch {
                  toast.error('Unable to copy the source path')
                }
              }}
            >
              <Copy size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Reveal source location"
              title="Reveal source location"
              onClick={() => onReveal(source)}
            >
              <FolderOpen size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">App connections</h3>
          <button
            type="button"
            className="secondary-button"
            disabled={busy || skill.sourceMissing}
            onClick={() => onLink(skill.name)}
          >
            <Link2 size={16} aria-hidden="true" />
            Link to app
          </button>
        </div>
        {connections.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {connections.map((app) => {
              const label = appLabels[app] || app
              const link = skill.links[app]
              const paused = skill.inactive.includes(app)
              const status = paused ? 'Paused' : link?.healthy ? 'Healthy' : 'Broken link'
              const statusClass = paused ? 'status-warning' : link?.healthy ? 'status-success' : 'status-danger'

              return (
                <li key={app} className="flex flex-wrap items-start gap-3 py-4">
                  <AppIcon appId={app} label={label} size={18} className="mt-1" />
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-medium">{label}</p>
                      <span className={`status-text ${statusClass}`}>{status}</span>
                    </div>
                    {link?.path && (
                      <p className="mt-1.5 break-all font-mono text-xs leading-5 text-[var(--muted-foreground)]">
                        {link.path}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="secondary-button shrink-0"
                    disabled={busy}
                    onClick={() => onUnlink(skill.name, app)}
                  >
                    Disconnect
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="py-4 text-sm leading-6 text-[var(--muted-foreground)]">No app connections yet.</p>
        )}
      </div>
    </Modal>
  )
}
