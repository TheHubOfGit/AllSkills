import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import type { FileChange, RemoteListing, StagedSkill, UpdateStatus } from '../lib/types'
import { formatSize, message, plural, readLibrary, type LibraryCall } from '../lib/library'
import { AppIcon } from './AppIcon'
import { Dialog, IssueList } from './Dialog'
import { FileBrowser } from './FileBrowser'

const DiffView = lazy(() => import('./DiffView'))
interface Shared { busy: boolean; changeLibrary: LibraryCall; onClose: () => void }

function discard(token: string | undefined) { if (token) void readLibrary('githubDiscard', token).catch(() => undefined) }

/** Run one request at a time, showing its failure in the dialog. */
function useWork() {
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (label: string, work: () => Promise<void>) => {
    setWorking(label)
    setError(null)
    try { await work() } catch (reason) { setError(message(reason)) } finally { setWorking(null) }
  }
  return { working, error, run }
}

export function InstallModal({ apps, appLabels, busy, changeLibrary, onClose }: Shared & { apps: string[]; appLabels: Record<string, string> }) {
  const [source, setSource] = useState('')
  const [listing, setListing] = useState<RemoteListing | null>(null)
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [download, setDownload] = useState<{ token: string; skills: StagedSkill[] } | null>(null)
  const [reviewing, setReviewing] = useState(0)
  const [file, setFile] = useState<string | null>(null)
  const [targets, setTargets] = useState<Set<string>>(new Set())
  const { working, error, run } = useWork()
  const token = useRef<string | undefined>(undefined)
  token.current = download?.token
  useEffect(() => () => discard(token.current), [])

  const find = (event: FormEvent) => {
    event.preventDefault()
    void run('Looking for skills…', async () => {
      const result = await readLibrary('githubList', source)
      const available = result.skills.filter((skill) => !skill.problem && !skill.inHub)
      setListing(result)
      setChosen(new Set(available.length === 1 ? [available[0].path] : []))
    })
  }
  const review = () => run('Downloading for review…', async () => {
    const result = await readLibrary('githubStage', source, listing!.commit, [...chosen])
    setDownload(result)
    setReviewing(0)
    setFile(result.skills[0].markdown?.path || null)
  })
  const install = () => run('Installing…', async () => {
    const result = await changeLibrary('githubInstall', download!.token, [...targets])
    token.current = undefined
    if (result.failures.length) toast.warning(`Installed ${plural(result.installed.length, 'skill')}. Some steps failed.`, { description: result.failures.map((item) => `${item.name}: ${item.error}`).join('\n'), duration: 15000 })
    else toast.success(`Installed ${plural(result.installed.length, 'skill')}`)
    onClose()
  })
  const toggle = (set: Set<string>, value: string) => { const next = new Set(set); if (!next.delete(value)) next.add(value); return next }
  const disabled = busy || Boolean(working)
  const skill = download?.skills[reviewing]
  const scripts = download?.skills.reduce((total, item) => total + item.files.filter((entry) => entry.kind === 'script').length, 0) || 0

  if (download && skill) return (
    <Dialog key="review" wide title="Review before installing" busy={disabled} onClose={onClose}
      description="Skills give your AI apps instructions, and may include scripts those apps can run. Nothing here has been run or installed yet."
      footer={<><button type="button" className="secondary-button" disabled={disabled} onClick={() => { discard(download.token); setDownload(null) }}>Back</button>
        <button type="button" className="primary-button" disabled={disabled} onClick={install}>{working || `Install ${plural(download.skills.length, 'skill')}`}</button></>}>
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {scripts > 0 && <p className="tool-warning">{plural(scripts, 'script')} included. Read {scripts === 1 ? 'it' : 'them'} before installing from a source you don't know.</p>}
      {download.skills.length > 1 && <select className="form-control mb-4 w-full" aria-label="Skill to review" value={reviewing} onChange={(event) => { const index = Number(event.target.value); setReviewing(index); setFile(download.skills[index].markdown?.path || null) }}>
        {download.skills.map((item, index) => <option key={item.path} value={index}>{item.name}</option>)}</select>}
      {download.skills.length === 1 && <h3 className="tool-heading">{skill.name}</h3>}
      <IssueList issues={skill.issues} />
      <FileBrowser key={skill.path} files={skill.files} selected={file} onSelect={setFile} load={(path) => readLibrary('githubRead', download.token, skill.name, path)} />
      <fieldset className="mt-5" disabled={disabled}>
        <legend className="form-label">Turn on in</legend>
        <div className="check-grid">{apps.map((app) => <label key={app}><input type="checkbox" checked={targets.has(app)} onChange={() => setTargets((current) => toggle(current, app))} />
          <AppIcon appId={app} label={appLabels[app] || app} size={18} />{appLabels[app] || app}</label>)}</div>
        <p className="tool-note">You can also link apps later.</p>
      </fieldset>
    </Dialog>
  )

  const shown = listing?.skills.filter((item) => `${item.name} ${item.path}`.toLowerCase().includes(query.trim().toLowerCase())) || []
  return (
    <Dialog key="find" wide={Boolean(listing)} title="Install from GitHub" busy={disabled} onClose={onClose} description="Paste a link to a public repository, a folder inside it, or a SKILL.md file."
      footer={listing ? <button type="button" className="primary-button" disabled={disabled || !chosen.size} onClick={review}>{working || `Review ${plural(chosen.size, 'skill')}`}</button> : undefined}>
      <form className="inline-form" onSubmit={find}>
        <input className="form-control" autoFocus aria-label="GitHub link" placeholder="https://github.com/owner/repository" value={source} disabled={disabled}
          onChange={(event) => { setSource(event.target.value); setListing(null) }} />
        <button type="submit" className={listing ? 'secondary-button' : 'primary-button'} disabled={disabled || !source.trim()}>{working && !listing ? working : 'Find skills'}</button>
      </form>
      {error && <p role="alert" className="form-error mt-4">{error}</p>}
      {listing && <>
        <div className="tool-heading-row mt-5"><h3 className="tool-heading">{plural(listing.skills.length, 'skill')} in {listing.repo}</h3>
          {listing.skills.length > 8 && <input type="search" className="form-control" aria-label="Search these skills" placeholder="Search…" value={query} onChange={(event) => setQuery(event.target.value)} />}</div>
        <div className="check-list">
          {shown.map((item) => (
            <label key={item.path} data-disabled={Boolean(item.problem || item.inHub)}>
              <input type="checkbox" disabled={disabled || Boolean(item.problem) || item.inHub} checked={chosen.has(item.path)} onChange={() => setChosen((current) => toggle(current, item.path))} />
              <span><strong>{item.name}</strong><small>{item.inHub ? 'Your hub already has a skill with this name.' : item.problem || `${plural(item.files, 'file')} · ${formatSize(item.size)}${item.scripts ? ` · ${plural(item.scripts, 'script')}` : ''}`}</small></span>
            </label>
          ))}
        </div>
      </>}
    </Dialog>
  )
}

export function UpdatesModal({ tracked, busy, changeLibrary, onClose }: Shared & { tracked: number }) {
  const [updates, setUpdates] = useState<UpdateStatus[] | null>(null)
  const [known, setKnown] = useState<Array<{ skill: string; repo: string }>>([])
  const [review, setReview] = useState<{ skill: string; token: string; edited: boolean; changes: FileChange[] } | null>(null)
  const { working, error, run } = useWork()
  const token = useRef<string | undefined>(undefined)
  token.current = review?.token
  useEffect(() => {
    readLibrary('knownSources').then(setKnown, () => undefined)
    return () => discard(token.current)
  }, [])
  const disabled = busy || Boolean(working)
  const check = () => run('Checking GitHub…', async () => { setUpdates(await readLibrary('checkUpdates')) })
  const connect = () => run('Connecting…', async () => {
    const count = await changeLibrary('connectKnownSources')
    setKnown([])
    toast.success(`Connected ${plural(count, 'skill')} to GitHub`)
    setUpdates(await readLibrary('checkUpdates'))
  })
  const open = (skill: string) => run('Downloading the new version…', async () => { setReview({ skill, ...await readLibrary('stageUpdate', skill) }) })
  const finish = (action: 'replace' | 'both' | 'skip') => run('Saving…', async () => {
    const { skill, token: current } = review!
    const { kept } = await changeLibrary('finishUpdate', current, action)
    token.current = undefined
    setReview(null)
    setUpdates((list) => list?.map((item) => item.skill === skill ? { ...item, state: 'current', edited: action === 'skip' && item.edited } : item) || null)
    toast.success(action === 'skip' ? `Kept your version of '${skill}'` : kept ? `Updated '${skill}'. Your version is now '${kept}'.` : `Updated '${skill}'. The previous version is in Trash.`)
  })

  if (review) return (
    <Dialog key="review" wide title={`Update ${review.skill}`} busy={disabled} onClose={onClose}
      description={review.edited ? 'You changed this skill since it was installed. Lines marked − are in your version now, and lines marked + are in the new one.' : 'Lines marked − will be removed and lines marked + will be added.'}
      footer={<><button type="button" className="quiet-button mr-auto" disabled={disabled} onClick={() => { discard(review.token); setReview(null) }}>Back</button>
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => finish('skip')}>{review.edited ? 'Keep mine' : 'Skip this version'}</button>
        {review.edited && <button type="button" className="secondary-button" disabled={disabled} onClick={() => finish('both')}>Keep both</button>}
        <button type="button" className="primary-button" disabled={disabled} onClick={() => finish('replace')}>{review.edited ? 'Use new version' : 'Update'}</button></>}>
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {review.changes.some((change) => change.script && change.change !== 'removed') && <p className="tool-warning">This update adds or changes scripts. Read them before continuing.</p>}
      <Suspense fallback={<p className="tool-note">Loading…</p>}><DiffView changes={review.changes} /></Suspense>
    </Dialog>
  )

  const labels = { current: 'Up to date', available: 'Update available', missing: 'Not found', failed: 'Couldn\'t check' }
  return (
    <Dialog key="list" title="GitHub updates" busy={disabled} onClose={onClose} description="Updates are found by comparing each skill's own folder, so other changes in its repository don't count. Nothing changes until you review it."
      footer={<button type="button" className="primary-button" disabled={disabled || !tracked} onClick={check}>{working || (updates ? 'Check again' : 'Check for updates')}</button>}>
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {known.length > 0 && <div className="tool-callout"><p>{plural(known.length, 'skill')} ({known.map((item) => item.skill).join(', ')}) came from GitHub through the skills command-line tool. Connect {known.length === 1 ? 'it' : 'them'} to check for updates here.</p>
        <button type="button" className="secondary-button" disabled={disabled} onClick={connect}>Connect</button></div>}
      {!updates ? <p className="tool-empty">{tracked ? `${plural(tracked, 'skill')} from GitHub.` : 'Skills you install from GitHub will appear here.'}</p> : (
        <ul className="tool-list">{[...updates].sort((a, b) => Number(b.state === 'available') - Number(a.state === 'available') || a.skill.localeCompare(b.skill)).map((item) => (
          <li key={item.skill}><div><strong>{item.skill}</strong><small>{item.repo}{item.edited && ' · edited by you'}{item.detail && ` · ${item.detail}`}</small></div>
            {item.state === 'available' ? <button type="button" className="secondary-button" disabled={disabled} onClick={() => open(item.skill)}>Review update</button> : <span className="tool-note">{labels[item.state]}</span>}</li>
        ))}</ul>
      )}
    </Dialog>
  )
}
