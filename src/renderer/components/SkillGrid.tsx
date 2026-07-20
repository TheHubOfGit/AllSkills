import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CirclePause,
  FileText,
  Folder,
  FolderOpen,
  Link2,
  Package,
  Pencil,
  RotateCcw,
  Trash2
} from 'lucide-react'
import type { SkillInfo } from '../lib/types'

interface SkillGridProps {
  skills: SkillInfo[]
  apps: string[]
  loading: boolean
  masterPath: string
  onLink: (skill: string) => void
  onRename: (skill: string) => void
  onRemove: (skill: string) => void
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
  onRevealPath: (path: string) => void
  hasActiveFilters: boolean
  onClearFilters: () => void
}

function resolveSkillPath(skill: SkillInfo, masterPath: string): string {
  if (skill.hubPath) return skill.hubPath

  const cleanMasterPath = masterPath.replace(/[\\/]+$/, '')
  const cleanSkillPath = skill.path.replace(/[\\/]+$/, '')
  return cleanMasterPath && cleanSkillPath
    ? `${cleanMasterPath}/${cleanSkillPath}`
    : cleanMasterPath || cleanSkillPath
}

function getSkillState(skill: SkillInfo) {
  const linkedCount = Object.keys(skill.links).length
  const inactiveCount = skill.inactive.length
  const brokenCount = Object.values(skill.links).filter((link) => !link.healthy).length

  if (brokenCount > 0) {
    return {
      label: `${brokenCount} broken`,
      className: 'border-red-500/25 bg-red-500/10 text-red-300',
      icon: AlertTriangle,
      rail: 'bg-red-500'
    }
  }

  if (linkedCount === 0 && inactiveCount === 0) {
    return {
      label: 'Unlinked',
      className: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
      icon: CirclePause,
      rail: 'bg-amber-500'
    }
  }

  if (linkedCount === 0 && inactiveCount > 0) {
    return {
      label: 'Paused',
      className: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
      icon: CirclePause,
      rail: 'bg-amber-500'
    }
  }

  return {
    label: `${linkedCount} active`,
    className: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    icon: Link2,
    rail: 'bg-emerald-500'
  }
}

