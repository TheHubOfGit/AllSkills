import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { ALWAYS_ON, FAVORITE } from '../lib/library'

export function tagLabel(tag: string): string { return tag === FAVORITE ? 'Favorites' : tag === ALWAYS_ON ? 'Always on' : tag }

export function TagEditor({ tags, suggestions, disabled, onChange }: {
  tags: string[]; suggestions: string[]; disabled: boolean; onChange: (add: string[], remove: string[]) => void
}) {
  const [value, setValue] = useState('')
  const add = () => { if (value.trim()) { onChange([value], []); setValue('') } }
  return (
    <div className="tag-editor">
      {tags.map((tag) => (
        <span key={tag} className="tag-chip">{tagLabel(tag)}
          <button type="button" disabled={disabled} aria-label={`Remove tag ${tagLabel(tag)}`} onClick={() => onChange([], [tag])}><X size={12} /></button>
        </span>
      ))}
      <form onSubmit={(event) => { event.preventDefault(); add() }}>
        <input list="tag-suggestions" className="form-control" value={value} maxLength={40} disabled={disabled} placeholder="Add a tag"
          aria-label="Add a tag" onChange={(event) => setValue(event.target.value)} />
        <datalist id="tag-suggestions">
          {[...new Set([ALWAYS_ON, FAVORITE, ...suggestions])].filter((tag) => !tags.includes(tag)).map((tag) => <option key={tag} value={tag} />)}
        </datalist>
        <button type="submit" className="icon-button" disabled={disabled || !value.trim()} aria-label="Add tag"><Plus size={16} /></button>
      </form>
    </div>
  )
}
