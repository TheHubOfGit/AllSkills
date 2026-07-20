import { AlertCircle, ChevronDown, ChevronRight, Download, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { OrphanInfo } from '../lib/types'

interface OrphanSectionProps {
  orphans: OrphanInfo[]
  onImport: (path: string) => void
  forceExpanded?: boolean
  onRevealPath?: (path: string) => void
}

export function OrphanSection({
  orphans,
  onImport,
  forceExpanded = false,
  onRevealPath
}: OrphanSectionProps) {
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (forceExpanded) {
      setExpanded(true)
    }
  }, [forceExpanded])

  if (orphans.length === 0) return null

  return (
    <section className="overflow-hidden rounded-lg border border-amber-500/20 bg-amber-500/[0.03]">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-sm text-amber-300 transition-colors hover:text-amber-200"
      >
        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <AlertCircle size={14} />
        <span className="font-medium">Unmanaged skills</span>
        <span className="rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium">
          {orphans.length}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-amber-500/10 p-3">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
            {orphans.map((orphan, i) => (
              <div
                key={`${orphan.app}-${orphan.name}-${i}`}
                className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 transition-colors hover:border-[var(--border-hover)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--foreground)]">
                    {orphan.name}
                  </div>
                  <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                    <span className="capitalize">{orphan.app}</span>
                    <span>{orphan.isSymlink ? 'Symlink' : 'Unmanaged'}</span>
                  </div>
                </div>
                <div className="ml-3 flex shrink-0 items-center gap-1">
                  {onRevealPath ? (
                    <button
                      onClick={() => onRevealPath(orphan.path)}
                      className="rounded-md p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
                      title="Reveal path"
                      aria-label={`Reveal ${orphan.name} path`}
                    >
                      <FolderOpen size={15} />
                    </button>
                  ) : null}
                  <button
                    onClick={() => onImport(orphan.path)}
                    className="rounded-md p-2 text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/10"
                    title="Import to hub"
                    aria-label={`Import ${orphan.name} to hub`}
                  >
                    <Download size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