export function SkillGrid({
  skills,
  apps,
  loading,
  masterPath,
  onLink,
  onRename,
  onRemove,
  onRemoveLink,
  onActivate,
  onRevealPath,
  hasActiveFilters,
  onClearFilters
}: SkillGridProps) {
  if (loading) {
    return (
      <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="grid gap-3 border-b border-[var(--border)] px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)_140px_160px]"
          >
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 animate-pulse rounded-lg bg-[var(--secondary)]" />
              <div className="min-w-0 flex-1">
                <div className="mb-2 h-4 w-48 animate-pulse rounded bg-[var(--secondary)]" />
                <div className="h-3 w-72 max-w-full animate-pulse rounded bg-[var(--secondary)]" />
              </div>
            </div>
            <div className="h-8 animate-pulse rounded bg-[var(--secondary)]" />
            <div className="h-8 animate-pulse rounded bg-[var(--secondary)]" />
            <div className="h-8 animate-pulse rounded bg-[var(--secondary)]" />
          </div>
        ))}
      </section>
    )
  }

  if (skills.length === 0) {
    return (
      <section className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-14 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--secondary)]">
          <Package size={22} className="text-[var(--muted-foreground)]" />
        </div>
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          {hasActiveFilters ? 'No skills match these filters' : 'No skills yet'}
        </h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted-foreground)]">
          {hasActiveFilters
            ? 'Clear filters or adjust the search to see more skills.'
            : 'Import a skill or scan unmanaged app folders to get started.'}
        </p>
        {hasActiveFilters ? (
          <button
            onClick={onClearFilters}
            className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            Clear filters
          </button>
        ) : null}
      </section>
    )
  }

  return (
    <section className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]">
      <div className="hidden border-b border-[var(--border)] bg-[var(--secondary)]/60 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)] lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)_140px_160px] lg:gap-3">
        <span>Skill</span>
        <span>Apps</span>
        <span>Status</span>
        <span className="text-right">Actions</span>
      </div>

      {skills.map((skill) => {
        const state = getSkillState(skill)
        const StateIcon = state.icon
        const skillPath = resolveSkillPath(skill, masterPath)
        const activeApps = Object.entries(skill.links)

        return (
          <article
            key={skill.name}
            className="relative grid gap-3 border-b border-[var(--border)] pl-5 pr-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--card-hover)] lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)_140px_160px] lg:items-center"
          >
            <span
              aria-hidden="true"
              className={`absolute left-0 top-0 bottom-0 w-1 ${state.rail}`}
            />
            <div className="flex min-w-0 items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--secondary)] text-[var(--primary)]">
                {skill.type === 'file' ? <FileText size={15} /> : <Folder size={15} />}
              </div>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
                    {skill.name}
                  </h3>
                  <button
                    onClick={() => onRevealPath(skillPath)}
                    className="shrink-0 text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
                    title="Reveal skill in hub"
                    aria-label={`Reveal ${skill.name} in hub`}
                  >
                    <FolderOpen size={13} />
                  </button>
                </div>
                {skill.description ? (
                  <p className="mt-0.5 line-clamp-1 text-xs text-[var(--muted-foreground)]">
                    {skill.description}
                  </p>
                ) : (
                  <p className="mt-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                    {skill.path}
                  </p>
                )}
              </div>
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {activeApps.length === 0 && skill.inactive.length === 0 ? (
                <span className="rounded-md border border-dashed border-[var(--border)] px-2 py-1 text-xs text-[var(--muted-foreground)]">
                  No app links
                </span>
              ) : null}

              {activeApps.map(([app, link]) => (
                <span
                  key={app}
                  className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
                    link.healthy
                      ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                      : 'border-red-500/25 bg-red-500/10 text-red-300'
                  }`}
                  title={link.path}
                >
                  {link.healthy ? (
                    <CheckCircle2 size={12} aria-hidden="true" />
                  ) : (
                    <AlertCircle size={12} aria-hidden="true" />
                  )}
                  <button
                    onClick={() => onRevealPath(link.path)}
                    className="truncate capitalize hover:underline"
                    title={`Reveal ${app} link`}
                    aria-label={`Reveal ${app} link`}
                  >
                    {app}
                  </button>
                  <button
                    onClick={() => onRemoveLink(skill.name, app)}
                    className="text-current opacity-70 transition-opacity hover:opacity-100"
                    title={`Pause ${app} link`}
                    aria-label={`Pause ${app} link`}
                  >
                    <CirclePause size={12} />
                  </button>
                </span>
              ))}

              {skill.inactive.map((app) => (
                <span
                  key={app}
                  className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-[var(--border)] bg-[var(--secondary)] px-2 py-1 text-xs text-[var(--muted-foreground)]"
                >
                  <span className="capitalize">{app}</span>
                  <button
                    onClick={() => onActivate(skill.name, app)}
                    className="transition-colors hover:text-emerald-300"
                    title={`Resume ${app} link`}
                    aria-label={`Resume ${app} link`}
                  >
                    <RotateCcw size={12} />
                  </button>
                </span>
              ))}
            </div>

            <div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${state.className}`}
              >
                <StateIcon size={13} />
                {state.label}
              </span>
            </div>

            <div className="flex items-center gap-1.5 lg:justify-end">
              <button
                onClick={() => onLink(skill.name)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
              >
                <Link2 size={13} />
                Link
              </button>
              {apps.length > 0 ? null : (
                <span className="text-xs text-[var(--muted-foreground)]">No apps</span>
              )}
              <button
                onClick={() => onRename(skill.name)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
                title="Rename skill"
                aria-label={`Rename ${skill.name}`}
              >
                <Pencil size={14} />
              </button>
              <button
                onClick={() => onRemove(skill.name)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-red-500/10 hover:text-red-300"
                title="Remove skill"
                aria-label={`Remove ${skill.name}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </article>
        )
      })}
    </section>
  )
}
