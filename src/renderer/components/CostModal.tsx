import { useMemo, useState } from 'react'
import type { OrphanInfo, SkillInfo } from '../lib/types'
import { appCosts, CLAUDE_LIST_BUDGET, formatTokens, plural } from '../lib/library'
import { AppIcon } from './AppIcon'
import { Dialog } from './Dialog'

export function CostModal({ skills, outside, apps, appLabels, initialApp, onClose }: {
  skills: SkillInfo[]; outside: OrphanInfo[]; apps: string[]; appLabels: Record<string, string>; initialApp: string | null; onClose: () => void
}) {
  const costs = useMemo(() => appCosts(skills, outside, apps), [skills, outside, apps])
  const [open, setOpen] = useState<string | undefined>(initialApp || costs[0]?.app)
  const largest = Math.max(1, ...costs.map((cost) => cost.total))
  return (
    <Dialog title="Context cost" onClose={onClose} description="Each app loads the name and description of every skill it can see before you type anything. These are estimates at about four characters per token.">
      {!costs.length && <p className="tool-empty">No skills are on in any app.</p>}
      {costs.map(({ app, total, entries }) => (
        <details key={app} className="cost-app" open={open === app}>
          <summary onClick={(event) => { event.preventDefault(); setOpen(open === app ? undefined : app) }}>
            <AppIcon appId={app} label={appLabels[app] || app} size={18} />
            <strong>{appLabels[app] || app}</strong>
            <span className="cost-bar" aria-hidden="true"><i style={{ width: `${(total / largest) * 100}%` }} /></span>
            <span className="cost-total">{formatTokens(total)}</span>
          </summary>
          <p className="tool-note">{plural(entries.length, 'skill')}, {entries.filter((entry) => entry.outside).length} outside the hub.
            {app === 'claude' && <> Skills from Claude plugins aren't included. Claude Code limits this list to about 1% of the context window, or {formatTokens(CLAUDE_LIST_BUDGET)} tokens on a 200,000-token model.
              {total > CLAUDE_LIST_BUDGET && <strong> You're over that, so on those models some skills are listed without a description and may not be picked up.</strong>}</>}
          </p>
          <ol>{entries.slice(0, 12).map((entry, index) => <li key={index}><span>{entry.name}</span><span>{formatTokens(entry.tokens)}</span></li>)}</ol>
          {entries.length > 12 && <p className="tool-note">and {entries.length - 12} smaller skills</p>}
        </details>
      ))}
    </Dialog>
  )
}
