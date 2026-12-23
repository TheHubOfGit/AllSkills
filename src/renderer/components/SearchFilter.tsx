import { ArrowDownUp, ChevronDown, Columns3, List, Search, X } from 'lucide-react'
import type { SortOrder } from '../lib/skill-filters'
import type { ViewMode } from '../App'
import { shortcut } from './Layout'

interface SearchFilterProps {
  sortOrder: SortOrder
  onSortChange: (sort: SortOrder) => void
  searchQuery: string
  onSearchChange: (query: string) => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  resultCount: number
  outside: boolean
}

export function SearchFilter({
  sortOrder, onSortChange, searchQuery, onSearchChange, viewMode, onViewModeChange, resultCount, outside
}: SearchFilterProps) {
  return (
    <section className="library-toolbar" aria-label="Library search and display">
      <div className="library-search">
        <Search size={16} aria-hidden="true" />
        <input id="skill-search" type="search" aria-keyshortcuts="Meta+K Control+K"
          placeholder="Search skills…" value={searchQuery} onChange={(event) => onSearchChange(event.target.value)}
          aria-label="Search skills" onKeyDown={(event) => {
            if (event.key === 'Escape') onSearchChange('')
          }} className="form-control search-field" />
        {searchQuery ? (
          <button type="button" onClick={() => {
            onSearchChange('')
            document.getElementById('skill-search')?.focus()
          }} className="icon-button" title="Clear search" aria-label="Clear search"><X size={14} /></button>
        ) : <kbd>{shortcut}K</kbd>}
      </div>
      <span role="status" className="sr-only">{resultCount} results</span>
      <label className="toolbar-sort">
        <ArrowDownUp size={14} aria-hidden="true" />
        <select aria-label="Sort skills" value={sortOrder}
          onChange={(event) => onSortChange(event.target.value as SortOrder)} className="form-control">
          <option value="name">Name A–Z</option>
          <option value="name-desc">Name Z–A</option>
          {!outside && <option value="connections">Most connections</option>}
          {!outside && <option value="attention">Needs attention</option>}
          <option value="cost">Context cost</option>
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </label>
      {!outside && (
        <div className="view-switch" role="group" aria-label="Library view">
          <button type="button" title="List" aria-label="List" onClick={() => onViewModeChange('grid')} aria-pressed={viewMode === 'grid'}>
            <List size={17} />
          </button>
          <button type="button" title="Board" aria-label="Board" onClick={() => onViewModeChange('kanban')} aria-pressed={viewMode === 'kanban'}>
            <Columns3 size={16} />
          </button>
        </div>
      )}
    </section>
  )
}
