import { Modal } from './Modal'
import { useAsyncForm } from '../hooks/useAsyncForm'
import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

interface RenameModalProps {
  open: boolean
  skill: string
  onClose: () => void
  onRename: (oldName: string, newName: string) => Promise<void>
}

export function RenameModal({ open, skill, onClose, onRename }: RenameModalProps) {
  const [newName, setNewName] = useState('')

  useEffect(() => {
    if (open) setNewName('')
  }, [open])

  const { busy, error, submit, setError } = useAsyncForm(open)

  if (!open) return null

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!newName.trim() || newName.trim() === skill || busy) return
    void submit(async () => { await onRename(skill, newName.trim()); onClose() })
  }

  return (
    <Modal open={open} title="Rename skill" busy={busy} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="min-w-0">
            <h2 className="modal-title">Rename skill</h2>
            <p className="modal-description">
              Change the hub name while keeping existing app links intact.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close rename skill"
            className="icon-button text-[var(--muted-foreground)]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <fieldset disabled={busy} className="min-w-0">
            <label htmlFor="rename-current" className="form-label">Current name</label>
            <input
              id="rename-current"
              type="text"
              value={skill}
              readOnly
              className="form-control mb-4 w-full"
            />

            <label htmlFor="rename-new" className="form-label">New name</label>
            <input
              id="rename-new"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="new-skill-name"
              autoFocus
              className="form-control mb-4 w-full"
            />

            {error && <p role="alert" className="form-error mb-4">{error}</p>}
            <div className="modal-footer">
              <button type="button" onClick={onClose} className="secondary-button">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newName.trim() || newName.trim() === skill}
                className="primary-button"
              >
                {busy ? 'Renaming…' : 'Rename skill'}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </Modal>
  )
}
