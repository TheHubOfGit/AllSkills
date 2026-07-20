import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

interface LinkModalProps {
  open: boolean
  skill: string
  apps: string[]
  onClose: () => void
  onLink: (skill: string, app: string, alias?: string) => void
}

export function LinkModal({ open, skill, apps, onClose, onLink }: LinkModalProps) {
  const [selectedApp, setSelectedApp] = useState(apps[0] || '')
  const [alias, setAlias] = useState('')

  useEffect(() => {
    if (open) {
      setSelectedApp(apps[0] || '')
      setAlias('')
    }
  }, [open, apps])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    if (open) window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const noAppsAvailable = apps.length === 0

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (noAppsAvailable || !selectedApp) return
    onLink(skill, selectedApp, alias.trim() || undefined)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--modal-overlay)] px-4 backdrop-blur-md"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--modal-surface)] p-5 shadow-[0_24px_80px_rgba(15,23,42,0.18)]">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
              Connect Skill
            </p>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
              Link Skill
            </h2>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Choose a target app and optional alias for this link.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[var(--border)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
            Skill
          </label>
          <input
            type="text"
            value={skill}
            readOnly
            className="mb-4 h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--modal-panel)] px-3 text-sm text-[var(--muted-foreground)]"
          />

          <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
            Target App
          </label>
          {noAppsAvailable ? (
            <div className="mb-4 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-sm text-amber-200">
              No apps detected. Install a supported assistant or check your{' '}
              <code className="font-mono text-xs">APP_REGISTRY</code> paths.
            </div>
          ) : (
            <select
              value={selectedApp}
              onChange={(e) => setSelectedApp(e.target.value)}
              className="mb-4 h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--modal-panel)] px-3 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/25"
            >
              {apps.map((app) => (
                <option key={app} value={app}>
                  {app}
                </option>
              ))}
            </select>
          )}

          <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
            Alias (optional)
          </label>
          <input
            type="text"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            placeholder="Leave empty to use skill name"
            className="mb-4 h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--modal-panel)] px-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/25"
          />

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={noAppsAvailable}
              className="rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Link
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
