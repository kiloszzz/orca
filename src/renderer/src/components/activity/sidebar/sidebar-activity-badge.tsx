import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'

const BELL_RING_MS = 560

export type SidebarActivityCounts = { attention: number; working: number }

/** "Needs You: 3" / "Working: 2"; null when nothing is waiting or working, so the bell stays plain. */
export function useSidebarActivitySummary(counts: SidebarActivityCounts): string | null {
  const t = useTranslate()
  if (counts.attention > 0) {
    return `${t('dashboardPopout.bucket.attention', 'Needs You')}: ${counts.attention}`
  }
  if (counts.working > 0) {
    return `${t('dashboardPopout.bucket.working', 'Working')}: ${counts.working}`
  }
  return null
}

function parseSummaryCount(summary: string | null): number {
  if (!summary) {
    return 0
  }
  const match = summary.match(/(\d+)\s*$/)
  return match ? Number(match[1]) : 1
}

/** The bell's dot; the count lives in the tooltip and in this screen-reader text. */
export function SidebarActivityBadge({
  summary
}: {
  summary: string | null
}): React.JSX.Element | null {
  const [ringing, setRinging] = useState(false)
  const prevRef = useRef<{ summary: string | null; count: number }>({
    summary,
    count: parseSummaryCount(summary)
  })

  useEffect(() => {
    const count = parseSummaryCount(summary)
    const prev = prevRef.current
    const increased = summary !== null && (prev.summary === null || count > prev.count)
    prevRef.current = { summary, count }
    if (!increased) {
      return
    }
    setRinging(true)
    const timer = setTimeout(() => setRinging(false), BELL_RING_MS)
    return () => clearTimeout(timer)
  }, [summary])

  if (!summary) {
    return null
  }
  return (
    <>
      <span className="sr-only">{summary}</span>
      <span
        aria-hidden
        data-bell-ring={ringing ? 'true' : undefined}
        // Ringed in the header's color so it reads as cut out of the bell.
        className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-activity-bell-dot ring-2 ring-worktree-sidebar"
      />
    </>
  )
}
