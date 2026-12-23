import { ChevronDown, Download, FolderOpen } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import type { OrphanInfo } from '../lib/types'
import { AppIcon } from './AppIcon'

interface OrphanSectionProps {
  orphans: OrphanInfo[]
  onImport: (path: string) => void
  forceExpanded: boolean
  standalone: boolean
  onRevealPath: (path: string) => void
  appLabels: Record<string, string>
}

const INITIAL_VISIBLE_ORPHANS = 40
const ORPHAN_PAGE_STEP = 40

export const OrphanSection = memo(function OrphanSection({
  orphans, onImport, forceExpanded, standalone, onRevealPath, appLabels
}: OrphanSectionProps) {
  const [expanded, setExpanded] = useState(forceExpanded)
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ORPHANS)
  useEffect(() => { setExpanded(forceExpanded) }, [forceExpanded])
  useEffect(() => { setVisibleLimit(INITIAL_VISIBLE_ORPHANS) }, [orphans.length, standalone])
  if (!orphans.length) return null

  const shownOrphans = orphans.length > visibleLimit ? orphans.slice(0, visibleLimit) : orphans
  const remaining = orphans.length - shownOrphans.length

  return (
    <section className="outside-section" aria-label="Installed outside the hub">
      {!standalone && (
        <button type="button" className="outside-heading" aria-expanded={expanded}
          aria-controls="unmanaged-skills" onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={16} /> Installed outside the hub <span className="nav-count">{orphans.length}</span>
        </button>
      )}
      {(standalone || expanded) && (
        <div id="unmanaged-skills">
          {shownOrphans.map((orphan) => {
            const label = appLabels[orphan.app] || orphan.app
            const source = orphan.source === 'plugin' ? 'Plugin' : orphan.source === 'built-in' ? 'Built-in' :
              orphan.source === 'cli' ? 'CLI' : orphan.isSymlink ? 'Symlink' : ''
            return (
              <article key={orphan.app + orphan.path} className="outside-row">
                <AppIcon appId={orphan.app} label={label} size={20} />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold" title={orphan.name}>{orphan.name}</h3>
                  {orphan.description && <p className="line-clamp-2 break-words">{orphan.description}</p>}
                  <code className="block truncate" title={orphan.path}>{orphan.path}</code>
                </div>
                <div className="outside-source">{label}
                  <p>{[source, orphan.readOnly && 'Read only'].filter(Boolean).join(' · ')}</p>
                </div>
                <button type="button" onClick={() => onRevealPath(orphan.path)} className="icon-button" title="Reveal path"
                  aria-label={`Reveal ${orphan.name} path`}><FolderOpen size={16} /></button>
                {!orphan.readOnly && (
                  <button type="button" disabled={orphan.isSymlink} onClick={() => onImport(orphan.path)}
                    className="secondary-button" title={orphan.isSymlink ? 'Choose the original source to import this symlink' : 'Import to hub'}
                    aria-label={`Import ${orphan.name} to hub`}><Download size={15} />Import</button>
                )}
              </article>
            )
          })}
          {remaining > 0 && (
            <div className="flex justify-center border-t border-[var(--border-subtle)] p-3">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setVisibleLimit((limit) => limit + ORPHAN_PAGE_STEP)}
              >
                Show {Math.min(remaining, ORPHAN_PAGE_STEP)} more ({remaining} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
})
