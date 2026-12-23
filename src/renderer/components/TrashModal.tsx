import { useCallback, useEffect, useState } from 'react'
import { confirm } from '../lib/confirm'
import { RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { TrashItem } from '../lib/types'
import { formatSize, message, plural, readLibrary, type LibraryCall } from '../lib/library'
import { Dialog } from './Dialog'

const SECTIONS = [['skill', 'Removed skills'], ['version', 'Earlier versions'], ['duplicate', 'Replaced copies']] as const

export function reportRestore(result: { name: string; paused: string[] }, labels: Record<string, string>) {
  if (!result.paused.length) toast.success(`Restored '${result.name}'`)
  else toast.warning(`Restored '${result.name}', but ${result.paused.map((app) => labels[app] || app).join(', ')} stayed paused because something else is in that location.`, { duration: 10000 })
}

export function TrashModal({ appLabels, busy, changeLibrary, onClose }: {
  appLabels: Record<string, string>; busy: boolean; changeLibrary: LibraryCall; onClose: () => void
}) {
  const [items, setItems] = useState<TrashItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null)
  const load = useCallback(async () => {
    try { setItems(await readLibrary('listTrash')); setError(null) } catch (reason) { setError(message(reason)); setItems((current) => current || []) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function restore(item: TrashItem, name?: string) {
    try { reportRestore(await changeLibrary('restoreTrash', item.id, name), appLabels); setNaming(null); await load() }
    catch (reason) { setError(message(reason)) }
  }
  async function remove(targets: TrashItem[], label: string) {
    if (!await confirm(`Permanently delete ${label}? This can't be undone.`)) return
    try { const count = await changeLibrary('deleteTrash', targets.map((item) => item.id)); toast.success(`Deleted ${plural(count, 'item')}`) }
    catch (reason) { setError(message(reason)) }
    await load()
  }

  return (
    <Dialog wide title="Trash" busy={busy} onClose={onClose} description="Removed skills, earlier versions and replaced copies stay here until you delete them, or until the period set in Settings."
      footer={items?.length ? <button type="button" className="secondary-button danger-text" disabled={busy} onClick={() => remove(items, `everything in the trash (${plural(items.length, 'item')})`)}>Empty trash</button> : undefined}>
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {!items ? <p className="tool-note" role="status">Loading…</p> : !items.length ? <p className="tool-empty">The trash is empty.</p> : SECTIONS.map(([kind, heading]) => {
        const group = items.filter((item) => item.kind === kind)
        return group.length ? (
          <section key={kind}>
            <h3 className="tool-heading">{heading}</h3>
            <ul className="tool-list">
              {group.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{item.versionOf || item.name}</strong>
                    <small>{new Date(item.removedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {formatSize(item.size)}
                      {item.apps.length > 0 && kind === 'skill' && ` · ${item.apps.map((app) => appLabels[app] || app).join(', ')}`}</small>
                    {item.originalPath && <code>{item.originalPath}</code>}
                    {!item.recoverable && <small>{kind === 'version' ? 'Restore the skill first to use this version.' : 'Only the record is left, so this can\'t be restored.'}</small>}
                    {naming?.id === item.id && (
                      <form className="inline-form" onSubmit={(event) => { event.preventDefault(); void restore(item, naming.name) }}>
                        <label className="sr-only" htmlFor="restore-name">Name for the restored skill</label>
                        <input id="restore-name" autoFocus className="form-control" value={naming.name} onChange={(event) => setNaming({ id: item.id, name: event.target.value })} />
                        <button type="submit" className="primary-button" disabled={busy || !naming.name.trim()}>Restore</button>
                        <button type="button" className="quiet-button" onClick={() => setNaming(null)}>Cancel</button>
                      </form>
                    )}
                  </div>
                  {naming?.id !== item.id && <button type="button" className="secondary-button" disabled={busy || !item.recoverable}
                    title={item.nameTaken ? 'A skill with this name exists, so you\'ll choose another name' : undefined}
                    onClick={() => item.nameTaken ? setNaming({ id: item.id, name: `${item.name}-restored` }) : restore(item)}>
                    <RotateCcw size={15} />{item.nameTaken ? 'Restore as…' : 'Restore'}</button>}
                  <button type="button" className="icon-button" disabled={busy} aria-label={`Permanently delete ${item.name}`} title="Permanently delete" onClick={() => remove([item], `'${item.name}'`)}><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
          </section>
        ) : null
      })}
    </Dialog>
  )
}
