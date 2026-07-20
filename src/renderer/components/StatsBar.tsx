import { AlertTriangle, CirclePause, FileQuestion, Link2, Package } from 'lucide-react'
import type { StatusFilter } from '../App'

interface StatsBarProps {
  total: number
  healthy: number
  broken: number
  orphans: number
  unlinked: number
  loading: boolean
  activeFilter: StatusFilter
  onFilterChange: (filter: StatusFilter) => void
}

export function StatsBar({
  total,
  healthy,
  broken,
  orphans,
  unlinked,
  loading,
  activeFilter,
  onFilterChange
}: StatsBarProps) {
  const filterStats: Array<{
    id: StatusFilter
    label: string
    value: number
    icon: typeof Package
    tone: string
  }> = [
    { id: 'all', label: 'Skills', value: total, icon: Package, tone: 'text-[var(--primary)]' },
    { id: 'broken', label: 'Broken', value: broken, icon: AlertTriangle, tone: 'text-red-400' },
    { id: 'unlinked', label: 'Unlinked', value: unlinked, icon: CirclePause, tone: 'text-amber-400' },
    { id: 'unmanaged', label: 'Unmanaged', value: orphans, icon: FileQuestion, tone: 'text-amber-400' }
  ]

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--secondary)] text-[var(--primary)]">
          <Link2 size={16} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--foreground)]">Skill health</p>
          <p className="truncate text-xs text-[var(--muted-foreground)]">
            {loading ? 'Loading links...' : `${healthy} healthy links across ${total} skills`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
        {filterStats.map((stat) => {
          const isUnmanagedEmpty = stat.id === 'unmanaged' && stat.value === 0
          const isActive = activeFilter === stat.id
          const handleClick = () => {
            if (isUnmanagedEmpty) return
            onFilterChange(stat.id)
          }

          return (
            <button
              key={stat.id}
              type="button"
              onClick={handleClick}
              aria-pressed={isActive}
              disabled={isUnmanagedEmpty}
              className={`group flex min-w-0 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                isActive
                  ? 'border-[var(--primary)]/40 bg-[var(--primary)]/10'
                  : 'border-[var(--border)] bg-[var(--secondary)] hover:border-[var(--border-hover)] hover:bg-[var(--accent)]'
              } ${isUnmanagedEmpty ? 'cursor-default opacity-60 hover:border-[var(--border)] hover:bg-[var(--secondary)]' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <stat.icon size={14} className={stat.tone} />
                <span className="truncate text-xs font-medium text-[var(--muted-foreground)]">
                  {stat.label}
                </span>
              </div>
              <span className={`text-sm font-semibold tabular-nums ${stat.tone}`}>
                {loading ? '-' : stat.value}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
