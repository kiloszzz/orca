import { cn } from '@/lib/class-names'

export type UsageMeterSegment = {
  key: string
  label: string
  value: number
  colorClass: string
}

export function formatUsageSharePercent(value: number, total: number): string {
  if (total <= 0 || value <= 0) {
    return '0%'
  }
  const pct = (value / total) * 100
  if (pct < 0.1) {
    return '<0.1%'
  }
  const fixed = pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`
}

/** Segmented color bar with smooth width transitions and bidirectional hover emphasis. */
export function SegmentedUsageMeter({
  segments,
  total,
  ariaLabel,
  hoveredKey,
  onHoverKey,
  className
}: {
  segments: readonly UsageMeterSegment[]
  total: number
  ariaLabel: string
  hoveredKey: string | null
  onHoverKey: (key: string | null) => void
  className?: string
}): React.JSX.Element {
  const visible = segments.filter((segment) => segment.value > 0)
  const hasHover = hoveredKey !== null

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={cn(
        'flex h-2 w-full items-stretch gap-[2px] rounded-full bg-foreground/[0.08] p-[1px]',
        className
      )}
    >
      {visible.map((segment) => {
        const rawPct = total > 0 ? (segment.value / total) * 100 : 0
        const basisPct = Math.min(100, Math.max(2, rawPct))
        const hot = hoveredKey === segment.key
        return (
          <div
            key={segment.key}
            title={`${segment.label}: ${formatUsageSharePercent(segment.value, total)}`}
            onPointerEnter={() => onHoverKey(segment.key)}
            onPointerLeave={() => onHoverKey(null)}
            style={{ flexBasis: `${basisPct}%` }}
            className={cn(
              'h-full min-w-[4px] shrink grow-0 cursor-pointer rounded-full transition-[flex-basis,transform,opacity,filter] duration-300 ease-[cubic-bezier(0.22,1.12,0.36,1)] motion-reduce:transition-none',
              segment.colorClass,
              hasHover && !hot && 'scale-y-[0.85] opacity-35',
              hot && 'z-[1] scale-y-[1.35] brightness-110'
            )}
          />
        )
      })}
    </div>
  )
}
