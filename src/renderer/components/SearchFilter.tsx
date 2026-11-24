import { Columns3, List, Search, X } from 'lucide-react'
import type { SortOrder } from '../lib/skill-filters'
import type { ViewMode } from '../App'

interface SearchFilterProps {
  sortOrder: SortOrder
  onSortChange: (sort: SortOrder) => void
  searchQuery: string
  onSearchChange: (query: string) => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  resultCount: number
  totalCount: number
  hasActiveFilters: boolean
  onClearFilters: () => void
}

export function SearchFilter({
  sortOrder,
  onSortChange,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  resultCount,
  totalCount,
  hasActiveFilters,
  onClearFilters
}: SearchFilterProps) {
  return (
    <section className="library-toolbar" aria-label="Library search and display">
      <div className="library-search">
        <Search
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
        />
        <input
          id="skill-search"
          type="search"
          aria-keyshortcuts="Meta+K Control+K"
          placeholder="Search skills… (⌘/Ctrl K)"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          aria-label="Search skills"
          onKeyDown={(event) => {
            if (event.key === 'Escape') onSearchChange('')
          }}
          className="form-control search-field"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="icon-button absolute right-1 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            title="Clear search"
            aria-label="Clear search"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <select
        aria-label="Sort skills"
        value={sortOrder}
        onChange={(event) => onSortChange(event.target.value as SortOrder)}
        className="form-control toolbar-sort"
      >
        <option value="name">Name A–Z</option>
        <option value="name-desc">Name Z–A</option>
        <option value="connections">Most connections</option>
        <option value="attention">Needs attention</option>
      </select>

      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted-foreground)]">
        <span role="status" aria-live="polite" className="hidden whitespace-nowrap xl:inline">
          Showing <span className="font-medium tabular-nums text-[var(--foreground)]">{resultCount}</span> of{' '}
          <span className="font-medium tabular-nums text-[var(--foreground)]">{totalCount}</span> skills
        </span>
        <div className="view-switch" role="group" aria-label="Library view">
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            aria-pressed={viewMode === 'grid'}
          >
            <List size={14} aria-hidden="true" />
            List
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('kanban')}
            aria-pressed={viewMode === 'kanban'}
          >
            <Columns3 size={14} aria-hidden="true" />
            Board
          </button>
        </div>
        {hasActiveFilters ? (
          <button type="button" onClick={onClearFilters} className="quiet-button">
            <X size={14} aria-hidden="true" />
            Clear filters
          </button>
        ) : null}
      </div>
    </section>
  )
}
