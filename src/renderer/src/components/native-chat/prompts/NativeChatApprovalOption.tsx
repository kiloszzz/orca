import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { NativeChatShimmerText } from '../messages/reasoning/NativeChatShimmerText'

const HOLD_CONFIRM_MS = 900

type NativeChatApprovalOptionProps = {
  label: string
  /** The card's default answer: filled, and focused as the card opens. */
  primary: boolean
  /** The request's text: focus starts on the default answer, past it. */
  describedBy?: string
  /** A sign-in request's secondary answer reads as a quiet link. */
  urlRequest: boolean
  quiet: boolean
  disabled: boolean
  sending: boolean
  /** Require a 900ms press-and-hold fill before firing destructive approvals. */
  requireHold?: boolean
  onClick: () => void
}

function HoldToConfirmApprovalButton({
  label,
  primary,
  describedBy,
  quiet,
  disabled,
  sending,
  onConfirm
}: {
  label: string
  primary: boolean
  describedBy?: string
  quiet: boolean
  disabled: boolean
  sending: boolean
  onConfirm: () => void
}): React.JSX.Element {
  const [holding, setHolding] = useState(false)
  const timerRef = useRef<number | null>(null)

  const cancelHold = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setHolding(false)
  }, [])

  useEffect(() => cancelHold, [cancelHold])

  const startHold = useCallback(() => {
    if (disabled || sending) {
      return
    }
    cancelHold()
    setHolding(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setHolding(false)
      onConfirm()
    }, HOLD_CONFIRM_MS)
  }, [cancelHold, disabled, onConfirm, sending])

  return (
    <button
      type="button"
      data-native-chat-prompt-card-focus-target={primary || undefined}
      data-native-chat-approval-hold="true"
      aria-describedby={primary ? describedBy : undefined}
      aria-label={label}
      title={label}
      disabled={disabled}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button === 0) {
          startHold()
        }
      }}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onBlur={cancelHold}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault()
          startHold()
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          cancelHold()
        }
      }}
      className={cn(
        'relative select-none overflow-hidden rounded-md border border-destructive/30 bg-destructive/12 text-destructive transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive disabled:pointer-events-none disabled:opacity-50',
        quiet ? 'h-6 px-2.5 text-xs font-semibold' : 'px-4 py-1.5 text-sm font-semibold'
      )}
    >
      {sending ? (
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          <NativeChatShimmerText text={label} />
        </span>
      ) : (
        <>
          <span>{label}</span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-destructive text-destructive-foreground motion-reduce:transition-none"
            style={{
              clipPath: holding ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
              transition: holding
                ? `clip-path ${HOLD_CONFIRM_MS}ms linear`
                : 'clip-path 200ms cubic-bezier(0.23, 1, 0.32, 1)'
            }}
          >
            {label}
          </span>
        </>
      )}
    </button>
  )
}

export function NativeChatApprovalOption({
  label,
  primary,
  describedBy,
  urlRequest,
  quiet,
  disabled,
  sending,
  requireHold = false,
  onClick
}: NativeChatApprovalOptionProps): React.JSX.Element {
  if (requireHold && primary) {
    return (
      <HoldToConfirmApprovalButton
        label={label}
        primary={primary}
        describedBy={describedBy}
        quiet={quiet}
        disabled={disabled}
        sending={sending}
        onConfirm={onClick}
      />
    )
  }

  return (
    <button
      type="button"
      data-native-chat-prompt-card-focus-target={primary || undefined}
      aria-describedby={primary ? describedBy : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-md transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100',
        quiet ? 'h-6 px-2.5 text-xs font-medium' : 'px-4 py-1.5 text-sm font-semibold',
        primary
          ? 'bg-primary text-primary-foreground hover:bg-primary/90'
          : urlRequest
            ? 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            : quiet
              ? 'bg-chat-foreground/5 text-chat-foreground hover:bg-chat-foreground/10'
              : 'border border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground'
      )}
    >
      {sending ? (
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          <NativeChatShimmerText text={label} />
        </span>
      ) : (
        label
      )}
    </button>
  )
}
