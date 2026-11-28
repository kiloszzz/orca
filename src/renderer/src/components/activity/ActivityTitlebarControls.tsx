import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bell } from 'lucide-react'

import { useAppStore } from '@/store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { RollingCount } from '@/components/ui/RollingCount'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useActivityUnreadCount } from './events/useActivityUnreadCount'
import { useTranslate } from '@/i18n/use-translate'

const BELL_RING_MS = 560

export function ActivityTitlebarControls(): React.JSX.Element {
  const t = useTranslate()
  const unreadCount = useActivityUnreadCount()
  const closeActivityPage = useAppStore((s) => s.closeActivityPage)
  const [ringing, setRinging] = useState(false)
  const prevUnreadRef = useRef(unreadCount)

  useEffect(() => {
    const increased = unreadCount > prevUnreadRef.current
    prevUnreadRef.current = unreadCount
    if (!increased) {
      return
    }
    setRinging(true)
    const timer = setTimeout(() => setRinging(false), BELL_RING_MS)
    return () => clearTimeout(timer)
  }, [unreadCount])

  const unreadText = t(
    'auto.components.activity.ActivityTitlebarControls.unreadCount',
    '{{count}} unread',
    {
      count: unreadCount,
      defaultValue_one: '{{count}} unread'
    }
  )

  return (
    <div className="flex h-full min-w-0 flex-1 items-center gap-3 border-l border-border px-3">
      <div
        className="orca-bell-host flex min-w-0 items-center gap-2"
        data-bell-ring={ringing ? 'true' : undefined}
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {/* Activity hides sidebar navigation, so provide a dedicated Back action as Settings does. */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={closeActivityPage}
              aria-label={t(
                'auto.components.activity.ActivityTitlebarControls.dc708f3eff',
                'Close agents'
              )}
            >
              <ArrowLeft className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.components.activity.ActivityTitlebarControls.dc708f3eff', 'Close agents')}
          </TooltipContent>
        </Tooltip>
        <Bell className="orca-bell-icon size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate text-xs font-medium">
          {t('auto.components.activity.ActivityTitlebarControls.d6a8de3934', 'agents')}
        </span>
        <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal">
          <RollingCount value={unreadText} />
        </Badge>
      </div>
    </div>
  )
}
