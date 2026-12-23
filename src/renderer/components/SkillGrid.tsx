import { AlertCircle, AlertTriangle, Star, Check, ChevronLeft, ChevronRight, CirclePause, FileText, Folder, Minus, Plus } from 'lucide-react'
import { memo, useMemo, useState, type KeyboardEvent } from 'react'
import type { SkillInfo } from '../lib/types'
import { needsReview, skillState, type SkillStatus } from '../lib/skill-filters'
import { AppIcon, SkillConnectionArtwork } from './AppIcon'
import { SkillActions, type SkillActionProps } from './SkillActions'

interface SkillGridProps extends SkillActionProps {
  skills: SkillInfo[]
  apps: string[]
  selectedApp: string | null
  appLabels: Record<string, string>
  loading: boolean
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
  hasActiveFilters: boolean
  onClearFilters: () => void
  onImport: () => void
  onInspect: (skill: string) => void
  onSelectApp: (app: string | null) => void
}

const statusLabels: Record<SkillStatus, string> = {
  missing: 'Missing source', broken: 'Broken link', paused: 'Paused', healthy: 'Healthy', unlinked: 'Unlinked'
}

const PAGE_SIZE = 40

function navigateConnections(event: KeyboardEvent<HTMLButtonElement>) {
  const current = event.currentTarget
  const row = current.closest('tr')
  if (!row) return
  const buttons = (item: Element) => Array.from(item.querySelectorAll<HTMLButtonElement>('.connection:enabled'))
    .filter((button) => button.offsetWidth)
  const horizontal = event.key === 'ArrowRight' || event.key === 'ArrowLeft'
  const vertical = event.key === 'ArrowDown' || event.key === 'ArrowUp'
  if (!horizontal && !vertical) return
  event.preventDefault()
  if (horizontal) {
    const cells = buttons(row)
    cells[cells.indexOf(current) + (event.key === 'ArrowRight' ? 1 : -1)]?.focus()
  } else {
    const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling
    if (!next) return
    const cells = buttons(next)
    const sameApp = cells.find((button) => button.dataset.app === current.dataset.app)
    const target = sameApp || cells[0] || next.querySelector<HTMLButtonElement>('.skill-summary')
    target?.focus()
  }
}

interface SkillRowProps extends SkillActionProps {
  skill: SkillInfo
  apps: string[]
  visibleApps: Set<string>
  selectedApp: string | null
  appLabels: Record<string, string>
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
  onInspect: (skill: string) => void
}

const SkillRow = memo(function SkillRow(props: SkillRowProps) {
  const { skill, apps, visibleApps, selectedApp, appLabels, onLink, onRemoveLink, onActivate, onInspect } = props
  const { status, links } = skillState(skill, visibleApps, selectedApp)
  const connected = apps.filter((app) => skill.links[app] || skill.inactive.includes(app))
  const Icon = skill.type === 'file' ? FileText : Folder

  function connection(app: string, compact: boolean) {
    const label = appLabels[app] || app
    const link = skill.links[app]
    const paused = skill.inactive.includes(app)
    const state = paused ? 'paused' : !link ? 'empty' : link.healthy ? 'healthy' : 'broken'
    const action = paused ? 'Resume' : !link ? 'Link' : link.healthy ? 'Pause' : 'Pause broken link for'
    const title = `${action} ${skill.name} ${link || paused ? 'in' : 'to'} ${label}`
    return (
      <button key={app} type="button" className="connection" data-state={state} data-app={app} onKeyDown={navigateConnections}
        disabled={skill.sourceMissing && (!link || paused)} title={title} aria-label={title}
        onClick={() => paused ? onActivate(skill.name, app) : link ? onRemoveLink(skill.name, app) : onLink(skill.name, app)}>
        {compact && <AppIcon appId={app} label={label} size={17} />}
        {paused ? <CirclePause size={16} /> : !link ? <><Minus size={13} /><Plus size={15} /></> :
          !link.healthy ? <AlertCircle size={16} /> : !compact && <Check size={16} strokeWidth={2.3} />}
      </button>
    )
  }

  return (
    <tr>
      <th scope="row">
        <button type="button" className="skill-summary" onClick={() => onInspect(skill.name)}
          title={skill.name + '\n' + (skill.description || skill.path)} aria-label={`View ${skill.name}`}>
          <span className="skill-symbol" data-file={skill.type === 'file'}><Icon size={17} /></span>
          <span className="min-w-0">
            <strong className="block truncate">{skill.name}
              {skill.tags?.includes('favorite') && <Star size={13} className="name-mark" fill="currentColor" aria-label="Favorite" />}
              {needsReview(skill) && <AlertTriangle size={13} className="name-mark warning" aria-label="Needs review" />}</strong>
            <span className="block truncate">{skill.description || skill.path}</span>
          </span>
        </button>
      </th>
      {apps.map((app) => (
        <td key={app} className="app-cell" data-selected={app === selectedApp}>{connection(app, false)}</td>
      ))}
      <td className="compact-apps">
        <div>
          {connected.map((app) => connection(app, true))}
          {connected.length < apps.length && <button type="button" className="icon-button" title="Link to app"
            aria-label={`Link ${skill.name}`} disabled={skill.sourceMissing} onClick={() => onLink(skill.name)}><Plus size={15} /></button>}
        </div>
      </td>
      <td className="status-cell">
        <span className="skill-status" data-state={status}>{status === 'paused' && links ? 'Some paused' : statusLabels[status]}</span>
      </td>
      <td className="actions-cell"><SkillActions skill={skill} onLink={props.onLink} onRename={props.onRename} onRemove={props.onRemove} onRevealPath={props.onRevealPath} onToggleFavorite={props.onToggleFavorite} /></td>
    </tr>
  )
})

