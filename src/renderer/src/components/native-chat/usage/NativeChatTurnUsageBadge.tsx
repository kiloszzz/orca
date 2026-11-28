import { useCallback, useEffect, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  computeTurnCacheHitRate,
  turnUsageTotalInputTokens,
  type AgentSessionTurnUsage
} from '../../../../../shared/agent-session/conversation-context/agent-session-turn-usage'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  formatUsageSharePercent,
  SegmentedUsageMeter,
  type UsageMeterSegment
} from './SegmentedUsageMeter'

const HOVER_OPEN_DELAY_MS = 150
const HOVER_CLOSE_DELAY_MS = 100
const HIGH_CACHE_HIT_PERCENT = 70
const LOW_CACHE_HIT_PERCENT = 30

function useTurnUsagePopoverOpen(): {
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

function formatCachePercent(percent: number): string {
  const fixed = percent.toFixed(1)
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`
}

function TurnUsageRow({
  label,
  tokens,
  shareLabel,
  colorClass,
  locale,
  accent,
  hot,
  dimmed,
  onHoverChange
}: {
  label: string
  tokens: number
  shareLabel: string
  colorClass: string
  locale: string
  accent?: boolean
  hot: boolean
  dimmed: boolean
  onHoverChange: (hovered: boolean) => void
}): React.JSX.Element {
  const exact = tokens.toLocaleString(locale)
  return (
    <li
      onPointerEnter={() => onHoverChange(true)}
      onPointerLeave={() => onHoverChange(false)}
      className={cn(
        '-mx-1.5 flex items-center justify-between gap-2 rounded-md px-1.5 py-0.5 transition-[background-color,opacity] duration-150 motion-reduce:transition-none',
        hot && 'bg-accent text-accent-foreground',
        dimmed && 'opacity-45'
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full transition-transform duration-150 motion-reduce:transition-none',
            colorClass,
            hot && 'scale-125'
          )}
        />
        <span
          className={cn(
            'min-w-0 truncate',
            hot ? 'text-accent-foreground' : 'text-muted-foreground'
          )}
        >
          {label}
        </span>
      </span>
      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
        <span className="text-2xs text-muted-foreground">{shareLabel}</span>
        <span
          title={exact}
          className={cn(
            accent && !hot
              ? 'font-medium text-chat-diff-added'
              : hot
                ? 'text-accent-foreground'
                : 'text-foreground'
          )}
        >
          {exact}
        </span>
      </span>
    </li>
  )
}

/** Compact per-turn token and prompt-cache readout with hover/click breakdown popover. */
export function NativeChatTurnUsageBadge({
  usage
}: {
  usage: AgentSessionTurnUsage
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { open, setOpen, setOpenAfterHover } = useTurnUsagePopoverOpen()
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)
  const cacheHitRate = computeTurnCacheHitRate(usage)
  const totalCompact = formatContextTokenCount(usage.totalTokens)
  const totalExact = usage.totalTokens.toLocaleString(intlLocale)
  const totalInput = turnUsageTotalInputTokens(usage)
  const highCacheHit = cacheHitRate !== null && cacheHitRate >= HIGH_CACHE_HIT_PERCENT
  const lowCacheHit =
    cacheHitRate !== null && cacheHitRate > 0 && cacheHitRate < LOW_CACHE_HIT_PERCENT
  const cachePercentLabel = cacheHitRate !== null ? formatCachePercent(cacheHitRate) : null
  const ariaLabel =
    cachePercentLabel !== null
      ? t(
          'components.native-chat.turnUsage.ariaLabelWithCache',
          'Turn usage: {{total}} tokens, {{rate}} cache hit',
          { total: totalCompact, rate: cachePercentLabel }
        )
      : t('components.native-chat.turnUsage.ariaLabel', 'Turn usage: {{total}} tokens', {
          total: totalCompact
        })

  const breakdownRows: (UsageMeterSegment & { accent?: boolean })[] = []
  if (usage.cachedReadTokens !== undefined) {
    breakdownRows.push({
      key: 'cachedInput',
      label: t('components.native-chat.turnUsage.cachedInput', 'Cached input'),
      value: usage.cachedReadTokens,
      colorClass: 'bg-emerald-500',
      accent: highCacheHit
    })
  }
  if (usage.cachedWriteTokens !== undefined && usage.cachedWriteTokens > 0) {
    breakdownRows.push({
      key: 'cacheWrite',
      label: t('components.native-chat.turnUsage.cacheWrite', 'Cache write'),
      value: usage.cachedWriteTokens,
      colorClass: 'bg-amber-500'
    })
  }
  breakdownRows.push({
    key: 'input',
    label:
      usage.cachedReadTokens !== undefined
        ? t('components.native-chat.turnUsage.uncachedInput', 'Uncached input')
        : t('components.native-chat.turnUsage.input', 'Input'),
    value: usage.inputTokens,
    colorClass: 'bg-blue-500'
  })
  breakdownRows.push({
    key: 'output',
    label: t('components.native-chat.turnUsage.output', 'Output'),
    value: usage.outputTokens,
    colorClass: 'bg-purple-500'
  })
  if (usage.reasoningTokens !== undefined && usage.reasoningTokens > 0) {
    breakdownRows.push({
      key: 'reasoning',
      label: t('components.native-chat.turnUsage.reasoning', 'Reasoning'),
      value: usage.reasoningTokens,
      colorClass: 'bg-indigo-400'
    })
  }
  const meterTotal = Math.max(
    usage.totalTokens,
    breakdownRows.reduce((sum, row) => sum + row.value, 0)
  )
  const hoveredSegment = hoveredKey
    ? (breakdownRows.find((row) => row.key === hoveredKey) ?? null)
    : null

  return (
    <div
      className="flex items-center"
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
            aria-label={ariaLabel}
            aria-expanded={open}
            data-native-chat-turn-usage={usage.totalTokens}
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs whitespace-nowrap tabular-nums text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            // Read-only readout: clicking must not steal focus from the composer.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault()
              setOpen(true)
            }}
          >
            <span>
              {cachePercentLabel !== null
                ? totalCompact
                : t('components.native-chat.turnUsage.inlineTokens', '{{total}} tokens', {
                    total: totalCompact
                  })}
            </span>
            {cachePercentLabel !== null ? (
              <>
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
                <span className={cn(highCacheHit && 'text-chat-diff-added')}>
                  {t('components.native-chat.turnUsage.inlineCache', '{{rate}} cache', {
                    rate: cachePercentLabel
                  })}
                </span>
              </>
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={ariaLabel}
          side="top"
          align="start"
          sideOffset={8}
          className="w-64"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div className="p-3.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">
                {t('components.native-chat.turnUsage.title', 'Turn usage')}
              </span>
              <span title={totalExact} className="font-medium tabular-nums text-foreground">
                {t('components.native-chat.turnUsage.totalTokens', '{{total}} tokens', {
                  total: totalCompact
                })}
              </span>
            </div>
            <div className="mt-2.5 rounded-md bg-muted/50 px-2.5 py-2">
              {cacheHitRate !== null && cachePercentLabel !== null ? (
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    {t('components.native-chat.turnUsage.cacheHitRate', 'Cache hit rate')}
                  </span>
                  <span
                    className={cn(
                      'font-medium tabular-nums',
                      highCacheHit
                        ? 'text-chat-diff-added'
                        : lowCacheHit
                          ? 'text-chat-warning'
                          : 'text-foreground'
                    )}
                  >
                    {cachePercentLabel}
                  </span>
                </div>
              ) : null}
              <SegmentedUsageMeter
                segments={breakdownRows}
                total={meterTotal}
                ariaLabel={
                  cachePercentLabel !== null
                    ? t(
                        'components.native-chat.turnUsage.cacheHitProgress',
                        'Cache hit rate {{rate}}',
                        { rate: cachePercentLabel }
                      )
                    : ariaLabel
                }
                hoveredKey={hoveredKey}
                onHoverKey={setHoveredKey}
                className={cacheHitRate !== null ? 'mt-2' : undefined}
              />
              {hoveredSegment ? (
                <p className="mt-1.5 flex items-baseline justify-between gap-2 text-2xs tabular-nums">
                  <span className="truncate font-medium text-foreground">
                    {hoveredSegment.label}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {formatUsageSharePercent(hoveredSegment.value, meterTotal)}
                  </span>
                </p>
              ) : cacheHitRate !== null ? (
                <p className="mt-1.5 text-2xs tabular-nums text-muted-foreground">
                  {t(
                    'components.native-chat.turnUsage.cacheSummary',
                    '{{cached}} / {{input}} input tokens cached',
                    {
                      cached: formatContextTokenCount(usage.cachedReadTokens ?? 0),
                      input: formatContextTokenCount(totalInput)
                    }
                  )}
                </p>
              ) : null}
            </div>
            <ul className="mt-3 space-y-1 border-t border-border pt-2.5 text-xs">
              {breakdownRows.map((row) => (
                <TurnUsageRow
                  key={row.key}
                  label={row.label}
                  tokens={row.value}
                  shareLabel={formatUsageSharePercent(row.value, meterTotal)}
                  colorClass={row.colorClass}
                  locale={intlLocale}
                  accent={row.accent}
                  hot={hoveredKey === row.key}
                  dimmed={hoveredKey !== null && hoveredKey !== row.key}
                  onHoverChange={(hovered) => setHoveredKey(hovered ? row.key : null)}
                />
              ))}
            </ul>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
