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

interface SkillCardProps {
  skill: SkillInfo
  apps: string[]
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
  skill,
  apps,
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
  const linkedCount = Object.keys(skill.links).length
  const totalConnections = linkedCount + skill.inactive.length
  const healthyCount = Object.values(skill.links).filter((l) => l.healthy).length
  const brokenCount = linkedCount - healthyCount
  const allHealthy = healthyCount === linkedCount && linkedCount > 0
  const visibleApps = scopedApp ? apps.filter((app) => app === scopedApp) : apps
  const skillPath = resolveSkillPath(skill, masterPath)

  const railClass =
    brokenCount > 0
      ? 'bg-red-500'
      : allHealthy
        ? 'bg-emerald-500'
        : linkedCount === 0 && skill.inactive.length > 0
          ? 'bg-amber-500'
          : 'bg-[var(--primary)]'

  return (
    <div className="group relative overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--card-hover)]">
      {/* Status accent rail */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${railClass}`} />

      <div className="p-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`flex-shrink-0 w-7 h-7 rounded-lg flex items-center justify-center ${allHealthy ? 'bg-emerald-500/10 text-emerald-400' : 'bg-[var(--primary)]/10 text-[var(--primary)]'}`}>
              {skill.type === 'file' ? <FileText size={14} /> : <Folder size={14} />}
            </div>
            <span className="font-semibold text-[13px] text-[var(--foreground)] truncate">
              {skill.name}
            </span>
            {onRevealPath ? (
              <button
                onClick={() => onRevealPath(skillPath)}
                className="shrink-0 text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
                title="Reveal skill in hub"
                aria-label={`Reveal ${skill.name} in hub`}
              >
                <FolderOpen size={12} />
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            {totalConnections > 0 && (
              <span className="text-[11px] text-[var(--muted-foreground)] tabular-nums bg-[var(--secondary)] px-1.5 py-0.5 rounded">
                {linkedCount}/{totalConnections}
              </span>
            )}
          </div>
        </div>

        {skill.description && (
          <p
            className="mb-3 text-[11px] leading-snug text-[var(--muted-foreground)] overflow-hidden"
            style={{
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 2
            }}
            title={skill.description}
          >
            {skill.description}
          </p>
        )}

        {/* App badges */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {visibleApps.map((app) => {
            const link = skill.links[app]
            const isInactive = skill.inactive.includes(app)

            if (isInactive) {
              return (
                <span
                  key={app}
                  className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-dashed border-[var(--border)] text-[var(--muted-foreground)] bg-[var(--secondary)]/50 transition-colors hover:border-[var(--border-hover)]"
                >
                  <span>{app}</span>
                  <button
                    onClick={() => onActivate(skill.name, app)}
                    className="hover:text-emerald-400 transition-colors ml-0.5"
                    title="Resume link"
                    aria-label={`Resume ${app} link`}
                  >
                    <RotateCcw size={10} />
                  </button>
                </span>
              )
            }

            if (!link) {
              if (compact) return null
              return (
                <span
                  key={app}
                  className="inline-flex items-center text-[11px] px-2 py-1 rounded-md text-[var(--muted-foreground)]/50"
                >
                  {app}
                </span>
              )
            }

            return (
              <span
                key={app}
                className={`inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border transition-colors ${
                  link.healthy
                    ? 'bg-emerald-500/[0.08] text-emerald-400 border-emerald-500/20'
                    : 'bg-red-500/[0.08] text-red-400 border-red-500/20'
                }`}
              >
                {link.healthy ? (
                  <CheckCircle2 size={11} aria-hidden="true" />
                ) : (
                  <AlertCircle size={11} aria-hidden="true" />
                )}
                {app}
                <button
                  onClick={() => onRemoveLink(skill.name, app)}
                  className="ml-0.5 transition-colors hover:text-amber-300"
                  title="Pause link"
                  aria-label={`Pause ${app} link`}
                >
                  <CirclePause size={10} />
                </button>
              </span>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onLink(skill.name)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--primary)]/10 transition-all duration-150"
          >
            <Link2 size={11} />
            Link
          </button>
          <button
            onClick={() => onRename(skill.name)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] transition-all duration-150"
          >
            <Pencil size={11} />
            Rename
          </button>
          <button
            onClick={() => onRemove(skill.name)}
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-red-400 hover:bg-red-500/10 transition-all duration-150"
          >
            <Trash2 size={11} />
            Remove
          </button>
        </div>
      </div>
    </div>
  )
}
