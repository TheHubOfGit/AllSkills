import { memo, useMemo, useState } from 'react'
import { Unlink } from 'lucide-react'
import { AppIcon } from './AppIcon'
import { SkillCard } from './SkillCard'
import type { SkillInfo } from '../lib/types'

interface SkillKanbanProps {
  onInspect: (skill: string) => void
  skills: SkillInfo[]
  apps: string[]
  appLabels?: Record<string, string>
  loading: boolean
  selectedApp: string | null
  onLink: (skill: string) => void
  onRename: (skill: string) => void
  onRemove: (skill: string) => void
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
  onRevealPath: (path: string) => void
  onToggleFavorite: (skill: SkillInfo) => void
}

interface KanbanPlacement {
  skill: SkillInfo
  scopedApp?: string
}

export const SkillKanban = memo(function SkillKanban({
  onInspect,
  skills,
  apps,
  appLabels = {},
  loading,
  selectedApp,
  onLink,
  onRename,
  onRemove,
  onRemoveLink,
  onActivate,
  onRevealPath,
  onToggleFavorite
}: SkillKanbanProps) {
  const [limits, setLimits] = useState<Record<string, number>>({})
  const { columns, allColumns } = useMemo(() => {
    const grouped: Record<string, KanbanPlacement[]> = {}
    for (const app of apps) {
      grouped[app] = []
    }
    grouped['unlinked'] = []

    for (const skill of skills) {
      let appearsInAnyAppColumn = false

      for (const app of apps) {
        if (skill.links[app] || skill.inactive.includes(app)) {
          grouped[app].push({ skill, scopedApp: app })
          appearsInAnyAppColumn = true
        }
      }

      if (!appearsInAnyAppColumn) {
        grouped['unlinked'].push({ skill })
      }
    }

    const ordered = (selectedApp ? [selectedApp] : [...apps, 'unlinked']).filter((col) => grouped[col]?.length)
    return { columns: grouped, allColumns: ordered }
  }, [skills, apps, selectedApp])

  if (loading) {
    return (
      <div
        className="flex min-w-0 gap-4 overflow-x-auto px-1 pb-4 pt-1"
        role="region"
        aria-label="Loading skill board"
        aria-busy="true"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="w-[320px] min-w-[300px] shrink-0 animate-pulse" aria-hidden="true">
            <div className="mb-3 flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-1 pb-3">
              <span className="h-[26px] w-[26px] rounded-[7px] bg-[var(--secondary)]" />
              <span className="h-4 w-24 rounded bg-[var(--secondary)]" />
            </div>
            <div className="space-y-3">
              <div className="h-56 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--card)]" />
              <div className="h-56 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--card)]" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div
      className="skill-board"
      tabIndex={0}
      role="region"
      aria-label="Skills grouped by app"
    >
      {allColumns.map((col) => {
        const placements = columns[col]
        const isUnlinked = col === 'unlinked'
        const count = placements.length
        const label = isUnlinked ? 'Unlinked' : appLabels[col] || col

        return (
          <section key={col} className="board-column" aria-label={`${label} skills`}>
            <div className="mb-3 flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-1 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {isUnlinked ? (
                  <span
                    className="app-icon-frame"
                    style={{ width: 26, height: 26, color: 'var(--muted-foreground)' }}
                    aria-hidden="true"
                  >
                    <Unlink size={18} />
                  </span>
                ) : <AppIcon appId={col} label={label} size={18} />}
                <h3 className="min-w-0 truncate text-sm font-semibold capitalize text-[var(--foreground)]" title={label}>
                  {label}
                </h3>
              </div>
              <span className="shrink-0 text-xs tabular-nums text-[var(--muted-foreground)]">
                {count}<span className="sr-only"> skills</span>
              </span>
            </div>

            <div className="min-h-[250px] space-y-3">
              {placements.slice(0, limits[col] || 30).map(({ skill, scopedApp }) => (
                <SkillCard
                  key={`${col}:${skill.name}`}
                  onInspect={onInspect}
                  skill={skill}
                  scopedApp={scopedApp}
                  onLink={onLink}
                  onRename={onRename}
                  onRemove={onRemove}
                  onRemoveLink={onRemoveLink}
                  onActivate={onActivate}
                  onRevealPath={onRevealPath}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
              {placements.length > (limits[col] || 30) && (
                <button
                  type="button"
                  className="secondary-button w-full"
                  onClick={() => setLimits((current) => ({ ...current, [col]: (current[col] || 30) + 30 }))}
                >
                  Show more skills
                </button>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
})
