import type { ReactNode } from 'react'
import {
  Copy,
  Download,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Wrench
} from 'lucide-react'
import allSkillsLogo from '../assets/allskills-logo.png'
import allSkillsLogoLight from '../assets/allskills-logo-light.png'
import type { AppIconTheme } from '../lib/types'

interface LayoutProps {
  children: ReactNode
  masterPath: string
  appIconTheme: AppIconTheme
  onSync: () => void
  onFix: () => void
  onImportAll: () => void
  onImport: () => void
  onOpenSettings: () => void
  onRevealHubPath: () => void
  onCopyHubPath: () => void
  busyAction: string | null
  refreshing?: boolean
  lastUpdated: Date | null
  preview: boolean
}

export function Layout({
  children,
  masterPath,
  appIconTheme,
  onSync,
  onFix,
  onImportAll,
  onImport,
  onOpenSettings,
  onRevealHubPath,
  onCopyHubPath,
  busyAction,
  lastUpdated,
  preview,
  refreshing = false
}: LayoutProps) {
  const headerIconStyle = { width: 'var(--control-height)', padding: 0 }
  const pathIconStyle = { width: 24, height: 24 }
  const renderActionIcon = (action: string, fallback: ReactNode) =>
    busyAction === action ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : fallback

  return (
    <div className="relative min-h-screen">
      <header className="drag-region sticky top-0 z-[var(--z-navigation)] border-b border-[var(--border-subtle)] bg-[var(--background)]">
        <div
          className="mx-auto flex max-w-[1600px] flex-col gap-3 px-3 pb-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-6"
          style={{ paddingTop: 'calc(0.75rem + var(--window-top-offset))' }}
        >
          <div className="no-drag flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--card)]">
              <img
                src={appIconTheme === 'light' ? allSkillsLogoLight : allSkillsLogo}
                alt="AllSkills logo"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--foreground)]">
                AllSkills
              </h1>
              <div className="mt-0.5 flex min-w-0 items-center gap-1">
                <span className="block truncate font-mono text-xs text-[var(--muted-foreground)]" title={masterPath}>
                  {masterPath || 'Loading hub path...'}
                </span>
                {refreshing ? (
                  <Loader2
                    size={12}
                    className="ml-1 shrink-0 animate-spin text-[var(--muted-foreground)]"
                    aria-label="Refreshing"
                  />
                ) : null}
                <button
                  type="button"
                  onClick={onRevealHubPath}
                  className="icon-button text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  style={pathIconStyle}
                  title="Reveal hub folder"
                  aria-label="Reveal hub folder"
                  disabled={!masterPath}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onCopyHubPath}
                  className="icon-button text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  style={pathIconStyle}
                  title="Copy hub path"
                  aria-label="Copy hub path"
                  disabled={!masterPath}
                >
                  <Copy size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="no-drag flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
            <button
              type="button"
              onClick={onSync}
              disabled={Boolean(busyAction)}
              className="secondary-button"
              style={headerIconStyle}
              title={lastUpdated ? `Check links. Last updated ${lastUpdated.toLocaleTimeString()}` : 'Check links'}
              aria-label="Check links"
            >
              {renderActionIcon('sync', <RefreshCw size={16} aria-hidden="true" />)}
            </button>
            <button
              type="button"
              onClick={onFix}
              disabled={Boolean(busyAction)}
              className="secondary-button"
              title="Repair broken links"
            >
              {renderActionIcon('fix', <Wrench size={16} aria-hidden="true" />)}
              Repair
            </button>
            <button
              type="button"
              onClick={onImportAll}
              disabled={Boolean(busyAction)}
              className="secondary-button"
              title="Import unmanaged skills from all apps"
            >
              {renderActionIcon('importAll', <Download size={16} aria-hidden="true" />)}
              Import unmanaged
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              disabled={Boolean(busyAction)}
              className="secondary-button"
              style={headerIconStyle}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onImport}
              disabled={Boolean(busyAction)}
              className="primary-button"
            >
              {renderActionIcon('import', <Plus size={16} aria-hidden="true" />)}
              Import skill
            </button>
          </div>
        </div>
      </header>

      {preview && (
        <p className="border-b border-[var(--border-subtle)] bg-[var(--surface-toolbar)] px-4 py-2 text-center text-xs leading-5 text-[var(--muted-foreground)]">
          Browser preview · Sample skills · File operations are available in the desktop app
        </p>
      )}
      <main className="relative mx-auto max-w-[1600px] space-y-4 px-3 py-5 sm:px-6">
        {children}
      </main>
    </div>
  )
}
