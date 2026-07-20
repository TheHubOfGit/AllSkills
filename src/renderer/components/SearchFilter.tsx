import { Search, X } from 'lucide-react'

interface SearchFilterProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  filterApp: string | null
  onFilterAppChange: (app: string | null) => void
  apps: string[]
  resultCount: number
  totalCount: number
  hasActiveFilters: boolean
  onClearFilters: () => void
}

export function SearchFilter({
  searchQuery,
  onSearchChange,
  filterApp,
  onFilterAppChange,
  apps,
  resultCount,
  totalCount,
  hasActiveFilters,
  onClearFilters
}: SearchFilterProps) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
          />
          <input
            type="text"
            placeholder="Search skills, descriptions, paths, or apps"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search skills"
            className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--input)] pl-10 pr-9 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--ring)]/20"
          />
          {searchQuery ? (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              title="Clear search"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <button
            onClick={() => onFilterAppChange(null)}
            className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors ${
              filterApp === null
                ? 'border-[var(--primary)]/35 bg-[var(--primary)]/10 text-[var(--primary)]'
                : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)] hover:border-[var(--border-hover)] hover:text-[var(--foreground)]'
            }`}
          >
            All apps
          </button>
          {apps.map((app) => (
            <button
              key={app}
              onClick={() => onFilterAppChange(filterApp === app ? null : app)}
              className={`h-8 rounded-lg border px-3 text-xs font-medium capitalize transition-colors ${
                filterApp === app
                  ? 'border-[var(--primary)]/35 bg-[var(--primary)]/10 text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)] hover:border-[var(--border-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              {app}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 text-xs text-[var(--muted-foreground)] sm:flex-row sm:items-center sm:justify-between">
        <span>
          Showing <span className="font-medium text-[var(--foreground)]">{resultCount}</span> of{' '}
          <span className="font-medium text-[var(--foreground)]">{totalCount}</span> skills
        </span>
        {hasActiveFilters ? (
          <button
            onClick={onClearFilters}
            className="inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1 font-medium text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/10 sm:self-auto"
          >
            <X size={13} />
            Clear filters
          </button>
        ) : null}
      </div>
    </section>
  )
}
