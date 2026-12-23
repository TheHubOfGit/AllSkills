import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { confirm } from '../lib/confirm'
import { toast } from 'sonner'
import type { DuplicateCopy, DuplicateGroup, FileChange } from '../lib/types'
import { message, plural, readLibrary, type LibraryCall } from '../lib/library'
import { Dialog } from './Dialog'

const DiffView = lazy(() => import('./DiffView'))

export function DuplicatesModal({ appLabels, busy, changeLibrary, onClose }: {
  appLabels: Record<string, string>; busy: boolean; changeLibrary: LibraryCall; onClose: () => void
}) {
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [review, setReview] = useState<{ name: string; keep: string; compare: string } | null>(null)
  const [changes, setChanges] = useState<FileChange[] | null>(null)
  const scan = useCallback(async () => {
    try { setGroups(await readLibrary('findDuplicates')); setError(null) } catch (reason) { setError(message(reason)); setGroups((current) => current || []) }
  }, [])
  useEffect(() => { void scan() }, [scan])
  useEffect(() => {
    if (!review) return
    let current = true
    setChanges(null)
    readLibrary('compareCopies', review.name, review.keep, review.compare).then((result) => { if (current) setChanges(result) }, (reason) => { if (current) { setChanges([]); setError(message(reason)) } })
    return () => { current = false }
  }, [review])

  const place = (copy: DuplicateCopy) => copy.location === 'hub' ? 'Hub' : copy.location === 'shared' ? 'Shared agents folder' : appLabels[copy.app!] || copy.app!
  const identical = groups?.filter((group) => group.identical) || []
  const different = groups?.filter((group) => !group.identical) || []
  const managedElsewhere = identical.filter((group) => group.installer).length

  async function combineAll() {
    const count = identical.reduce((total, group) => total + group.redundant, 0)
    const warning = managedElsewhere ? ` ${plural(managedElsewhere, 'of them is', 'of them are')} also tracked by the skills command-line tool, which may replace the links if you run it again.` : ''
    if (!await confirm(`Keep one copy of ${plural(identical.length, 'skill')} in the hub and replace ${plural(count, 'other copy', 'other copies')} with links? Every app keeps the skills it has now, and replaced copies go to Trash.${warning}`)) return
    try {
      const result = await changeLibrary('mergeIdentical', identical.map((group) => group.name))
      if (result.failures.length) toast.warning(`Combined ${plural(result.count, 'skill')}. ${result.failures.length} could not be combined.`, { description: result.failures.map((item) => `${item.name}: ${item.error}`).join('\n'), duration: 15000 })
      else toast.success(`Combined ${plural(result.count, 'skill')}`)
    } catch (reason) { setError(message(reason)) }
    await scan()
  }

  async function keep(group: DuplicateGroup, copy: DuplicateCopy) {
    if (!await confirm(`Keep the ${place(copy)} version of '${group.name}' and use it in every app that has this skill? The other versions go to Trash.`)) return
    try { await changeLibrary('mergeDuplicates', group.name, copy.path, true); toast.success(`Combined '${group.name}'`); setReview(null); setError(null) }
    catch (reason) { setError(message(reason)); return }
    await scan()
  }

  function versions(group: DuplicateGroup) {
    const firsts = new Map<number, DuplicateCopy[]>()
    for (const copy of group.copies) firsts.set(copy.version, [...(firsts.get(copy.version) || []), copy])
    return [...firsts.values()]
  }

  return (
    <Dialog wide title="Duplicates" busy={busy} onClose={onClose} description="Skills installed as separate copies. Combining keeps one copy in the hub and links your apps to it. Plugin copies and the shared agents folder are never changed.">
      {error && <p role="alert" className="form-error mb-4">{error}</p>}
      {!groups ? <p className="tool-note" role="status">Comparing copies…</p> : !groups.length ? !error && <p className="tool-empty">No duplicate skills found.</p> : <>
        {different.length > 0 && <section>
          <h3 className="tool-heading">Different versions</h3>
          <p className="tool-note">These share a name but not their content. Compare them and choose which to keep.</p>
          <ul className="tool-list">
            {different.map((group) => {
              const list = versions(group)
              const reviewing = review?.name === group.name
              return (
                <li key={group.name} className="tool-stack">
                  <div className="tool-heading-row"><strong>{group.name}</strong>
                    <button type="button" className="secondary-button" aria-expanded={reviewing} onClick={() => setReview(reviewing ? null : { name: group.name, keep: list[0][0].path, compare: list[1][0].path })}>{reviewing ? 'Close' : 'Compare'}</button></div>
                  {reviewing && <>
                    <ul className="version-list">
                      {list.map((copies, index) => {
                        const choice = copies.find((copy) => !copy.readOnly)
                        return (
                          <li key={copies[0].path}>
                            <div><strong>Version {index + 1}</strong>
                              <small>{copies.map(place).join(', ')} · changed {new Date(copies[0].modified).toLocaleDateString()}</small><code>{copies[0].path}</code></div>
                            {index > 0 && <button type="button" className="quiet-button" aria-pressed={review.compare === copies[0].path} onClick={() => setReview({ ...review, compare: copies[0].path })}>Compare with 1</button>}
                            {choice ? <button type="button" className="secondary-button" disabled={busy} onClick={() => keep(group, choice)}>Keep this</button> : <span className="tool-note">Read only</span>}
                          </li>
                        )
                      })}
                    </ul>
                    {group.installer && <p className="tool-note">This skill is tracked by the skills command-line tool, which may replace the links if you run it again.</p>}
                    <p className="tool-note">Changes from version 1 to version {list.findIndex((copies) => copies[0].path === review.compare) + 1}:</p>
                    {changes ? <Suspense fallback={null}><DiffView changes={changes} /></Suspense> : <p className="tool-note" role="status">Comparing…</p>}
                  </>}
                </li>
              )
            })}
          </ul>
        </section>}
        {identical.length > 0 && <section>
          <div className="tool-heading-row"><h3 className="tool-heading">Identical copies</h3>
            <button type="button" className="primary-button" disabled={busy} onClick={combineAll}>Combine {plural(identical.length, 'skill')}</button></div>
          <ul className="tool-list">
            {identical.map((group) => (
              <li key={group.name}><div><strong>{group.name}</strong><small>{[...new Set(group.copies.map(place))].join(', ')}</small></div>
                <span className="tool-note">{plural(group.redundant, 'extra copy', 'extra copies')}</span></li>
            ))}
          </ul>
        </section>}
      </>}
    </Dialog>
  )
}
