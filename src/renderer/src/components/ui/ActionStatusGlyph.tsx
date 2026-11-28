import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'

const SUCCESS_HOLD_MS = 1200

/** Morphs an action button glyph smoothly from idle -> spinner -> brief success check without layout shift. */
export function ActionStatusGlyph({
  pending,
  idleIcon,
  hasError = false,
  successSignal,
  resetKey,
  className = 'size-3.5',
  successTone = 'status'
}: {
  pending: boolean
  idleIcon?: ReactNode
  /** Suppresses the automatic success morph when pending ends in an error (used when successSignal is omitted). */
  hasError?: boolean
  /** Explicit counter incremented by callers that know the exact async outcome; disables pending->idle auto-detection. */
  successSignal?: number
  /** Resets tracked state when switching worktrees or records so stale completions never flash. */
  resetKey?: string | null
  className?: string
  /** Uses semantic success color by default, or inherits button ink on saturated buttons. */
  successTone?: 'status' | 'inherit'
}): React.JSX.Element | null {
  const [showingSuccess, setShowingSuccess] = useState(false)
  const prevPendingRef = useRef(pending)
  const prevSignalRef = useRef(successSignal ?? 0)
  const prevResetKeyRef = useRef(resetKey)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => () => clearTimer(), [])

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey
      prevPendingRef.current = pending
      prevSignalRef.current = successSignal ?? 0
      clearTimer()
      setShowingSuccess(false)
      return
    }

    if (successSignal !== undefined) {
      const incremented = successSignal > prevSignalRef.current
      prevSignalRef.current = successSignal
      prevPendingRef.current = pending
      if (pending) {
        clearTimer()
        setShowingSuccess(false)
        return
      }
      if (incremented) {
        clearTimer()
        setShowingSuccess(true)
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          setShowingSuccess(false)
        }, SUCCESS_HOLD_MS)
      }
      return
    }

    const finished = prevPendingRef.current && !pending
    prevPendingRef.current = pending
    if (pending) {
      clearTimer()
      setShowingSuccess(false)
      return
    }
    if (finished && !hasError) {
      clearTimer()
      setShowingSuccess(true)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setShowingSuccess(false)
      }, SUCCESS_HOLD_MS)
    }
  }, [hasError, pending, resetKey, successSignal])

  if (pending) {
    return <Loader2 className={cn(className, 'shrink-0 animate-spin')} aria-hidden="true" />
  }
  if (showingSuccess) {
    return (
      <Check
        className={cn(
          className,
          'shrink-0 orca-action-glyph-pop',
          successTone === 'inherit' ? 'text-current' : 'text-status-success'
        )}
        aria-hidden="true"
      />
    )
  }
  return idleIcon ? <>{idleIcon}</> : null
}
