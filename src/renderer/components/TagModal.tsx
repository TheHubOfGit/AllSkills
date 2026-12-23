import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { SkillInfo } from '../lib/types'
import { ALWAYS_ON, FAVORITE, message, plural, type LibraryCall } from '../lib/library'
import { Dialog } from './Dialog'
import { tagLabel } from './TagEditor'

/** Create a tag, or change which skills have it, for many skills at once. */
export function TagModal({ tag, skills, busy, changeLibrary, onClose }: {
  tag?: string; skills: SkillInfo[]; busy: boolean; changeLibrary: LibraryCall; onClose: () => void
}) {
  const [name, setName] = useState(tag || '')
  const [query, setQuery] = useState('')
  const before = useMemo(() => new Set(tag ? skills.filter((skill) => skill.tags?.includes(tag)).map((skill) => skill.name) : []), [skills, tag])
  const [selected, setSelected] = useState(() => new Set(before))
  const [error, setError] = useState<string | null>(null)
  const shown = skills.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(query.trim().toLowerCase()))

  async function save() {
    const added = [...selected].filter((skill) => !before.has(skill))
    const removed = [...before].filter((skill) => !selected.has(skill))
    try {
      if (added.length) await changeLibrary('updateTags', added, [name], [])
      if (removed.length) await changeLibrary('updateTags', removed, [], [name])
      toast.success(`${plural(selected.size, 'skill')} tagged ${tagLabel(name.trim())}`)
      onClose()
    } catch (reason) { setError(message(reason)) }
  }

  return (
    <Dialog title={tag ? `Tag: ${tagLabel(tag)}` : 'New tag'} busy={busy} onClose={onClose}
      description={tag === ALWAYS_ON ? 'Profiles never pause these skills.' : 'Use tags to filter your library or to start a profile.'}
      footer={<><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="primary-button" disabled={busy || !name.trim() || (!tag && !selected.size)} onClick={save}>Save tag</button></>}>
      {!tag && <><label className="form-label" htmlFor="tag-name">Name</label>
        <input id="tag-name" className="form-control mb-4 w-full" autoFocus maxLength={40} value={name} placeholder="writing" onChange={(event) => setName(event.target.value)} list="tag-names" />
        <datalist id="tag-names"><option value={FAVORITE} /><option value={ALWAYS_ON} /></datalist></>}
      <label className="form-label" htmlFor="tag-search">Skills ({selected.size} selected)</label>
      <input id="tag-search" type="search" className="form-control w-full" value={query} placeholder="Search skills…" onChange={(event) => setQuery(event.target.value)} />
      <div className="check-list">
        {shown.map((skill) => (
          <label key={skill.name}><input type="checkbox" checked={selected.has(skill.name)} onChange={() => setSelected((current) => {
            const next = new Set(current)
            if (!next.delete(skill.name)) next.add(skill.name)
            return next
          })} /><span><strong>{skill.name}</strong><small>{skill.description}</small></span></label>
        ))}
        {!shown.length && <p className="tool-note">No skills match.</p>}
      </div>
      {error && <p role="alert" className="form-error mt-4">{error}</p>}
    </Dialog>
  )
}
