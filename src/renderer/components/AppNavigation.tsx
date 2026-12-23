import { memo } from 'react'
import { FolderOpen, Layers, SlidersHorizontal } from 'lucide-react'
import type { AppDefinition, AppStatus } from '../lib/types'
import { AppIcon } from './AppIcon'

interface AppNavigationProps {
  apps: AppDefinition[]
  appStatus: Record<string, AppStatus> | null
  selectedApp: string | null
  totalSkills: number
  outside: boolean
  outsideCount: number
  discoveredCounts: Record<string, number>
  onSelect: (app: string | null, outside?: boolean) => void
  onOpenSettings: () => void
}

export const AppNavigation = memo(function AppNavigation({
  apps, appStatus, selectedApp, totalSkills, outside, outsideCount, discoveredCounts, onSelect, onOpenSettings
}: AppNavigationProps) {
  return (
    <nav className="library-nav" aria-label="Skill library">
      <h2 className="nav-label">Library</h2>
      <button type="button" className="nav-item" aria-pressed={!selectedApp && !outside} onClick={() => onSelect(null)}>
        <Layers size={17} /> All skills <span className="nav-count">{totalSkills + outsideCount}</span>
      </button>
      <button type="button" className="nav-item" aria-pressed={outside} onClick={() => onSelect(null, true)}>
        <FolderOpen size={17} /> Outside hub <span className="nav-count">{outsideCount}</span>
      </button>
      <div className="app-heading">
        <h2 className="nav-label">Apps</h2>
        <button type="button" className="icon-button" onClick={onOpenSettings} title="Manage apps" aria-label="Manage apps">
          <SlidersHorizontal size={15} />
        </button>
      </div>
      <div className="app-nav">
        {apps.map(({ id, label }) => {
          const status = appStatus?.[id]
          const managed = (status?.active || 0) + (status?.inactive || 0)
          const discovered = discoveredCounts[id] || 0
          return (
            <button type="button" key={id} aria-pressed={selectedApp === id}
              onClick={() => onSelect(selectedApp === id ? null : id)}
              className="nav-item" title={label + ' · ' + managed + ' managed, ' + discovered + ' outside the hub'}>
              <AppIcon appId={id} label={label} size={20} />
              <span className="truncate">{label}</span>
              <span className="nav-count">{managed + discovered}</span>
            </button>
          )
        })}
        {!apps.length && <button type="button" className="nav-item" onClick={onOpenSettings}>Show apps</button>}
      </div>
    </nav>
  )
})
