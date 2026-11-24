import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsyncForm(open: boolean) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  useEffect(() => { if (open) setError(null) }, [open])
  const submit = useCallback(async (work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try { await work() }
    catch (error) { setError(error instanceof Error ? error.message : 'Something went wrong. Please try again.') }
    finally { running.current = false; setBusy(false) }
  }, [])
  return { busy, error, submit, setError }
}
