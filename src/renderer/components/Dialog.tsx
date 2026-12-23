import type { ReactNode } from 'react'
import { AlertTriangle, CircleAlert, Lightbulb, X } from 'lucide-react'
import type { SkillIssue } from '../lib/types'
import { Modal } from './Modal'

/** Shared frame for the library tools. */
export function Dialog({ title, description, busy = false, wide = false, onClose, children, footer }: {
  title: string; description?: ReactNode; busy?: boolean; wide?: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode
}) {
  return (
    <Modal open title={title} busy={busy} wide={wide} onClose={onClose}>
      <div className="modal-content">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">{title}</h2>
            {description && <p className="modal-description">{description}</p>}
          </div>
          <button type="button" className="icon-button text-[var(--muted-foreground)]" aria-label={`Close ${title}`} onClick={onClose} disabled={busy}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </Modal>
  )
}

const ICONS = { error: CircleAlert, warning: AlertTriangle, suggestion: Lightbulb }

export function IssueList({ issues }: { issues: SkillIssue[] }) {
  if (!issues.length) return null
  return (
    <ul className="issue-list">
      {issues.map((issue) => {
        const Icon = ICONS[issue.severity]
        return <li key={issue.code} data-severity={issue.severity}><Icon size={16} aria-label={issue.severity} /><span>{issue.message}</span></li>
      })}
    </ul>
  )
}
