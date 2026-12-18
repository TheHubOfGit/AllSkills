import { Modal } from './Modal'
import { useAsyncForm } from '../hooks/useAsyncForm'
import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

interface LinkModalProps {
  open: boolean
  skill: string
  preferredApp?: string
  apps: string[]
  appLabels?: Record<string, string>
  onClose: () => void
  onLink: (skill: string, app: string, alias?: string) => Promise<void>
}

export function LinkModal({ open, skill, preferredApp, apps, appLabels = {}, onClose, onLink }: LinkModalProps) {
  const [selectedApp, setSelectedApp] = useState(apps[0] || '')
  const [alias, setAlias] = useState('')

  const initialApp = preferredApp && apps.includes(preferredApp) ? preferredApp : apps[0] || ''
  useEffect(() => {
    if (open) {
      setSelectedApp(initialApp)
      setAlias('')
    }
  }, [open, skill, initialApp])

  const { busy, error, submit, setError } = useAsyncForm(open)

  if (!open) return null

  const noAppsAvailable = apps.length === 0

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedApp || noAppsAvailable || busy) return
    void submit(async () => { await onLink(skill, selectedApp, alias.trim() || undefined); onClose() })
  }

  return (
    <Modal open={open} title="Link skill" busy={busy} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title">Link skill</h2>
            <p className="modal-description">
              Choose a target app and optional alias for this link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close link skill"
            className="icon-button text-[var(--muted-foreground)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <fieldset disabled={busy} className="min-w-0">
            <label htmlFor="link-skill" className="form-label">Skill</label>
            <input
              id="link-skill"
              type="text"
              value={skill}
              readOnly
              className="form-control mb-4 w-full"
            />

            <label htmlFor="link-app" className="form-label">Target app</label>
            {noAppsAvailable ? (
              <div className="mb-4 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--warning-surface)] px-3 py-3 text-sm leading-relaxed text-[var(--warning)]">
                No available apps. Show an app or add a custom app in Settings.
              </div>
            ) : (
              <select
                id="link-app"
                value={selectedApp}
                onChange={(e) => setSelectedApp(e.target.value)}
                className="form-control mb-4 w-full"
              >
                {apps.map((app) => (
                  <option key={app} value={app}>
                    {appLabels[app] || app}
                  </option>
                ))}
              </select>
            )}

            <label htmlFor="link-alias" className="form-label">Alias (optional)</label>
            <input
              id="link-alias"
              type="text"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="Leave empty to use skill name"
              className="form-control mb-4 w-full"
            />

            {error && <p role="alert" className="form-error mb-4">{error}</p>}
            <div className="modal-footer">
              <button type="button" onClick={onClose} className="secondary-button">
                Cancel
              </button>
              <button type="submit" disabled={noAppsAvailable} className="primary-button">
                {busy ? 'Linking…' : 'Link skill'}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </Modal>
  )
}
