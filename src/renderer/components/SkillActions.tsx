import { FolderOpen, Link2, Pencil, Star, Trash2 } from 'lucide-react'
import type { SkillInfo } from '../lib/types'
import { ActionMenu } from './ActionMenu'

export interface SkillActionProps {
  onLink: (skill: string, app?: string) => void
  onRename: (skill: string) => void
  onRemove: (skill: string) => void
  onRevealPath: (path: string) => void
  onToggleFavorite: (skill: SkillInfo) => void
}

export function SkillActions({ skill, onLink, onRename, onRemove, onRevealPath, onToggleFavorite }: SkillActionProps & { skill: SkillInfo }) {
  return (
    <ActionMenu label={`Actions for ${skill.name}`}>
      <button type="button" disabled={skill.sourceMissing} onClick={() => onLink(skill.name)}><Link2 size={15} />Link to app</button>
      <button type="button" disabled={skill.sourceMissing} onClick={() => onRevealPath(skill.hubPath || skill.path)}><FolderOpen size={15} />Reveal in hub</button>
      <button type="button" disabled={skill.sourceMissing} onClick={() => onRename(skill.name)}><Pencil size={15} />Rename</button>
      <button type="button" onClick={() => onToggleFavorite(skill)}><Star size={15} />{skill.tags?.includes('favorite') ? 'Remove from favorites' : 'Add to favorites'}</button>
      <button type="button" className="danger-item" onClick={() => onRemove(skill.name)}><Trash2 size={15} />Remove</button>
    </ActionMenu>
  )
}
