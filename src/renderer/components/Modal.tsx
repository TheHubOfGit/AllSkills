import { useEffect, useRef, type ReactNode } from 'react'

/** Native modal behavior supplies focus containment, Escape and focus restoration. */
export function Modal({ open, title, busy = false, onClose, children, wide = false, className = '' }: {
  open: boolean
  title: string
  busy?: boolean
  onClose: () => void
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdropPress = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const previousFocus = document.activeElement as HTMLElement | null
    if (!dialog.open) dialog.showModal()
    const initialFocus = dialog.querySelector<HTMLElement>('[data-modal-autofocus]:not(:disabled)')
      // skip datalist inputs here or safari pops open the dropdown as soon as the modal opens
      ?? dialog.querySelector<HTMLElement>('input:not([type="hidden"]):not([readonly]):not(:disabled):not([list]), select:not(:disabled), textarea:not([readonly]):not(:disabled)')
    initialFocus?.focus({ preventScroll: true })
    return () => {
      backdropPress.current = false
      if (dialog.open) dialog.close()
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (open && !busy && dialog?.open && !dialog.contains(document.activeElement)) {
      dialog.querySelector<HTMLElement>('input:not([type="hidden"]):not([readonly]):not(:disabled):not([list]), select:not(:disabled), textarea:not([readonly]):not(:disabled), button:not(:disabled)')?.focus({ preventScroll: true })
    }
  }, [open, busy])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      aria-busy={busy}
      className={['app-dialog', wide ? 'app-dialog-wide' : '', className].filter(Boolean).join(' ')}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      onPointerDown={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        backdropPress.current = !busy
          && event.isPrimary
          && event.button === 0
          && event.target === event.currentTarget
          && (event.clientX < rect.left || event.clientX > rect.right
            || event.clientY < rect.top || event.clientY > rect.bottom)
      }}
      onPointerCancel={() => { backdropPress.current = false }}
      onClick={(event) => {
        const beganOnBackdrop = backdropPress.current
        backdropPress.current = false
        if (!beganOnBackdrop || busy || event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right
          || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
      }}>
      {open ? children : null}
    </dialog>
  )
}
