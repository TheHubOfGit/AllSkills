import { SkillCard } from './SkillCard'
import type { SkillInfo } from '../lib/types'

const APP_COLORS: Record<string, string> = {
  gemini: 'bg-blue-400/50',
  cursor: 'bg-violet-400/50',
  claude: 'bg-orange-400/50',
  codex: 'bg-cyan-400/50',
  copilot: 'bg-green-400/50',
  openclaw: 'bg-pink-400/50',
  unlinked: 'bg-gray-400/50'
}

interface SkillKanbanProps {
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
}

interface KanbanPlacement {
  skill: SkillInfo
  scopedApp?: string
}

export function SkillKanban({
  skills,
  apps,
  loading,
  masterPath,
  onLink,
  onRename,
  onRemove,
  onRemoveLink,
  onActivate,
  onRevealPath
}: SkillKanbanProps) {
  const columns: Record<string, KanbanPlacement[]> = {}
  for (const app of apps) {
    columns[app] = []
  }
  columns['unlinked'] = []

  for (const skill of skills) {
    let appearsInAnyAppColumn = false

    for (const app of apps) {
      if (skill.links[app] || skill.inactive.includes(app)) {
        columns[app].push({ skill, scopedApp: app })
        appearsInAnyAppColumn = true
      }
    }

    if (!appearsInAnyAppColumn) {
      columns['unlinked'].push({ skill })
    }
  }

  const allColumns = [...apps, 'unlinked']

  if (loading) {
    return (
      <div className="flex gap-4 overflow-x-auto pb-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="min-w-[300px] flex-shrink-0"
          >
            <div className="h-6 bg-[var(--secondary)] rounded-md w-20 mb-3" />
            <div className="bg-[var(--secondary)]/30 border border-[var(--border)] rounded-xl p-3 space-y-3 animate-pulse">
              <div className="h-28 bg-[var(--secondary)] rounded-lg" />
              <div className="h-28 bg-[var(--secondary)] rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="-mx-2 flex gap-3 overflow-x-auto px-2 pb-4">
      {allColumns.map((col) => {
        const placements = columns[col]
        const isUnlinked = col === 'unlinked'
        const count = placements.length
        const colorClass = APP_COLORS[col] || 'bg-gray-400/50'

        return (
          <div
            key={col}
            className="min-w-[300px] max-w-[320px] flex-shrink-0"
          >
            {/* Column header */}
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${colorClass}`} />
                <h3 className="text-sm font-semibold capitalize text-[var(--foreground)]">
                  {isUnlinked ? 'Unlinked' : col}
                </h3>
              </div>
              <span className="text-[11px] font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] px-2 py-0.5 rounded-md border border-[var(--border)]">
                {count}
              </span>
            </div>

            {/* Column content */}
            <div className="min-h-[250px] space-y-3 rounded-lg border border-[var(--border)] bg-[var(--secondary)]/20 p-3">
              {placements.length === 0 ? (
                <div className="text-center py-12 text-xs text-[var(--muted-foreground)]">
                  No skills
                </div>
              ) : (
                placements.map(({ skill, scopedApp }) => (
                  <SkillCard
                    key={`${col}:${skill.name}`}
                    skill={skill}
                    apps={apps}
                    masterPath={masterPath}
                    compact
                    scopedApp={scopedApp}
                    onLink={onLink}
                    onRename={onRename}
                    onRemove={onRemove}
                    onRemoveLink={onRemoveLink}
                    onActivate={onActivate}
                    onRevealPath={onRevealPath}
                  />
                ))
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
