import { useEffect, useState, type FormEvent } from 'react'
import { confirm } from '../lib/confirm'
import { toast } from 'sonner'
import type { ProfilePlan, ProfileSummary, SkillInfo } from '../lib/types'
import { ALWAYS_ON, message, plural, readLibrary, type LibraryCall } from '../lib/library'
import { AppIcon } from './AppIcon'
import { Dialog } from './Dialog'
import { tagLabel } from './TagEditor'

interface Shared { appLabels: Record<string, string>; busy: boolean; changeLibrary: LibraryCall; onClose: () => void }

export function reportPlan(plan: ProfilePlan, title: string, onUndo?: () => void) {
  const text = plan.activate.length || plan.pause.length ? `${title}: ${plan.activate.length} on, ${plan.pause.length} paused` : `${title}: already up to date`
  const options = { action: onUndo && (plan.activate.length || plan.pause.length) ? { label: 'Undo', onClick: onUndo } : undefined, duration: 10000 }
  if (plan.blocked.length) toast.warning(text, { ...options, description: plan.blocked.map((item) => `${item.skill}: ${item.reason}`).join('\n') })
  else toast.success(text, options)
}

export function ProfileEditModal({ profile, apps, skills, tags, appLabels, busy, changeLibrary, onClose }: Shared & {
  profile?: ProfileSummary; apps: string[]; skills: SkillInfo[]; tags: string[]
}) {
  const [name, setName] = useState(profile?.name || '')
  const [selected, setSelected] = useState(() => new Set(profile?.apps || apps.filter((app) => skills.some((skill) => skill.links[app]))))
  const [source, setSource] = useState(profile ? 'keep' : 'current')
  const [error, setError] = useState<string | null>(null)
  const choices = [...apps, ...[...selected].filter((app) => !apps.includes(app))]

  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await changeLibrary('saveProfile', { id: profile?.id, name, apps: [...selected], tag: source.startsWith('tag:') ? source.slice(4) : undefined, capture: source === 'current' })
      toast.success(profile ? 'Profile saved' : `Created '${name.trim()}'`)
      onClose()
    } catch (reason) { setError(message(reason)) }
  }
  async function remove() {
    if (!profile || !await confirm(`Delete the '${profile.name}' profile? Your skills and links stay as they are.`)) return
    try { await changeLibrary('deleteProfile', profile.id); toast.success('Profile deleted'); onClose() } catch (reason) { setError(message(reason)) }
  }

  return (
    <Dialog title={profile ? 'Edit profile' : 'New profile'} busy={busy} onClose={onClose}
      description="A profile sets which hub skills are on in the apps you choose. Switching pauses the rest in those apps and leaves other apps alone.">
      <form onSubmit={submit}>
        <label className="form-label" htmlFor="profile-name">Name</label>
        <input id="profile-name" className="form-control w-full" autoFocus maxLength={60} value={name} placeholder="Writing" onChange={(event) => setName(event.target.value)} />
        <fieldset className="mt-5">
          <legend className="form-label">Apps</legend>
          <div className="check-grid">
            {choices.map((app) => (
              <label key={app}><input type="checkbox" checked={selected.has(app)} onChange={() => setSelected((current) => {
                const next = new Set(current)
                if (!next.delete(app)) next.add(app)
                return next
              })} /><AppIcon appId={app} label={appLabels[app] || app} size={18} />{appLabels[app] || app}</label>
            ))}
          </div>
        </fieldset>
        <label className="form-label mt-5" htmlFor="profile-source">Skills</label>
        <select id="profile-source" className="form-control w-full" value={source} onChange={(event) => setSource(event.target.value)}>
          {profile && <option value="keep">Keep the {plural(profile.skills, 'skill')} in this profile</option>}
          <option value="current">Use what's on now</option>
          {tags.map((tag) => <option key={tag} value={`tag:${tag}`}>Everything tagged {tagLabel(tag)}</option>)}
        </select>
        <p className="tool-note">New skills don't join profiles automatically. Skills tagged {tagLabel(ALWAYS_ON)} are never paused by a profile.</p>
        {error && <p role="alert" className="form-error mt-4">{error}</p>}
        <div className="modal-footer">
          {profile && <button type="button" className="secondary-button danger-text mr-auto" disabled={busy} onClick={remove}>Delete</button>}
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={busy || !name.trim() || !selected.size}>{profile ? 'Save profile' : 'Create profile'}</button>
        </div>
      </form>
    </Dialog>
  )
}

export function ProfileSwitchModal({ profile, active, modified, appLabels, busy, changeLibrary, onClose, onEdit, onUndo }: Shared & {
  profile: ProfileSummary; active: boolean; modified: boolean; onEdit: () => void; onUndo: () => void
}) {
  const [plan, setPlan] = useState<ProfilePlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { readLibrary('planProfile', profile.id).then(setPlan, (reason) => setError(message(reason))) }, [profile.id])
  const unchanged = plan && !plan.activate.length && !plan.pause.length

  async function apply() {
    try { reportPlan(await changeLibrary('applyProfile', profile.id), profile.name, onUndo); onClose() } catch (reason) { setError(message(reason)) }
  }
  async function update() {
    try { await changeLibrary('saveProfile', { id: profile.id, name: profile.name, apps: profile.apps, capture: true }); toast.success(`Updated '${profile.name}' to match what's on now`); onClose() }
    catch (reason) { setError(message(reason)) }
  }
  const list = (title: string, items: Array<{ skill: string; app: string; reason?: string }>) => items.length > 0 && (
    <section><h3 className="tool-heading">{title}</h3>
      <ul className="tool-list compact">{items.map((item) => <li key={item.app + item.skill}><AppIcon appId={item.app} label={appLabels[item.app] || item.app} size={16} />
        <div><strong>{item.skill}</strong>{item.reason && <small>{item.reason}</small>}</div></li>)}</ul></section>
  )

  return (
    <Dialog title={profile.name} busy={busy} onClose={onClose}
      description={`${plural(profile.skills, 'skill')} in ${profile.apps.map((app) => appLabels[app] || app).join(', ')}. Some apps need a new session to notice a switch.`}
      footer={<>
        <button type="button" className="quiet-button mr-auto" disabled={busy} onClick={onEdit}>Edit profile</button>
        {active && modified && <button type="button" className="secondary-button" disabled={busy} onClick={update}>Update profile</button>}
        <button type="button" className="primary-button" disabled={busy || !plan || Boolean(active && unchanged)} onClick={apply}>{active ? 'Reapply' : 'Switch'}</button>
      </>}>
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {!plan ? !error && <p className="tool-note" role="status">Checking what will change…</p> : <>
        <p className="tool-note">{active && !modified ? 'This profile is on.' : unchanged ? 'Everything already matches this profile.' : `${active ? 'You changed links since switching. Reapplying' : 'Switching'} turns ${plan.activate.length} on and pauses ${plan.pause.length}.`}</p>
        {list("Can't be turned on", plan.blocked)}
        {list('Turn on', plan.activate)}
        {list('Pause', plan.pause)}
      </>}
    </Dialog>
  )
}
