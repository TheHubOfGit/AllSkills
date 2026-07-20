import { useState, useEffect } from 'react'
import { FolderOpen, X } from 'lucide-react'

interface ImportModalProps {
  open: boolean
  onClose: () => void
  onImport: (path: string) => void
  onBrowsePath?: () => Promise<string | null>
}

export function ImportModal({
  open,
  onClose,
  onImport,
  onBrowsePath
}: ImportModalProps) {
  const [path, setPath] = useState('')
  const [browsing, setBrowsing] = useState(false)

  useEffect(() => {
    if (open) setPath('')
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
    if (path.trim()) {
      onImport(path.trim())
      onClose()
    }
  }

  const handleBrowse = async () => {
    if (!onBrowsePath) return

    setBrowsing(true)
    try {
      const selectedPath = await onBrowsePath()
      if (selectedPath) {
        setPath(selectedPath)
      }
    } finally {
      setBrowsing(false)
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
              Add Skill
            </p>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
              Import Skill
            </h2>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Paste a skill directory or file path and it will be added to your hub.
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
            Path to skill directory or file
          </label>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="~/.claude/skills/my-skill"
              autoFocus
              className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--input)] px-3 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/25"
            />
            {onBrowsePath ? (
              <button
                type="button"
                onClick={handleBrowse}
                disabled={browsing}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--secondary)] px-3 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)] disabled:opacity-60"
              >
                <FolderOpen size={15} />
                {browsing ? 'Browsing...' : 'Browse'}
              </button>
            ) : null}
          </div>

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
              disabled={!path.trim()}
              className="rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
            >
              Import
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
