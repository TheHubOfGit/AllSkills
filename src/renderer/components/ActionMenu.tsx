import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'

export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return
    const menu = panel.current
    if (!CSS.supports('position-area', 'bottom span-left')) {
      const rect = trigger.current.getBoundingClientRect()
      menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + 'px'
      menu.style.top = (rect.bottom + menu.offsetHeight + 12 > window.innerHeight
        ? Math.max(8, rect.top - menu.offsetHeight - 5) : rect.bottom + 5) + 'px'
    }
    menu.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
  }, [open])

  return (
    <>
      <button type="button" ref={trigger} className="icon-button menu-trigger" title={label} aria-label={label}
        popoverTarget={id}>
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      <div id={id} ref={panel} popover="auto" role="group" aria-label={label} className="action-menu"
        onToggle={(event) => {
          setOpen(event.newState === 'open')
        }}
        onBlur={(event) => {
          if (event.relatedTarget && event.relatedTarget !== trigger.current && !event.currentTarget.contains(event.relatedTarget)) panel.current?.hidePopover()
        }}
        onClickCapture={(event) => {
          if ((event.target as Element).closest('button')) {
            panel.current?.hidePopover()
            trigger.current?.focus({ preventScroll: true })
          }
        }}>
        {open ? children : null}
      </div>
    </>
  )
}
