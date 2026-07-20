import type { ReactNode } from 'react'
import {
  Columns3,
  Copy,
  Download,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Wrench
} from 'lucide-react'
import type { ViewMode } from '../App'
import allSkillsLogo from '../assets/allskills-logo.png'

interface LayoutProps {
  children: ReactNode
  masterPath: string
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  onSync: () => void
  onFix: () => void
  onImportAll: () => void
  onImport: () => void
  onOpenSettings: () => void
  onRevealHubPath: () => void
  onCopyHubPath: () => void
  busyAction: string | null
  refreshing?: boolean
}

export function Layout({
  children,
  masterPath,
  viewMode,
  onViewModeChange,
  onSync,
  onFix,
  onImportAll,
  onImport,
  onOpenSettings,
  onRevealHubPath,
  onCopyHubPath,
  busyAction,
  refreshing = false
}: LayoutProps) {
  const actionButton =
    'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--secondary)] px-3 text-sm font-medium text-[var(--foreground)] transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60'
  const iconButton =
    'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)] transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60'

  const renderActionIcon = (action: string, fallback: ReactNode) =>
    busyAction === action ? <Loader2 size={15} className="animate-spin" /> : fallback

  return (
    <div className="relative min-h-screen">
      <header className="drag-region sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--background)]/90 backdrop-blur-md">
        <div
          className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 pb-3 pt-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:px-6"
          style={{ paddingTop: 'calc(0.75rem + var(--window-top-offset))' }}
        >
          <div className="no-drag flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/30 bg-white/80 shadow-sm">
              <img
                src={allSkillsLogo}
                alt="AllSkills logo"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--foreground)]">
                  AllSkills
                </h1>
                <span className="rounded-md border border-[var(--border)] bg-[var(--secondary)] px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                  Hub
                </span>
              </div>
              <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                <span className="block truncate font-mono text-xs text-[var(--muted-foreground)]">
                  {masterPath || 'Loading hub path...'}
                </span>
                {refreshing ? (
                  <Loader2
                    size={12}
                    className="shrink-0 animate-spin text-[var(--muted-foreground)]"
                    aria-label="Refreshing"
                  />
                ) : null}
                <button
                  onClick={onRevealHubPath}
                  className="text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] disabled:opacity-50"
                  title="Reveal hub folder"
                  aria-label="Reveal hub folder"
                  disabled={!masterPath}
                >
                  <FolderOpen size={13} />
                </button>
                <button
                  onClick={onCopyHubPath}
                  className="text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] disabled:opacity-50"
                  title="Copy hub path"
                  aria-label="Copy hub path"
                  disabled={!masterPath}
                >
                  <Copy size={13} />
                </button>
              </div>
            </div>
          </div>

          <div className="no-drag flex flex-wrap items-center gap-2 lg:justify-end">
            <div className="flex shrink-0 items-center rounded-lg border border-[var(--border)] bg-[var(--secondary)] p-1">
              <button
                onClick={() => onViewModeChange('grid')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
                title="List view"
              >
                <LayoutGrid size={15} />
                List
              </button>
              <button
                onClick={() => onViewModeChange('kanban')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  viewMode === 'kanban'
                    ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
                title="Board view"
              >
                <Columns3 size={15} />
                Board
              </button>
            </div>

            <button
              onClick={onSync}
              disabled={Boolean(busyAction)}
              className={iconButton}
              title="Sync"
              aria-label="Sync"
            >
              {renderActionIcon('sync', <RefreshCw size={16} />)}
            </button>
            <button
              onClick={onFix}
              disabled={Boolean(busyAction)}
              className={actionButton}
              title="Repair broken links"
            >
              {renderActionIcon('fix', <Wrench size={15} />)}
              Repair
            </button>
            <button
              onClick={onImportAll}
              disabled={Boolean(busyAction)}
              className={actionButton}
              title="Import unmanaged skills from all apps"
            >
              {renderActionIcon('importAll', <Download size={15} />)}
              Import unmanaged
            </button>
            <button
              onClick={onOpenSettings}
              disabled={Boolean(busyAction)}
              className={iconButton}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={16} />
            </button>
            <button
              onClick={onImport}
              disabled={Boolean(busyAction)}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-3.5 text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {renderActionIcon('import', <Plus size={16} />)}
              Import…
            </button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-[1440px] space-y-4 px-4 py-4 sm:px-5 sm:py-5 lg:px-6">
        {children}
      </main>
    </div>
  )
}
