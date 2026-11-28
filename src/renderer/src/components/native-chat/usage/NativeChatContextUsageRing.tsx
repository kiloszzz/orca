import { useCallback, useEffect, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  contextUsageRingReadout,
  formatContextTokenCount,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import { SegmentedUsageMeter, type UsageMeterSegment } from './SegmentedUsageMeter'

const CONTEXT_SEGMENT_COLORS = [
  'bg-blue-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-purple-500',
  'bg-cyan-500',
  'bg-rose-400'
] as const

const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
/** Long enough that a pointer crossing the ring toward dictation doesn't flash the card. */
const HOVER_OPEN_DELAY_MS = 150
/** Long enough for the pointer to cross the gap between the ring and the card. */
const HOVER_CLOSE_DELAY_MS = 100

/** Card open state where only mouse hover waits, to open and to close; any explicit change drops a pending hover. */
function useContextCardOpen(): {
  open: boolean
  setOpen: (next: boolean) => void
  setOpenAfterHover: (next: boolean) => void
} {
  const [open, setOpenState] = useState(false)
  const cancelPendingHover = useRef<(() => void) | null>(null)
  const dropPendingHover = useCallback((): void => {
    cancelPendingHover.current?.()
    cancelPendingHover.current = null
  }, [])
  useEffect(() => dropPendingHover, [dropPendingHover])
  const setOpen = useCallback(
    (next: boolean): void => {
      dropPendingHover()
      setOpenState(next)
    },
    [dropPendingHover]
  )
  const setOpenAfterHover = useCallback(
    (next: boolean): void => {
      dropPendingHover()
      // The card isn't mounted yet, so its own Escape handling can't cancel a pending open.
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          dropPendingHover()
        }
      }
      const timer = setTimeout(
        () => setOpen(next),
        next ? HOVER_OPEN_DELAY_MS : HOVER_CLOSE_DELAY_MS
      )
      document.addEventListener('keydown', onKeyDown, true)
      cancelPendingHover.current = () => {
        clearTimeout(timer)
        document.removeEventListener('keydown', onKeyDown, true)
      }
    },
    [dropPendingHover, setOpen]
  )
  return { open, setOpen, setOpenAfterHover }
}

