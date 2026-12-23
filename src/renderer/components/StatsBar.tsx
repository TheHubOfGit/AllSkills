import { memo } from 'react'
import type { SkillStatus, StatusFilter } from '../lib/skill-filters'

interface StatsBarProps {
  counts: Record<SkillStatus | 'all' | 'issues', number>
  loading: boolean
  activeFilter: StatusFilter
  onFilterChange: (filter: StatusFilter) => void
}

const filters = [
  ['all', 'All'], ['healthy', 'Healthy'], ['paused', 'Paused'], ['broken', 'Broken'],
  ['missing', 'Missing source'], ['unlinked', 'Unlinked'],
  ['issues', 'Needs review']
] as const

export const StatsBar = memo(function StatsBar({ counts, loading, activeFilter, onFilterChange }: StatsBarProps) {
  return (
    <section className="stat-filters" aria-label="Filter by skill status" aria-busy={loading}>
      {filters.map(([id, label]) => {
        if ((id === 'missing' || id === 'issues') && !counts[id] && activeFilter !== id) return null
        return (
          <button key={id} type="button" className="stat-filter" aria-pressed={activeFilter === id}
            data-attention={(id === 'broken' || id === 'missing') && counts[id] > 0}
            onClick={() => onFilterChange(id)}>
            {label} <span className="stat-filter-count">{loading ? '–' : counts[id]}</span>
          </button>
        )
      })}
    </section>
  )
})
