import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowUpRight, CheckCircle2, ShieldAlert, X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  useBackgroundAgentIslandEvent,
  type BackgroundAgentIslandEvent
} from './use-background-agent-island-event'

const HOVER_LEAVE_MIN_DELAY_MS = 1_500

function statusLabelForEvent(
  event: BackgroundAgentIslandEvent,
  t: ReturnType<typeof useTranslate>
): string {
  if (event.kind === 'attention') {
    return event.state === 'blocked'
      ? t('auto.components.activity.ActivityPrototypePage.state.blocked', 'Blocked')
      : t('auto.components.activity.ActivityPrototypePage.state.permission', 'Needs attention')
  }
  if (event.kind === 'failed') {
    return t('auto.components.activity.ActivityPrototypePage.state.failed', 'Failed')
  }
  return t('auto.components.activity.ActivityPrototypePage.state.done', 'Done')
}

function IslandCard({
  event,
  hidden,
  statusLabel,
  openLabel,
  dismissLabel,
  onOpen,
  onDismiss
}: {
  event: BackgroundAgentIslandEvent
  hidden: boolean
  statusLabel: string
  openLabel: string
  dismissLabel: string
  onOpen: (event: BackgroundAgentIslandEvent) => void
  onDismiss: (id: string) => void
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [hovered, setHovered] = useState(false)
  const remainingRef = useRef(event.durationMs ?? 0)
  const startedAtRef = useRef(0)

  useEffect(() => {
    setExpanded(false)
    remainingRef.current = event.durationMs ?? 0
  }, [event.id, event.durationMs])

  useEffect(() => {
    if (event.durationMs === null || hidden || hovered || expanded) {
      return
    }
    const delay = Math.max(HOVER_LEAVE_MIN_DELAY_MS, remainingRef.current)
    startedAtRef.current = Date.now()
    const timer = setTimeout(() => {
      onDismiss(event.id)
    }, delay)
    return () => {
      clearTimeout(timer)
      const elapsed = Date.now() - startedAtRef.current
      remainingRef.current = Math.max(0, remainingRef.current - elapsed)
    }
  }, [event.durationMs, event.id, expanded, hidden, hovered, onDismiss])

  const isAttention = event.kind === 'attention'
  const isFailed = event.kind === 'failed'

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(keyEvent) => {
        if (keyEvent.key === 'Escape') {
          keyEvent.stopPropagation()
          onDismiss(event.id)
        }
      }}
      className={cn(
        'orca-island-enter pointer-events-auto overflow-hidden border bg-popover/95 text-popover-foreground shadow-floating backdrop-blur-md transition-[max-width,border-radius,border-color] duration-250 ease-out motion-reduce:transition-none',
        expanded ? 'w-full max-w-[340px] rounded-2xl' : 'max-w-[336px] rounded-full',
        isAttention
          ? 'border-agent-question/45'
          : isFailed
            ? 'border-destructive/45'
            : 'border-border'
      )}
    >
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-2.5">
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
        >
          <span
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded-full',
              isAttention
                ? 'bg-agent-question/18 text-agent-question'
                : isFailed
                  ? 'bg-destructive/15 text-destructive'
                  : 'bg-status-success-background text-status-success'
            )}
            aria-hidden="true"
          >
            {isAttention ? (
              <ShieldAlert className="size-3" />
            ) : isFailed ? (
              <AlertTriangle className="size-3" />
            ) : (
              <CheckCircle2 className="size-3" />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs leading-tight">
            <span className="font-semibold text-foreground">{event.workspaceName}</span>
            <span className="mx-1 text-muted-foreground">·</span>
            <span
              className={cn(
                isAttention
                  ? 'text-agent-question-text'
                  : isFailed
                    ? 'text-destructive'
                    : 'text-muted-foreground'
              )}
            >
              {statusLabel}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => onOpen(event)}
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isAttention
              ? 'bg-agent-question/18 text-agent-question-text hover:bg-agent-question/28'
              : 'bg-foreground/10 text-foreground hover:bg-foreground/16'
          )}
        >
          <span>{openLabel}</span>
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDismiss(event.id)}
          aria-label={dismissLabel}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      </div>

      {expanded ? (
        <div className="border-t border-border/60 px-3 py-2 text-xs">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate font-medium text-foreground/90">{event.agentName}</span>
            <span className="shrink-0">{statusLabel}</span>
          </div>
          {event.detail ? (
            <p className="mt-1 line-clamp-2 break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
              {event.detail}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Top-center event island below the tab bar:
 * persistent attention pills stack downward, while a single transient slot shows done/failed updates.
 */
export function BackgroundAgentEventIsland({
  hidden = false
}: {
  hidden?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const { attentionEvents, transientEvent, dismissEvent, dismissTransient, openEvent } =
    useBackgroundAgentIslandEvent()

  // Global Escape only dismisses the ephemeral done/failed toast so terminal/chat Esc never clears persistent approvals.
  useEffect(() => {
    if (!transientEvent || hidden) {
      return
    }
    const onKeyDown = (keyEvent: KeyboardEvent): void => {
      if (keyEvent.key === 'Escape') {
        dismissTransient()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dismissTransient, hidden, transientEvent])

  if (hidden || (attentionEvents.length === 0 && !transientEvent)) {
    return null
  }

  const openLabel = t('auto.components.activity.ActivityThreadContextMenu.open', 'Open')
  const dismissLabel = t('components.native-chat.notices.dismiss', 'Dismiss')

  return (
    <div
      data-background-agent-island=""
      className="pointer-events-none absolute inset-x-0 top-[calc(var(--app-header-height)+0.5rem)] z-30 flex flex-col items-center gap-1.5 px-4"
    >
      {attentionEvents.map((item) => (
        <IslandCard
          key={item.paneKey}
          event={item}
          hidden={hidden}
          statusLabel={statusLabelForEvent(item, t)}
          openLabel={openLabel}
          dismissLabel={dismissLabel}
          onOpen={openEvent}
          onDismiss={dismissEvent}
        />
      ))}
      {transientEvent ? (
        <IslandCard
          key={transientEvent.id}
          event={transientEvent}
          hidden={hidden}
          statusLabel={statusLabelForEvent(transientEvent, t)}
          openLabel={openLabel}
          dismissLabel={dismissLabel}
          onOpen={openEvent}
          onDismiss={dismissEvent}
        />
      ) : null}
    </div>
  )
}
