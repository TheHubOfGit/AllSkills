import { Copy, FolderOpen, Link2, Pencil, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { confirm } from '../lib/confirm'
import { toast } from 'sonner'
import type { SkillFiles, SkillInfo } from '../lib/types'
import { formatTokens, message, plural, readLibrary, tokens, type LibraryCall } from '../lib/library'
import { AppIcon } from './AppIcon'
import { FileBrowser } from './FileBrowser'
import { IssueList } from './Dialog'
import { Modal } from './Modal'
import { TagEditor } from './TagEditor'

const Markdown = lazy(() => import('./Markdown'))
type Tab = 'overview' | 'instructions' | 'files'

interface Props {
  skill?: SkillInfo; appLabels: Record<string, string>; allTags: string[]; busy: boolean; changeLibrary: LibraryCall
  onClose: () => void; onReveal: (path: string) => void; onLink: (name: string) => void; onUnlink: (name: string, app: string) => void
}

export function SkillDetailsModal(props: Props) {
  return props.skill ? <Details key={props.skill.id || props.skill.name} {...props} skill={props.skill} /> : null
}

function Details({ skill, appLabels, allTags, busy, changeLibrary, onClose, onReveal, onLink, onUnlink }: Props & { skill: SkillInfo }) {
  const [tab, setTab] = useState<Tab>('overview')
  const [content, setContent] = useState<SkillFiles | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ text: string; hash: string } | null>(null)
  const connections = [...new Set([...Object.keys(skill.links), ...skill.inactive])]
  const source = skill.hubPath || skill.path
  const dirty = draft !== null && draft.text !== content?.markdown?.content

  const load = useCallback(async () => {
    try { setContent(await readLibrary('files', skill.name)); setError(null) }
    catch (reason) { setError(message(reason)) }
  }, [skill.name])
  useEffect(() => { if (tab !== 'overview' && !content && !error) void load() }, [tab, content, error, load])

  const discard = async () => !dirty || confirm('Discard your unsaved changes to this skill?')
  const close = async () => { if (await discard()) onClose() }
  const openFile = async (path: string) => { if (await discard()) { setDraft(null); setFile(path); setTab('files') } }

  async function save() {
    if (!draft) return
    try {
      const saved = await changeLibrary('saveMarkdown', skill.name, draft.text, draft.hash)
      setContent((current) => current && { ...current, markdown: saved })
      setDraft(null)
      setError(null)
      toast.success('Saved. The previous version is in Trash.')
    } catch (reason) { setError(message(reason)) }
  }

  async function changeTags(add: string[], remove: string[]) {
    try { await changeLibrary('updateTags', [skill.name], add, remove) } catch (reason) { toast.error(message(reason)) }
  }

  async function openExternally(path: string) {
    try {
      const { revealed } = await readLibrary('openFile', skill.name, path)
      if (revealed) toast.info('Shown in its folder. Files that could run are not opened directly.')
    } catch (reason) { toast.error(message(reason)) }
  }

  const activeApps = Object.keys(skill.links).map((app) => appLabels[app] || app)
  return (
    <Modal open wide title={`${skill.name} details`} busy={busy} onClose={close}>
      <div className="modal-content">
        <div className="modal-header details-header">
          <div>
            <h2 className="modal-title">{skill.name}</h2>
            {skill.origin && <p className="modal-description">
              From <a className="text-link" href={`https://github.com/${skill.origin.repo}`} target="_blank" rel="noreferrer">{skill.origin.repo}</a>
              {skill.origin.commit && <> at {skill.origin.commit.slice(0, 7)}</>}
            </p>}
          </div>
          <button type="button" className="icon-button text-[var(--muted-foreground)]" aria-label="Close skill details" onClick={close} disabled={busy}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="stat-filters details-tabs" role="group" aria-label="Skill details">
          {(['overview', 'instructions', 'files'] as const).map((id) => (
            <button key={id} type="button" className="stat-filter capitalize" aria-pressed={tab === id} disabled={id !== 'overview' && skill.sourceMissing}
              onClick={async () => { if (id === tab || !await discard()) return; setDraft(null); setError(null); setTab(id) }}>{id}</button>
          ))}
        </div>

        {tab === 'overview' && <>
          {skill.sourceMissing && <p className="form-error mb-4" role="status">The source is missing. Restore it at the path below, then refresh. Its links and settings have been retained.</p>}
          <p className="details-description">{skill.description || 'No description found in this skill.'}</p>
          <IssueList issues={skill.issues || []} />

          <h3 className="tool-heading">Tags</h3>
          <TagEditor tags={skill.tags || []} suggestions={allTags} disabled={busy} onChange={changeTags} />

          <h3 className="tool-heading">Context cost</h3>
          <dl className="cost-pair">
            <div><dt>Always loaded in each connected app</dt><dd>{formatTokens(tokens(skill.listedChars || 0))} tokens</dd></div>
            <div><dt>Loaded when used</dt><dd>{formatTokens(tokens(skill.fullChars || 0))} tokens</dd></div>
          </dl>

          <h3 className="tool-heading">Source location</h3>
          <div className="path-row">
            <code>{source}</code>
            <button type="button" className="icon-button" aria-label="Copy source path" title="Copy source path" onClick={async () => {
              try { await navigator.clipboard.writeText(source); toast.success('Source path copied') } catch { toast.error('Unable to copy the source path') }
            }}><Copy size={16} aria-hidden="true" /></button>
            <button type="button" className="icon-button" aria-label="Reveal source location" title="Reveal source location" onClick={() => onReveal(source)}><FolderOpen size={16} aria-hidden="true" /></button>
          </div>

          <div className="tool-heading-row">
            <h3 className="tool-heading">App connections</h3>
            <button type="button" className="secondary-button" disabled={busy || skill.sourceMissing} onClick={() => onLink(skill.name)}><Link2 size={16} aria-hidden="true" />Link to app</button>
          </div>
          {connections.length ? (
            <ul className="tool-list">
              {connections.map((app) => {
                const label = appLabels[app] || app
                const link = skill.links[app]
                const state = !link ? 'paused' : link.healthy ? 'healthy' : 'broken'
                return (
                  <li key={app}>
                    <AppIcon appId={app} label={label} size={18} />
                    <div><strong>{label}</strong>{link?.path && <code>{link.path}</code>}</div>
                    <span className="skill-status" data-state={state}>{state === 'paused' ? 'Paused' : state === 'broken' ? 'Broken link' : link?.incomplete ? 'Works, extra copy missing' : 'Healthy'}</span>
                    <button type="button" className="secondary-button" disabled={busy} onClick={() => onUnlink(skill.name, app)}>Disconnect</button>
                  </li>
                )
              })}
            </ul>
          ) : <p className="tool-note">No app connections yet.</p>}
        </>}

        {error && <p role="alert" className="form-error mb-4">{error}</p>}
        {tab !== 'overview' && !content && !error && <p className="tool-note" role="status">Loading…</p>}

        {tab === 'instructions' && content && (!content.markdown
          ? <p className="tool-note">This skill has no SKILL.md file.</p>
          : draft ? <>
            <p className="tool-note">{activeApps.length ? `Saving changes this skill right away in ${activeApps.join(', ')}.` : 'This skill is not on in any app.'}</p>
            <textarea className="form-control code-editor" aria-label="SKILL.md" spellCheck={false} value={draft.text} disabled={busy}
              onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
            <div className="modal-footer">
              <button type="button" className="secondary-button" disabled={busy} onClick={async () => { if (await discard()) { setDraft(null); setError(null); void load() } }}>Cancel</button>
              <button type="button" className="primary-button" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </> : <>
            <div className="tool-heading-row">
              <span className="tool-note">{content.markdown.path} · {plural(content.markdown.content.split('\n').length, 'line')}</span>
              <button type="button" className="secondary-button" disabled={content.markdown.truncated} onClick={() => setDraft({ text: content.markdown!.content, hash: content.markdown!.hash })}><Pencil size={15} />Edit</button>
            </div>
            <Suspense fallback={<p className="tool-note">Loading…</p>}><Markdown content={content.markdown.content} onOpenFile={openFile} /></Suspense>
          </>)}

        {tab === 'files' && content && <FileBrowser files={content.files} truncated={content.truncated} selected={file} onSelect={setFile}
          load={(path) => readLibrary('readFile', skill.name, path)} onOpen={openExternally} />}
      </div>
    </Modal>
  )
}
