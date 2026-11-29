import { Brain, Loader2 } from 'lucide-react'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { normalizeWorkspaceMemorySettings } from '../../../../../shared/workspace-memory/workspace-memory-types'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  openWorkspaceMemoryDrawer,
  useIsWorkspaceMemoryDistilling
} from './workspace-memory-drawer-state'

export function WorkspaceMemoryHeaderButton({
  workspaceId,
  sessionId,
  hostId
}: {
  workspaceId: string
  sessionId?: string
  hostId?: ExecutionHostId | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const enabled = useAppStore(
    (state) => normalizeWorkspaceMemorySettings(state.settings?.workspaceMemory).enabled
  )
  const distilling = useIsWorkspaceMemoryDistilling(workspaceId)
  if (!enabled) {
    return null
  }
  const label = distilling
    ? t('components.native-chat.workspaceMemory.distillingTooltip', 'Distilling workspace memory…')
    : t('components.native-chat.workspaceMemory.openButton', 'Workspace memory')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="pane-title"
          size="icon-xs"
          aria-label={label}
          aria-busy={distilling || undefined}
          onClick={(event) => {
            event.stopPropagation()
            openWorkspaceMemoryDrawer({ workspaceId, sessionId, hostId })
          }}
        >
          {distilling ? <Loader2 className="size-3 animate-spin" /> : <Brain className="size-3" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
