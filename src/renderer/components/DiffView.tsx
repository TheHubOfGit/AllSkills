import { structuredPatch } from 'diff'
import { useMemo } from 'react'
import type { FileChange } from '../lib/types'

const MAX_LINES = 1500

function FileDiff({ change, open }: { change: FileChange; open: boolean }) {
  const lines = useMemo(() => {
    if (change.before === null && change.after === null) return null
    if ((change.change === 'changed') && (change.before === null || change.after === null)) return null
    const patch = structuredPatch('', '', change.before || '', change.after || '', '', '', { context: 3, timeout: 2000 })
    return patch?.hunks.flatMap((hunk) => [`@@ line ${hunk.newStart}`, ...hunk.lines]) ?? null
  }, [change])
  return (
    <details className="diff-file" open={open}>
      <summary>
        <code>{change.path}</code>
        <span className="tag-chip" data-change={change.change}>{change.change}</span>
        {change.script && <span className="tag-chip" data-change="script">script</span>}
      </summary>
      {lines ? (
        <pre tabIndex={0}>
          {lines.slice(0, MAX_LINES).map((line, index) => (
            <span key={index} data-line={line[0] === '+' ? 'added' : line[0] === '-' ? 'removed' : line[0] === '@' ? 'hunk' : undefined}>{line || ' '}{'\n'}</span>
          ))}
          {lines.length > MAX_LINES && <span data-line="hunk">{lines.length - MAX_LINES} more lines not shown</span>}
        </pre>
      ) : <p>This file is binary or too large to show here.</p>}
    </details>
  )
}

export default function DiffView({ changes }: { changes: FileChange[] }) {
  if (!changes.length) return <p className="tool-note">The file contents are the same. Only file permissions differ.</p>
  return <div>{changes.map((change) => <FileDiff key={change.path} change={change} open={changes.length <= 3} />)}</div>
}
