import { Brain } from 'lucide-react'
import type { WorkspaceMemoryNote } from '../../../../../shared/workspace-memory/workspace-memory-note'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatEventRow } from '../messages/events/NativeChatEventRow'
import { openWorkspaceMemoryDrawer } from './workspace-memory-drawer-state'

export function WorkspaceMemoryNoticePill({
  note,
  timestamp = null
}: {
  note: WorkspaceMemoryNote
  timestamp?: number | null
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    note.mode === 'sync'
      ? (note.added ?? 0) > 0 || (note.removed ?? 0) > 0
        ? t(
            'components.native-chat.workspaceMemory.pillSyncedDelta',
            'Workspace memory updated (+{{added}} / -{{removed}})',
            { added: note.added ?? 0, removed: note.removed ?? 0 }
          )
        : t(
            'components.native-chat.workspaceMemory.pillSyncedFull',
            'Workspace memory synced ({{lines}} lines)',
            { lines: note.lineCount }
          )
      : t(
          'components.native-chat.workspaceMemory.pillLoaded',
          'Workspace memory loaded ({{lines}} lines)',
          { lines: note.lineCount }
        )

  return (
    <NativeChatEventRow icon={<Brain aria-hidden className="size-3.5" />} timestamp={timestamp}>
      <button
        type="button"
        onClick={() => openWorkspaceMemoryDrawer({ workspaceId: note.workspaceId })}
        className="truncate rounded-sm text-left hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
      </button>
    </NativeChatEventRow>
  )
}
