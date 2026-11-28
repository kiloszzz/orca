import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/class-names'

type RollDirection = 'up' | 'down'

type RollState = {
  value: string
  numeric: number | null
  seq: number
  direction: RollDirection
}

function parseNumericValue(value: number | string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  const match = value.match(/-?\d+/)
  return match ? Number(match[0]) : null
}

/** Clips and vertically rolls a compact counter whenever its value changes after mount. */
export function RollingCount({
  value,
  className,
  innerClassName
}: {
  value: number | string
  className?: string
  innerClassName?: string
}): React.JSX.Element {
  const serialized = String(value)
  const numeric = parseNumericValue(value)
  const [roll, setRoll] = useState<RollState>(() => ({
    value: serialized,
    numeric,
    seq: 0,
    direction: 'up'
  }))
  const prevRef = useRef<{ value: string; numeric: number | null }>({
    value: serialized,
    numeric
  })

  useEffect(() => {
    const prev = prevRef.current
    if (prev.value === serialized) {
      return
    }
    const direction: RollDirection =
      prev.numeric !== null && numeric !== null && numeric < prev.numeric ? 'down' : 'up'
    prevRef.current = { value: serialized, numeric }
    setRoll((current) => ({
      value: serialized,
      numeric,
      seq: current.seq + 1,
      direction
    }))
  }, [numeric, serialized])

  return (
    <span className={cn('inline-flex overflow-hidden align-bottom tabular-nums', className)}>
      <span
        key={roll.seq}
        className={cn(
          'inline-block',
          roll.seq > 0 && (roll.direction === 'up' ? 'orca-roll-in-up' : 'orca-roll-in-down'),
          innerClassName
        )}
      >
        {serialized}
      </span>
    </span>
  )
}
