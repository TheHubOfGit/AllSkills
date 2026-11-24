import {
  AlertCircle,
  CheckCircle2,
  CirclePause,
  FileText,
  Folder,
  FolderOpen,
  Link2,
  Pencil,
  RotateCcw,
  Trash2
} from 'lucide-react'
import type { SkillInfo } from '../lib/types'
import { AppIcon } from './AppIcon'

interface SkillCardProps {
  onInspect: (skill: string) => void
  skill: SkillInfo
  apps: string[]
  appLabels?: Record<string, string>
  masterPath?: string
  onLink: (skill: string) => void
  onRename: (skill: string) => void
  onRemove: (skill: string) => void
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
  onRevealPath?: (path: string) => void
  compact?: boolean
  scopedApp?: string
}

function resolveSkillPath(skill: SkillInfo, masterPath?: string): string {
  if (skill.hubPath) return skill.hubPath
  if (!masterPath) return skill.path

  const cleanMasterPath = masterPath.replace(/[\\/]+$/, '')
  const cleanSkillPath = skill.path.replace(/[\\/]+$/, '')
  return cleanMasterPath && cleanSkillPath
    ? `${cleanMasterPath}/${cleanSkillPath}`
    : cleanMasterPath || cleanSkillPath
}

export function SkillCard({
  onInspect,
  skill,
  apps,
  appLabels = {},
  masterPath,
  onLink,
  onRename,
  onRemove,
  onRemoveLink,
  onActivate,
  onRevealPath,
  compact = false,
  scopedApp
}: SkillCardProps) {
  const linkedCount = apps.filter((app) => skill.links[app]).length
  const totalConnections = linkedCount + skill.inactive.filter((app) => apps.includes(app)).length
  const visibleApps = scopedApp ? apps.filter((app) => app === scopedApp) : apps
  const hasVisibleConnections = visibleApps.some((app) => skill.links[app] || skill.inactive.includes(app))
  const skillPath = resolveSkillPath(skill, masterPath)

  return (
    <article
      className="flex h-full min-w-0 flex-col rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--card)] transition-colors hover:border-[var(--border-hover)] focus-within:border-[var(--border-hover)]"
      style={{ transitionDuration: 'var(--motion-fast)', transitionTimingFunction: 'var(--ease-out)' }}
    >
      <div className="flex flex-1 flex-col p-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onInspect(skill.name)}
            title={`View ${skill.name}`}
            className="skill-name min-w-0 flex-1 rounded-sm"
            style={{ fontSize: compact ? '0.875rem' : '0.9375rem' }}
          >
            {skill.type === 'file' ? <FileText size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}
            <span>{skill.name}</span>
          </button>
          {onRevealPath ? (
            <button
              type="button"
              onClick={() => onRevealPath(skillPath)}
              className="icon-button text-[var(--muted-foreground)]"
              title="Reveal skill in hub"
              aria-label={`Reveal ${skill.name} in hub`}
            >
              <FolderOpen size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {skill.sourceMissing && <p className="status-text status-danger mt-3 self-start">Source missing</p>}
        <div className="mt-3 min-h-[2.5rem]">
          {skill.description && (
            <p
              className="line-clamp-2 break-words text-[13px] leading-5 text-[var(--muted-foreground)]"
              title={skill.description}
            >
              {skill.description}
            </p>
          )}
        </div>

        <div className="mt-auto pt-5">
          <div className="mb-1 flex items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
            <span>{scopedApp ? 'Connection' : 'Connections'}</span>
            {totalConnections > 0 && (
              <span
                className="tabular-nums"
                title={`${linkedCount} linked of ${totalConnections} total connections across enabled apps`}
              >
                <span aria-hidden="true">{linkedCount}/{totalConnections} linked</span>
                <span className="sr-only">{linkedCount} linked out of {totalConnections} connections across enabled apps</span>
              </span>
            )}
          </div>
          {compact && !hasVisibleConnections ? (
            <p className="status-text status-muted mt-2">Unlinked</p>
          ) : (
            <ul>
              {visibleApps.map((app) => {
                const link = skill.links[app]
                const isInactive = skill.inactive.includes(app)
                if (!isInactive && !link && compact) return null

                const label = appLabels[app] || app
                const connectionLabel = isInactive ? 'Paused' : !link ? 'Not linked' : link.healthy ? 'Linked' : 'Broken link'
                const statusClass = isInactive ? 'status-warning' : !link ? 'status-muted' : link.healthy ? 'status-success' : 'status-danger'

                return (
                  <li key={app} className="flex min-w-0 items-center gap-2.5 py-2">
                    <AppIcon appId={app} label={label} size={16} />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-[var(--foreground)]" title={label}>
                        {label}
                      </span>
                      <span className={`status-text mt-1 gap-1 ${statusClass}`}>
                        {isInactive ? (
                          <CirclePause size={12} aria-hidden="true" />
                        ) : link ? (
                          link.healthy ? <CheckCircle2 size={12} aria-hidden="true" /> : <AlertCircle size={12} aria-hidden="true" />
                        ) : null}
                        {connectionLabel}
                      </span>
                    </div>
                    {isInactive ? (
                      <button
                        type="button"
                        disabled={skill.sourceMissing}
                        onClick={() => onActivate(skill.name, app)}
                        className="connection text-[var(--warning)]"
                        title={skill.sourceMissing ? 'Resume unavailable: source missing' : 'Resume link'}
                        aria-label={`Resume ${skill.name} in ${label}${skill.sourceMissing ? ', unavailable while the source is missing' : ''}`}
                      >
                        <RotateCcw size={15} aria-hidden="true" />
                      </button>
                    ) : link ? (
                      <button
                        type="button"
                        onClick={() => onRemoveLink(skill.name, app)}
                        className="connection text-[var(--muted-foreground)]"
                        title="Pause link"
                        aria-label={`${link.healthy ? 'Pause' : 'Pause broken'} ${skill.name} link in ${label}`}
                      >
                        <CirclePause size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] px-3 py-3">
        <button
          type="button"
          disabled={skill.sourceMissing}
          onClick={() => onLink(skill.name)}
          className="secondary-button"
          style={{ padding: '6px 10px' }}
          aria-label={`Link ${skill.name}`}
        >
          <Link2 size={14} aria-hidden="true" />
          Link
        </button>
        <button
          type="button"
          disabled={skill.sourceMissing}
          onClick={() => onRename(skill.name)}
          className="quiet-button"
          style={{ padding: '6px 8px' }}
          aria-label={`Rename ${skill.name}`}
        >
          <Pencil size={14} aria-hidden="true" />
          Rename
        </button>
        <button
          type="button"
          onClick={() => onRemove(skill.name)}
          className="quiet-button"
          style={{ padding: '6px 8px', color: 'var(--destructive)' }}
          aria-label={`Remove ${skill.name}`}
        >
          <Trash2 size={14} aria-hidden="true" />
          Remove
        </button>
      </div>
    </article>
  )
}
