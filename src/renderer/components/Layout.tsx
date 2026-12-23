import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Copy, CopyCheck, Download, FolderOpen, Gauge, GitBranch, RotateCw, Loader2, Menu, Plus, RefreshCw, Settings, Wrench
} from 'lucide-react'
import allSkillsLogo from '../assets/allskills-logo.png'
import allSkillsLogoLight from '../assets/allskills-logo-light.png'
import type { AppIconTheme } from '../lib/types'
import { ActionMenu } from './ActionMenu'

interface LayoutProps {
  children: ReactNode
  navigation: ReactNode
  title: string
  masterPath: string
  appIconTheme: AppIconTheme
  onSync: () => void
  onFix: () => void
  onImportAll: () => void
  onImport: () => void
  onTool: (tool: 'install' | 'updates' | 'duplicates' | 'cost') => void
  onOpenSettings: () => void
  onRevealHubPath: () => void
  onCopyHubPath: () => void
  busyAction: string | null
  refreshing?: boolean
  lastUpdated: Date | null
  preview: boolean
}

export function Layout({
  children, navigation, title, masterPath, appIconTheme, onSync, onFix, onImportAll, onImport, onTool,
  onOpenSettings, onRevealHubPath, onCopyHubPath, busyAction, lastUpdated, preview, refreshing
}: LayoutProps) {
  const [showNav, setShowNav] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!showNav) return
    sidebar.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus()
    const desktop = window.matchMedia('(min-width: 941px)')
    const close = () => setShowNav(false)
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [showNav])

  function dismissNav() {
    if (!showNav) return
    setShowNav(false)
    requestAnimationFrame(() => toggle.current?.focus())
  }

  return (
    <div className="workspace" onKeyDown={(event) => {
      if (event.key === 'Escape' && showNav) {
        dismissNav()
      }
    }}>
      {showNav && <div className="nav-backdrop" onClick={dismissNav} />}
      <aside ref={sidebar} id="sidebar" className="sidebar" data-open={showNav}>
        <div className="brand drag-region">
          <img src={appIconTheme === 'light' ? allSkillsLogoLight : allSkillsLogo} alt="" draggable={false} />
          AllSkills
        </div>
        <div className="sidebar-body" onClick={(event) => {
          if ((event.target as Element).closest('button')) dismissNav()
        }}>{navigation}</div>
        <div className="sidebar-footer">
          {preview && <p className="preview-note">Sample data · Read only</p>}
          <button type="button" className="nav-item" onClick={() => { dismissNav(); onOpenSettings() }} disabled={!!busyAction}>
            <Settings size={17} /> Settings
            <kbd>{shortcut},</kbd>
          </button>
          <div className="hub-location">
            <button type="button" onClick={onRevealHubPath} title={masterPath} aria-label="Reveal hub folder" disabled={!masterPath}>
              <FolderOpen size={16} /><span className="truncate">{masterPath || 'Loading hub…'}</span>
            </button>
            <button type="button" className="icon-button" onClick={onCopyHubPath} title="Copy hub path" aria-label="Copy hub path" disabled={!masterPath}>
              <Copy size={14} />
            </button>
          </div>
        </div>
      </aside>
      <main className="workspace-main" inert={showNav}>
        <header className="workspace-header drag-region">
          <button type="button" id="nav-toggle" ref={toggle} aria-label="Library navigation" className="no-drag icon-button"
            aria-controls="sidebar" aria-expanded={showNav} onClick={() => setShowNav(!showNav)}><Menu size={19} /></button>
          <h1 className="truncate" title={title}>{title}</h1>
          {preview && <span className="compact-preview">Read-only preview</span>}
          <fieldset disabled={!!busyAction} className="workspace-actions no-drag">
            <button type="button" className="secondary-button" onClick={onSync} aria-label="Check links"
              title={lastUpdated ? `Check links. Last updated ${lastUpdated.toLocaleTimeString()}` : 'Check links'}>
              <RefreshCw size={15} className={refreshing || busyAction === 'sync' ? 'animate-spin' : ''} />
              <span>Check links</span>
            </button>
            <button type="button" className="primary-button" onClick={onImport} aria-label="Import skill">
              {busyAction === 'import' ? <Loader2 size={16} className="animate-spin" /> : <Plus size={17} />}
              <span>Import skill</span>
            </button>
            <ActionMenu label="Library actions">
              <button type="button" onClick={() => onTool('install')}><GitBranch size={15} />Install from GitHub</button>
              <button type="button" onClick={() => onTool('updates')}><RotateCw size={15} />GitHub updates</button>
              <button type="button" onClick={() => onTool('duplicates')}><CopyCheck size={15} />Find duplicates</button>
              <button type="button" onClick={() => onTool('cost')}><Gauge size={15} />Context cost</button>
              <hr />
              <button type="button" onClick={onFix}><Wrench size={15} />Repair broken links</button>
              <button type="button" onClick={onImportAll}><Download size={15} />Import unmanaged from all apps</button>
            </ActionMenu>
          </fieldset>
        </header>
        {busyAction && <p role="status" className="busy-note"><Loader2 size={14} className="animate-spin" />
          {busyAction === 'fix' ? 'Repairing links…' : busyAction === 'sync' ? 'Checking links…' : busyAction === 'importAll' ? 'Importing skills…' : 'Saving changes…'}
        </p>}
        {children}
      </main>
    </div>
  )
}

export const shortcut = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent) ? '⌘' : 'Ctrl '
