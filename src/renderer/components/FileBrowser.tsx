import { ExternalLink, FileCode2, FileText } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { formatSize, message } from '../lib/library'
import type { FileContent, SkillFile } from '../lib/types'

const Markdown = lazy(() => import('./Markdown'))

export function FileBrowser({ files, truncated, selected, onSelect, load, onOpen }: {
  files: SkillFile[]; truncated?: boolean; selected: string | null; onSelect: (path: string) => void
  load: (path: string) => Promise<FileContent>; onOpen?: (path: string) => void
}) {
  const [file, setFile] = useState<FileContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    setFile(null)
    setError(null)
    if (selected) load(selected).then((result) => { if (current) setFile(result) }, (reason) => { if (current) setError(message(reason)) })
    return () => { current = false }
    // The loader is recreated on render; the selection identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  return (
    <div className="file-browser">
      <ul aria-label="Files">
        {files.map((item) => {
          const Icon = item.kind === 'script' ? FileCode2 : FileText
          return (
            <li key={item.path}>
              <button type="button" aria-pressed={item.path === selected} onClick={() => onSelect(item.path)} title={item.path}>
                <Icon size={15} aria-hidden="true" /><span>{item.path}</span>
                {item.kind === 'script' && <em>script</em>}<small>{formatSize(item.size)}</small>
              </button>
            </li>
          )
        })}
        {truncated && <li className="tool-note">Only the first 500 files are listed.</li>}
      </ul>
      <div className="file-view">
        {selected && onOpen && (
          <div className="file-view-bar"><code>{selected}</code>
            <button type="button" className="quiet-button" onClick={() => onOpen(selected)}><ExternalLink size={14} />Open</button></div>
        )}
        {error ? <p role="alert" className="form-error">{error}</p>
          : !selected ? <p className="tool-note">Select a file to read it. Scripts are shown as text and never run.</p>
          : !file ? <p className="tool-note" role="status">Loading…</p>
          : file.kind === 'binary' ? <p className="tool-note">This file can't be shown as text.</p>
          : /\.(?:md|markdown)$/i.test(file.path) ? <Suspense fallback={<p className="tool-note">Loading…</p>}><Markdown content={file.content} /></Suspense>
          : <pre tabIndex={0}>{file.content}</pre>}
        {file?.truncated && <p className="tool-note">Only the first 512 KB is shown.</p>}
      </div>
    </div>
  )
}
