import { Plus, Settings2 } from 'lucide-react'
import type { AppDefinition, AppStatus } from '../lib/types'
import { AppIcon } from './AppIcon'

interface AppToggleBarProps {
  apps: AppDefinition[]
  appStatus: Record<string, AppStatus> | null
  selectedApp: string | null
  totalSkills: number
  discoveredCounts?: Record<string, number>
  onSelect: (app: string | null) => void
  onToggle: (app: string, enabled: boolean) => void
  onOpenSettings: () => void
}

export function AppToggleBar({
  apps,
  appStatus,
  selectedApp,
  totalSkills,
  discoveredCounts = {},
  onSelect,
  onToggle,
  onOpenSettings
}: AppToggleBarProps) {
  return (
    <aside
      aria-label="Filter by app"
      className="flex max-h-[calc(100dvh-7rem-var(--window-top-offset))] w-full shrink-0 flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--surface-toolbar)] lg:sticky lg:top-[calc(5.5rem+var(--window-top-offset))] lg:w-56"
    >
      <div className="border-b border-[var(--border-subtle)] p-2">
        <button
          type="button"
          aria-pressed={selectedApp === null}
          onClick={() => onSelect(null)}
          className={`flex h-10 w-full items-center justify-between rounded-[var(--radius-control)] border px-3 text-[13px] font-semibold transition-colors ${
            selectedApp === null
              ? 'border-[var(--selected-border)] bg-[var(--selected)] text-[var(--primary)]'
              : 'border-transparent text-[var(--foreground)] hover:bg-[var(--secondary)]'
          }`}
        >
          <span>All apps</span>
          <span className="font-medium tabular-nums text-[var(--muted-foreground)]">{totalSkills}</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-wrap gap-1 overflow-y-auto p-2 lg:block lg:flex-1 lg:space-y-1">
        {apps.map((app) => {
          const status = appStatus?.[app.id]
          const total = (status?.active || 0) + (status?.inactive || 0)
          const discovered = discoveredCounts[app.id] || 0
          const hasAny = total > 0
          const isActive = hasAny && Boolean(status && !status.excluded)

          return (
            <div
              key={app.id}
              className={`group flex min-h-11 w-44 items-center rounded-[var(--radius-control)] px-2 transition-colors lg:w-auto ${
                selectedApp === app.id
                  ? 'bg-[var(--selected)] text-[var(--foreground)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--secondary)] hover:text-[var(--foreground)]'
              }`}
            >
              <button
                type="button"
                aria-pressed={selectedApp === app.id}
                onClick={() => onSelect(selectedApp === app.id ? null : app.id)}
                className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                title={`${app.label}: ${total} managed, ${discovered} installed outside the hub`}
              >
                <AppIcon appId={app.id} label={app.label} size={16} />
                <span className="truncate text-[13px] font-medium">{app.label}</span>
                <span className="ml-auto shrink-0 whitespace-nowrap text-xs tabular-nums text-[var(--muted-foreground)]">
                  {total}{discovered > 0 && <span> +{discovered}</span>}
                </span>
              </button>
              <label
                className={`ml-2 inline-flex shrink-0 ${hasAny ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                title={hasAny ? `${isActive ? 'Pause' : 'Resume'} ${app.label} links` : 'No managed links'}
              >
                <input
                  type="checkbox"
                  role="switch"
                  checked={isActive}
                  disabled={!hasAny}
                  onChange={(event) => onToggle(app.id, event.target.checked)}
                  className="peer sr-only"
                  aria-label={`${app.label} link activation`}
                />
                <span className="relative h-[18px] w-8 rounded-full border border-[var(--input-border)] bg-[var(--muted)] transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-3 after:w-3 after:rounded-full after:bg-[var(--foreground)] after:transition-transform peer-checked:border-[var(--primary)] peer-checked:bg-[var(--primary)] peer-checked:after:translate-x-3.5 peer-checked:after:bg-[var(--primary-foreground)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)] peer-disabled:opacity-50" />
              </label>
            </div>
          )
        })}

        {apps.length === 0 ? (
          <p className="px-3 py-7 text-center text-[13px] leading-5 text-[var(--muted-foreground)]">
            No apps are visible.
          </p>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenSettings}
        className="flex min-h-11 items-center gap-2 border-t border-[var(--border-subtle)] px-4 py-2 text-[13px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--secondary)] hover:text-[var(--foreground)]"
      >
        {apps.some((app) => app.source === 'custom') ? <Settings2 size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
        Manage apps
      </button>
    </aside>
  )
}