export const SkillGrid = memo(function SkillGrid(props: SkillGridProps) {
  const { skills, apps, selectedApp, appLabels, loading, onLink, onRename, onRemove, onRevealPath, onToggleFavorite, onRemoveLink, onActivate,
    hasActiveFilters, onClearFilters, onImport, onInspect, onSelectApp } = props
  const [page, setPage] = useState(0)
  const signature = useMemo(() => skills.map((skill) => skill.name).join('\0'), [skills])
  const [previousSignature, setPreviousSignature] = useState(signature)
  if (signature !== previousSignature) { setPreviousSignature(signature); setPage(0) }
  const pageCount = Math.max(1, Math.ceil(skills.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const pageSkills = useMemo(
    () => skills.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE),
    [skills, currentPage]
  )
  const visibleApps = useMemo(() => new Set(apps), [apps])

  if (!skills.length && !loading) {
    return (
      <section className="empty-state">
        {hasActiveFilters ? (
          <Folder size={28} aria-hidden="true" className="mb-3 text-[var(--muted-foreground)]" />
        ) : (
          <div className="mb-5 w-full max-w-[280px]">
            <SkillConnectionArtwork />
          </div>
        )}
        <h2>{hasActiveFilters ? 'No skills match these filters' : 'Your skill library starts here'}</h2>
        <p>{hasActiveFilters ? 'Try another search or clear your filters.' : 'Import a skill to share it across your AI apps.'}</p>
        <button type="button" className="primary-button mt-5" onClick={hasActiveFilters ? onClearFilters : onImport}>
          {hasActiveFilters ? 'Clear filters' : 'Import skill'}
        </button>
      </section>
    )
  }

  function changePage(nextPage: number) {
    setPage(nextPage)
    document.getElementById('library-results')?.scrollTo(0, 0)
  }

  return (
    <section className="skill-list" data-compact={apps.length > 10} aria-label="Skill library" aria-busy={loading}>
      <table className="skill-table">
        <caption className="sr-only">Managed skills. Select a skill for details. Select a connection to link, pause or resume. Use arrow keys to move between connections.</caption>
        <thead>
          <tr>
            <th scope="col">Skill</th>
            {apps.map((app) => (
              <th key={app} scope="col" className="app-cell" data-selected={app === selectedApp}
                title={appLabels[app] || app}>
                <button type="button" className="icon-button" aria-label={`Filter by ${appLabels[app] || app}`}
                  title={`Filter by ${appLabels[app] || app}`} aria-pressed={app === selectedApp}
                  onClick={() => onSelectApp(selectedApp === app ? null : app)}>
                  <AppIcon appId={app} label={appLabels[app] || app} size={21} />
                </button>
              </th>
            ))}
            <th scope="col" className="compact-apps">Apps</th>
            <th scope="col" className="status-cell">Status</th>
            <th scope="col" className="actions-cell"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {loading ? Array.from({ length: 6 }, (_, index) => (
            <tr key={index} aria-hidden="true">
              <td colSpan={apps.length + 4}><span className="block h-10 animate-pulse rounded bg-[var(--secondary)]" /></td>
            </tr>
          )) : pageSkills.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              apps={apps}
              visibleApps={visibleApps}
              selectedApp={selectedApp}
              appLabels={appLabels}
              onLink={onLink}
              onRename={onRename}
              onRemove={onRemove}
              onRevealPath={onRevealPath}
              onToggleFavorite={onToggleFavorite}
              onRemoveLink={onRemoveLink}
              onActivate={onActivate}
              onInspect={onInspect}
            />
          ))}
        </tbody>
      </table>
      {!loading && pageCount > 1 && (
        <footer className="pagination">
          <span aria-live="polite">{currentPage * PAGE_SIZE + 1}–{Math.min((currentPage + 1) * PAGE_SIZE, skills.length)} of {skills.length} skills</span>
          <button type="button" className="icon-button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>
            <ChevronLeft size={16} />
          </button>
          <span>Page {currentPage + 1} of {pageCount}</span>
          <button type="button" className="icon-button" aria-label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => changePage(currentPage + 1)}>
            <ChevronRight size={16} />
          </button>
        </footer>
      )}
    </section>
  )
})
