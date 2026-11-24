import { ChevronDown, ChevronRight, Download, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { OrphanInfo } from '../lib/types'
import { AppIcon } from './AppIcon'

interface OrphanSectionProps {
  orphans: OrphanInfo[]
  onImport: (path: string) => void
  forceExpanded?: boolean
  onRevealPath?: (path: string) => void
  appLabels?: Record<string, string>
}

export function OrphanSection({
  orphans,
  onImport,
  forceExpanded = false,
  onRevealPath,
  appLabels = {}
}: OrphanSectionProps) {
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (forceExpanded) {
      setExpanded(true)
    }
  }, [forceExpanded])

  if (orphans.length === 0) return null
  const hasReadOnlyEntries = orphans.some((skill) => skill.readOnly)

  return (
    <section className="min-w-0">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="unmanaged-skills"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--surface-toolbar)] px-4 py-3.5 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--card-hover)]"
        style={{ transitionDuration: 'var(--motion-fast)', transitionTimingFunction: 'var(--ease-out)' }}
      >
        {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        <FolderOpen size={16} aria-hidden="true" className="shrink-0 text-[var(--muted-foreground)]" />
        <span className="min-w-0 font-medium">{hasReadOnlyEntries ? 'Installed outside the hub' : 'Unmanaged skills'}</span>
        <span className="ml-auto shrink-0 text-xs tabular-nums text-[var(--muted-foreground)]">
          {orphans.length}
        </span>
      </button>

      {expanded && (
        <div id="unmanaged-skills" className="pt-4">
          {hasReadOnlyEntries && (
            <p className="mb-4 text-[13px] leading-5 text-[var(--muted-foreground)]">
              Plugin, built-in, and CLI skills are included here for browsing. Their source files remain managed by Antigravity.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {orphans.map((orphan) => (
              <article
                key={`${orphan.app}-${orphan.path}`}
                className="flex min-w-0 flex-col rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--border-hover)] focus-within:border-[var(--border-hover)]"
                style={{ transitionDuration: 'var(--motion-fast)', transitionTimingFunction: 'var(--ease-out)' }}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <AppIcon appId={orphan.app} label={appLabels[orphan.app] || orphan.app} size={18} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-[var(--foreground)]" title={orphan.name}>
                      {orphan.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-[var(--muted-foreground)]" title={appLabels[orphan.app] || orphan.app}>
                      {appLabels[orphan.app] || orphan.app}
                    </p>
                  </div>
                </div>
                <span className="status-text status-muted mt-3 self-start">
                  {orphan.source === 'plugin' ? 'Plugin · Read only' : orphan.source === 'built-in' ? 'Built-in · Read only' : orphan.source === 'cli' ? 'CLI · Read only' : orphan.isSymlink ? 'Symlink' : 'Unmanaged'}
                </span>
                {orphan.description && (
                  <p className="mt-2 line-clamp-2 break-words text-[13px] leading-5 text-[var(--muted-foreground)]" title={orphan.description}>
                    {orphan.description}
                  </p>
                )}
                <p className="mt-3 truncate font-mono text-xs leading-5 text-[var(--muted-foreground)]" title={orphan.path}>
                  {orphan.path}
                </p>
                {(onRevealPath || !orphan.readOnly) && (
                  <div className="mt-auto flex items-center justify-end gap-1 pt-3">
                    {onRevealPath ? (
                      <button
                        type="button"
                        onClick={() => onRevealPath(orphan.path)}
                        className="icon-button text-[var(--muted-foreground)]"
                        title="Reveal path"
                        aria-label={`Reveal ${orphan.name} path`}
                      >
                        <FolderOpen size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                    {!orphan.readOnly && (
                      <button
                        type="button"
                        disabled={orphan.isSymlink}
                        onClick={() => onImport(orphan.path)}
                        className="icon-button text-[var(--primary)]"
                        title={orphan.isSymlink ? 'Choose the original source to import this symlink' : 'Import to hub'}
                        aria-label={`Import ${orphan.name} to hub`}
                      >
                        <Download size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
