import { AlertCircle, Check, ChevronLeft, ChevronRight, CirclePause, FileText, Folder, Link2, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { SkillInfo } from '../lib/types'
import { skillState } from '../lib/skill-filters'
import { AppIcon, SkillConnectionArtwork } from './AppIcon'

interface SkillGridProps {
  skills: SkillInfo[]; apps: string[]; appLabels: Record<string, string>; loading: boolean; masterPath: string
  onLink: (skill: string) => void; onRename: (skill: string) => void; onRemove: (skill: string) => void
  onRemoveLink: (skill: string, app: string) => void; onActivate: (skill: string, app: string) => void
  onRevealPath: (path: string) => void; hasActiveFilters: boolean; onClearFilters: () => void
  onImport: () => void; onInspect: (skill: string) => void
}
const PAGE_SIZE = 40

export function SkillGrid({ skills, apps, appLabels, loading, onLink, onRename, onRemove, onRemoveLink, onActivate, hasActiveFilters, onClearFilters, onImport, onInspect }: SkillGridProps) {
  const [page, setPage] = useState(0)
  const signature = skills.map((skill) => skill.name).join('\0')
  const [previousSignature, setPreviousSignature] = useState(signature)
  if (signature !== previousSignature) { setPreviousSignature(signature); setPage(0) }
  const pageCount = Math.max(1, Math.ceil(skills.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const pageSkills = skills.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const visibleApps = new Set(apps)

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
        <p>{hasActiveFilters ? 'Try another search or clear your filters.' : 'Import a skill to share it across your AI apps. You can also review unmanaged skills below.'}</p>
        <button type="button" className="primary-button mt-5" onClick={hasActiveFilters ? onClearFilters : onImport}>
          {hasActiveFilters ? 'Clear filters' : 'Import skill'}
        </button>
      </section>
    )
  }

  return (
    <section
      className="min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--card)]"
      aria-label="Skill library"
      aria-busy={loading}
    >
      <div
        className="relative overflow-x-auto focus-visible:outline-offset-[-3px]"
        tabIndex={0}
        role="region"
        aria-label="Skills and app connections"
      >
        <table className="skill-table" style={{ minWidth: `${640 + apps.length * 44}px` }}>
          <caption className="sr-only">Managed skills. Select a skill name for details. Select an app connection to pause or resume it.</caption>
          <colgroup>
            <col style={{ width: 208 }} />
            <col />
            {apps.map((app) => <col key={app} style={{ width: 44 }} />)}
            <col style={{ width: 128 }} />
            <col style={{ width: 112 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Description</th>
              {apps.map((app) => (
                <th key={app} scope="col" className="app-cell" title={appLabels[app] || app}>
                  <AppIcon appId={app} label={appLabels[app] || app} size={18} />
                  <span className="sr-only">{appLabels[app] || app}</span>
                </th>
              ))}
              <th scope="col">Status</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {loading ? Array.from({ length: 6 }, (_, index) => (
              <tr key={index} aria-hidden="true">
                <td colSpan={apps.length + 4}>
                  <span className="block h-10 animate-pulse rounded-[var(--radius-control)] bg-[var(--secondary)]" />
                </td>
              </tr>
            )) : pageSkills.map((skill) => {
              const state = skillState(skill, visibleApps)
              const status = state.missing ? ['Missing source', 'danger'] : state.broken ? ['Broken link', 'danger'] : state.paused ? [state.links ? 'Some paused' : 'Paused', 'warning'] : !state.links ? ['Unlinked', 'muted'] : ['Healthy', 'success']

              return (
                <tr key={skill.name}>
                  <th scope="row">
                    <button
                      type="button"
                      className="skill-name rounded-sm"
                      style={{ fontSize: '0.9375rem' }}
                      onClick={() => onInspect(skill.name)}
                      title={`View ${skill.name}`}
                    >
                      {skill.type === 'file' ? <FileText size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}
                      <span>{skill.name}</span>
                    </button>
                  </th>
                  <td>
                    <p className="line-clamp-2 break-words text-[13px] leading-5 text-[var(--muted-foreground)]" title={skill.description || skill.path}>
                      {skill.description || (state.missing ? 'Restore the source to repair this skill.' : skill.path)}
                    </p>
                  </td>
                  {apps.map((app) => {
                    const link = skill.links[app]
                    const paused = skill.inactive.includes(app)
                    const label = appLabels[app] || app

                    return (
                      <td key={app} className="app-cell">
                        {paused ? (
                          <button
                            type="button"
                            disabled={state.missing}
                            className="connection bg-[var(--warning-surface)] text-[var(--warning)]"
                            onClick={() => onActivate(skill.name, app)}
                            title={state.missing ? `${skill.name} in ${label}: paused; source missing` : `Resume ${skill.name} in ${label}`}
                            aria-label={`Resume ${skill.name} in ${label}. Currently paused${state.missing ? '; unavailable while the source is missing.' : '.'}`}
                          >
                            <CirclePause size={16} aria-hidden="true" />
                          </button>
                        ) : link ? (
                          <button
                            type="button"
                            className={`connection ${link.healthy ? 'bg-[var(--success-surface)] text-[var(--success)]' : 'bg-[var(--danger-surface)] text-[var(--destructive)]'}`}
                            onClick={() => onRemoveLink(skill.name, app)}
                            title={`${link.healthy ? 'Pause' : 'Pause broken link for'} ${skill.name} in ${label}`}
                            aria-label={`Pause ${skill.name} in ${label}. ${link.healthy ? 'Currently linked.' : 'Link is broken.'}`}
                          >
                            {link.healthy ? <Check size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
                          </button>
                        ) : (
                          <span className="inline-flex h-8 w-[30px] items-center justify-center text-[var(--muted-foreground)]">
                            <span aria-hidden="true">·</span>
                            <span className="sr-only">{skill.name} is not linked to {label}</span>
                          </span>
                        )}
                      </td>
                    )
                  })}
                  <td><span className={`status-text status-${status[1]}`}>{status[0]}</span></td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" disabled={state.missing} className="icon-button" title={`Link ${skill.name}`} aria-label={`Link ${skill.name}`} onClick={() => onLink(skill.name)}>
                        <Link2 size={16} aria-hidden="true" />
                      </button>
                      <button type="button" disabled={state.missing} className="icon-button" title={`Rename ${skill.name}`} aria-label={`Rename ${skill.name}`} onClick={() => onRename(skill.name)}>
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                      <button type="button" className="icon-button text-[var(--destructive)]" title={`Remove ${skill.name}`} aria-label={`Remove ${skill.name}`} onClick={() => onRemove(skill.name)}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!loading && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-toolbar)] px-4 py-3 text-xs text-[var(--muted-foreground)]">
          <span aria-live="polite" className="tabular-nums">
            {currentPage * PAGE_SIZE + 1}–{Math.min((currentPage + 1) * PAGE_SIZE, skills.length)} of {skills.length} skills
          </span>
          {pageCount > 1 ? (
            <div className="flex items-center gap-2">
              <button type="button" className="icon-button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <span className="tabular-nums">Page {currentPage + 1} of {pageCount}</span>
              <button type="button" className="icon-button" aria-label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          ) : <span>Click a skill for details · Click a connection to pause or resume</span>}
        </footer>
      )}
    </section>
  )
}
