import { memo } from 'react'
import { CirclePause, Play } from 'lucide-react'
import type { SkillInfo } from '../lib/types'
import { SkillActions, type SkillActionProps } from './SkillActions'

interface SkillCardProps extends SkillActionProps {
  skill: SkillInfo
  scopedApp?: string
  onInspect: (skill: string) => void
  onRemoveLink: (skill: string, app: string) => void
  onActivate: (skill: string, app: string) => void
}

export const SkillCard = memo(function SkillCard(props: SkillCardProps) {
  const { skill, scopedApp, onInspect, onLink, onActivate, onRemoveLink } = props
  const paused = scopedApp && skill.inactive.includes(scopedApp)
  const status = skill.sourceMissing ? 'missing' : !scopedApp ? 'unlinked' : paused ? 'paused'
    : skill.links[scopedApp]?.healthy ? 'healthy' : 'broken'

  return (
    <article className="board-skill">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onInspect(skill.name)} title={skill.name}
          className="min-w-0 flex-1 truncate text-left font-semibold hover:text-[var(--primary)]">
          {skill.name}
        </button>
        <SkillActions {...props} />
      </div>
      <p className="line-clamp-2 break-words" title={skill.description}>{skill.description || skill.path}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="skill-status" data-state={status}>{status === 'missing' ? 'Missing source' : status}</span>
        {scopedApp ? (
          <button type="button" className="quiet-button" disabled={!!paused && skill.sourceMissing}
            onClick={() => (paused ? onActivate : onRemoveLink)(skill.name, scopedApp)}>
            {paused ? <Play size={14} /> : <CirclePause size={14} />}{paused ? 'Resume' : 'Pause'}
          </button>
        ) : (
          <button type="button" className="quiet-button" disabled={skill.sourceMissing} onClick={() => onLink(skill.name)}>Link to app</button>
        )}
      </div>
    </article>
  )
})