/** Deferred rows sit outside the window, so they show tokens rather than a share of it. */
function ContextUsageRowList({
  rows,
  className,
  colorByKey,
  hoveredKey,
  onHoverKey
}: {
  rows: ReturnType<typeof keyContextUsageRows>
  className: string
  colorByKey?: ReadonlyMap<string, string>
  hoveredKey?: string | null
  onHoverKey?: (key: string | null) => void
}): React.JSX.Element {
  return (
    <ul className={cn('space-y-0.5 text-xs', className)}>
      {rows.map(({ key, row }) => {
        const swatch = colorByKey?.get(key)
        const hot = hoveredKey === key
        const dimmed = Boolean(swatch) && hoveredKey != null && !hot
        return (
          <li
            key={key}
            onPointerEnter={swatch && onHoverKey ? () => onHoverKey(key) : undefined}
            onPointerLeave={swatch && onHoverKey ? () => onHoverKey(null) : undefined}
            className={cn(
              '-mx-1.5 flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5 transition-[background-color,opacity] duration-150 motion-reduce:transition-none',
              hot && 'bg-accent text-accent-foreground',
              dimmed && 'opacity-45'
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {swatch ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2 shrink-0 rounded-full transition-transform duration-150 motion-reduce:transition-none',
                    swatch,
                    hot && 'scale-125'
                  )}
                />
              ) : null}
              <span
                className={cn(
                  'min-w-0 truncate',
                  hot
                    ? 'text-accent-foreground'
                    : row.deferred
                      ? 'text-muted-foreground'
                      : 'text-foreground'
                )}
              >
                {row.name}
              </span>
            </span>
            <span
              className={cn(
                'shrink-0 tabular-nums',
                hot ? 'text-accent-foreground' : 'text-muted-foreground'
              )}
            >
              {row.deferred ? formatContextTokenCount(row.tokens) : `${row.percentage}%`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Composer ring for context-window usage; hover, click, tap, or Enter shows the provider's breakdown. */
export function NativeChatContextUsageRing({
  usage
}: {
  usage: NativeChatContextUsageSummary
}): React.JSX.Element {
  const t = useTranslate()
  const { filled, warning, critical, used, window } = contextUsageRingReadout(usage)
  const label = t(
    'components.native-chat.contextUsage.label',
    'Context {{used}} of {{window}} tokens, {{percent}}% used',
    { used, window, percent: String(usage.percentage) }
  )
  const { open, setOpen, setOpenAfterHover } = useContextCardOpen()
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const rows = keyContextUsageRows(usage.rows)
  const counted = rows.filter(({ row }) => !row.deferred)
  const deferred = rows.filter(({ row }) => row.deferred)
  const countedColorByKey = new Map(
    counted.map(({ key }, index) => [
      key,
      CONTEXT_SEGMENT_COLORS[index % CONTEXT_SEGMENT_COLORS.length]
    ])
  )
  const fallbackColorClass = critical ? 'bg-destructive' : warning ? 'bg-amber-500' : 'bg-blue-500'
  const segments: UsageMeterSegment[] =
    counted.length > 0
      ? counted.map(({ key, row }) => ({
          key,
          label: row.name,
          value: row.percentage,
          colorClass: countedColorByKey.get(key) ?? fallbackColorClass
        }))
      : [
          {
            key: 'used',
            label: t('components.native-chat.contextUsage.title', 'Context'),
            value: filled,
            colorClass: fallbackColorClass
          }
        ]
  return (
    <div
      className="flex"
      // Only mouse hover drives delays; touch leaves before click, and portal entry must cancel pending close.
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          setOpenAfterHover(true)
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setOpenAfterHover(false)
        }
      }}
      onContextMenu={() => setOpen(false)}
    >
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setHoveredKey(null)
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-native-chat-context-usage={usage.percentage}
            data-native-chat-context-usage-estimated={usage.estimated ? 'true' : undefined}
            className={cn(
              'flex h-7 items-center justify-center gap-1.5 rounded-md px-1.5 text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:px-2.5',
              warning && 'text-chat-warning',
              critical && 'text-destructive'
            )}
            // A read-only readout: clicking it must not pull focus out of the composer.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              // Open, never toggle: a hover already opened it, and a click must not close it.
              event.preventDefault()
              setOpen(true)
            }}
          >
            <svg
              width={RING_SIZE}
              height={RING_SIZE}
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
              aria-hidden="true"
              className="shrink-0 -rotate-90"
            >
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth={RING_STROKE}
                className="opacity-25"
              />
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE * (1 - filled / 100)}
                className="transition-[stroke-dashoffset] duration-300 ease-[cubic-bezier(0.22,1.12,0.36,1)] motion-reduce:transition-none"
              />
            </svg>
            <span aria-hidden="true" className="text-xs whitespace-nowrap tabular-nums">
              {`${usage.percentage}% · ${used}`}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={label}
          side="top"
          align="end"
          sideOffset={8}
          className="w-72"
          onOpenAutoFocus={(event) => event.preventDefault()}
          // Closing on pointer leave or Escape would otherwise focus the ring and strand typing.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div className="p-4">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">
                {t('components.native-chat.contextUsage.title', 'Context')}
              </span>
              <span className="tabular-nums text-muted-foreground">
                {used}/{window}
              </span>
            </div>
            <SegmentedUsageMeter
              segments={segments}
              total={100}
              ariaLabel={label}
              hoveredKey={hoveredKey}
              onHoverKey={setHoveredKey}
              className="mt-2.5"
            />
            {counted.length > 0 ? (
              <ContextUsageRowList
                rows={counted}
                className="mt-3"
                colorByKey={countedColorByKey}
                hoveredKey={hoveredKey}
                onHoverKey={setHoveredKey}
              />
            ) : null}
            {deferred.length > 0 ? (
              <div className="mt-3 border-t border-border pt-3">
                <p className="text-2xs text-muted-foreground">
                  {t(
                    'components.native-chat.contextUsage.deferredNote',
                    'Loaded on demand. Not counted in the used total.'
                  )}
                </p>
                <ContextUsageRowList rows={deferred} className="mt-2" />
              </div>
            ) : null}
            {usage.estimated ? (
              <p className="mt-3 text-2xs text-muted-foreground">
                {t(
                  'components.native-chat.contextUsage.estimated',
                  'Estimated from the last response.'
                )}
              </p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
