import type { AppStatus } from '../lib/types'

interface AppToggleBarProps {
  apps: string[]
  appStatus: Record<string, AppStatus> | null
  onToggle: (app: string, enabled: boolean) => void
}

export function AppToggleBar({ apps, appStatus, onToggle }: AppToggleBarProps) {
  if (!appStatus) return null

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-[var(--foreground)]">App activation</h2>
          <p className="text-xs text-[var(--muted-foreground)]">
            Pause or resume all managed links for an app.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {apps.map((app) => {
          const status = appStatus[app]
          const isActive = status && !status.excluded
          const total = status ? status.active + status.inactive : 0
          const hasAny = total > 0

          return (
            <label
              key={app}
              className={`flex h-9 items-center gap-2 rounded-lg border px-2.5 transition-colors ${
                isActive
                  ? 'border-[var(--primary)]/30 bg-[var(--primary)]/10'
                  : 'border-[var(--border)] bg-[var(--secondary)] hover:bg-[var(--accent)]'
              } ${!hasAny ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}
              title={!hasAny ? 'No managed links for this app' : undefined}
            >
              <span className="relative inline-flex">
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={Boolean(isActive)}
                  aria-label={`${app} link activation`}
                  checked={Boolean(isActive)}
                  onChange={(e) => onToggle(app, e.target.checked)}
                  disabled={!hasAny}
                  className="peer sr-only"
                />
                <span className="h-[18px] w-8 rounded-full bg-[var(--muted)] transition-colors peer-checked:bg-[var(--primary)]/75" />
                <span className="absolute left-[2px] top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-[14px]" />
              </span>
              <span className="text-sm font-medium capitalize text-[var(--foreground)]">
                {app}
              </span>
              {hasAny ? (
                <span className="text-[11px] tabular-nums text-[var(--muted-foreground)]">
                  {status.active}/{total}
                </span>
              ) : null}
            </label>
          )
        })}
      </div>
    </section>
  )
}
