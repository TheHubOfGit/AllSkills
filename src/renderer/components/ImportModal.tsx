import { Modal } from './Modal'
import { useAsyncForm } from '../hooks/useAsyncForm'
import { useState, useEffect } from 'react'
import { FolderOpen, X } from 'lucide-react'

interface ImportModalProps {
  open: boolean
  onClose: () => void
  onGitHub?: () => void
  onImport: (path: string) => Promise<void>
  onBrowsePath?: () => Promise<string | null>
}

export function ImportModal({
  open,
  onClose, onGitHub,
  onImport,
  onBrowsePath
}: ImportModalProps) {
  const [path, setPath] = useState('')
  const [browsing, setBrowsing] = useState(false)

  useEffect(() => {
    if (open) setPath('')
  }, [open])

  const { busy, error, submit, setError } = useAsyncForm(open)

  if (!open) return null

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!path.trim() || busy) return
    void submit(async () => { await onImport(path.trim()); onClose() })
  }

  const handleBrowse = async () => {
    if (!onBrowsePath) return

    setBrowsing(true)
    try {
      const selectedPath = await onBrowsePath()
      if (selectedPath) {
        setPath(selectedPath)
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to browse for a skill.')
    } finally {
      setBrowsing(false)
    }
  }

  return (
    <Modal open={open} title="Import skill" busy={busy} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title">Import skill</h2>
            <p className="modal-description">
              Move a skill into your hub and leave a link at its original location. Existing hub skills are preserved.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close import skill"
            className="icon-button text-[var(--muted-foreground)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <fieldset disabled={busy} className="min-w-0">
            <label htmlFor="import-path" className="form-label">
              Path to skill directory or file
            </label>
            <div className="mb-4 flex flex-col gap-2 sm:flex-row">
              <input
                id="import-path"
                type="text"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="~/.claude/skills/my-skill"
                autoFocus
                className="form-control flex-1 font-mono"
              />
              {onBrowsePath ? (
                <button
                  type="button"
                  onClick={handleBrowse}
                  disabled={browsing}
                  className="secondary-button shrink-0"
                >
                  <FolderOpen size={16} />
                  {browsing ? 'Browsing…' : 'Browse'}
                </button>
              ) : null}
            </div>

            {onGitHub && <p className="tool-note">Skill on GitHub? <button type="button" className="text-link" onClick={onGitHub}>Install it from a link</button></p>}
            {error && <p role="alert" className="form-error mb-4">{error}</p>}
            <div className="modal-footer">
              <button type="button" onClick={onClose} className="secondary-button">
                Cancel
              </button>
              <button type="submit" disabled={!path.trim()} className="primary-button">
                {busy ? 'Importing…' : 'Import skill'}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </Modal>
  )
}
