import { memo } from 'react'
import { CirclePause, FolderOpen, Layers, Plus, SlidersHorizontal, Star, Tag, Trash2, UserRound, Pin, Undo2 } from 'lucide-react'
import type { AppDefinition, AppStatus, LibraryState } from '../lib/types'
import { AppIcon } from './AppIcon'
import { ALWAYS_ON, FAVORITE } from '../lib/library'
import { tagLabel } from './TagEditor'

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
  library: LibraryState
  tags: Array<[string, number]>
  selectedTag: string | null
  onSelectTag: (tag: string | null) => void
  onNewTag: () => void
  onOpenTrash: () => void
  onOpenProfile: (id: string | null) => void
  onPauseAll: () => void
  onSwitchBack: () => void
}

export const AppNavigation = memo(function AppNavigation({
  apps, appStatus, selectedApp, totalSkills, outside, outsideCount, discoveredCounts, onSelect, onOpenSettings,
  library, tags, selectedTag, onSelectTag, onNewTag, onOpenTrash, onOpenProfile, onPauseAll, onSwitchBack
}: AppNavigationProps) {
  return (
    <nav className="library-nav" aria-label="Skill library">
      <h2 className="nav-label">Library</h2>
      <button type="button" className="nav-item" aria-pressed={!selectedApp && !outside && !selectedTag} onClick={() => onSelect(null)}>
        <Layers size={17} /> All skills <span className="nav-count">{totalSkills + outsideCount}</span>
      </button>
      <button type="button" className="nav-item" aria-pressed={outside} onClick={() => onSelect(null, true)}>
        <FolderOpen size={17} /> Outside hub <span className="nav-count">{outsideCount}</span>
      </button>
      <button type="button" className="nav-item" onClick={onOpenTrash}>
        <Trash2 size={17} /> Trash {library.trashCount > 0 && <span className="nav-count">{library.trashCount}</span>}
      </button>
      <div className="app-heading">
        <h2 className="nav-label">Profiles</h2>
        <button type="button" className="icon-button" onClick={() => onOpenProfile(null)} title="New profile" aria-label="New profile"><Plus size={15} /></button>
      </div>
      {library.profiles.map((profile) => {
        const active = profile.id === library.activeProfile
        return (
          <button key={profile.id} type="button" className="nav-item" onClick={() => onOpenProfile(profile.id)} aria-current={active || undefined}>
            <UserRound size={17} /><span className="truncate">{profile.name}</span>
            {active && <span className="nav-count">{library.modified ? 'Modified' : 'On'}</span>}
          </button>
        )
      })}
      {!library.profiles.length && <button type="button" className="nav-item" onClick={() => onOpenProfile(null)}><UserRound size={17} /> Create a profile</button>}
      {library.previous && <button type="button" className="nav-item" onClick={onSwitchBack}><Undo2 size={17} /><span className="truncate">{library.previous.name ? `Back to ${library.previous.name}` : 'Switch back'}</span></button>}
      <button type="button" className="nav-item" onClick={onPauseAll}><CirclePause size={17} /> Pause all skills</button>
      <div className="app-heading">
        <h2 className="nav-label">Tags</h2>
        <button type="button" className="icon-button" onClick={onNewTag} title="New tag" aria-label="New tag"><Plus size={15} /></button>
      </div>
      {tags.map(([tag, count]) => {
        const Icon = tag === FAVORITE ? Star : tag === ALWAYS_ON ? Pin : Tag
        return <button key={tag} type="button" className="nav-item" aria-pressed={selectedTag === tag} onClick={() => onSelectTag(selectedTag === tag ? null : tag)}>
          <Icon size={17} /><span className="truncate">{tagLabel(tag)}</span><span className="nav-count">{count}</span></button>
      })}
      {!tags.length && <button type="button" className="nav-item" onClick={onNewTag}><Tag size={17} /> Add a tag</button>}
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
