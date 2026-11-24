import { AlertTriangle, CheckCircle2, CirclePause, FileQuestion, Link2, Package } from 'lucide-react'
import type { StatusFilter } from '../App'

interface StatsBarProps {
  total: number
  missing: number
  paused: number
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
  missing,
  paused,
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
    attention?: boolean
  }> = [
    { id: 'all', label: 'Skills', value: total, icon: Package },
    { id: 'healthy', label: 'Healthy', value: healthy, icon: CheckCircle2 },
    ...(missing > 0 ? [{ id: 'missing' as const, label: 'Missing source', value: missing, icon: FileQuestion, attention: true }] : []),
    { id: 'paused', label: 'Paused', value: paused, icon: CirclePause },
    { id: 'broken', label: 'Broken', value: broken, icon: AlertTriangle, attention: true },
    { id: 'unlinked', label: 'Unlinked', value: unlinked, icon: Link2 },
    { id: 'unmanaged', label: 'Unmanaged', value: orphans, icon: FileQuestion }
  ]

  return (
    <section className="stat-filters" aria-label="Filter by skill status" aria-busy={loading}>
      {filterStats.map((stat) => {
        const isUnmanagedEmpty = stat.id === 'unmanaged' && stat.value === 0

        return (
          <button
            key={stat.id}
            type="button"
            className="stat-filter"
            aria-pressed={activeFilter === stat.id}
            data-attention={stat.attention && stat.value > 0 ? 'true' : undefined}
            disabled={isUnmanagedEmpty}
            onClick={() => {
              if (!isUnmanagedEmpty) onFilterChange(stat.id)
            }}
          >
            <stat.icon size={14} aria-hidden="true" />
            <span>{stat.label}</span>
            <span className="stat-filter-count">{loading ? '-' : stat.value}</span>
          </button>
        )
      })}
    </section>
  )
}
