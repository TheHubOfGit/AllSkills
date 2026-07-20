import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

interface RenameModalProps {
  open: boolean
  skill: string
  onClose: () => void
  onRename: (oldName: string, newName: string) => void
}

export function RenameModal({ open, skill, onClose, onRename }: RenameModalProps) {
  const [newName, setNewName] = useState('')

  useEffect(() => {
    if (open) setNewName('')
  }, [open])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    if (open) window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (newName.trim() && newName.trim() !== skill) {
      onRename(skill, newName.trim())
      onClose()
    }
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
              Update Skill
            </p>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
              Rename Skill
            </h2>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Change the hub name while keeping existing app links intact.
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
            Current Name
          </label>
          <input
            type="text"
            value={skill}
            readOnly
            className="mb-4 h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--modal-panel)] px-3 text-sm text-[var(--muted-foreground)]"
          />

          <label className="mb-2 block text-sm font-medium text-[var(--muted-foreground)]">
            New Name
          </label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="new-skill-name"
            autoFocus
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
              disabled={!newName.trim() || newName.trim() === skill}
              className="rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
            >
              Rename
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
