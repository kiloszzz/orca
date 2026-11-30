import { useCallback, useMemo } from 'react'
import { Eye, EyeOff, MessageSquare, SlidersHorizontal } from 'lucide-react-native'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { withoutNativeChatVisualDirectiveLines } from '../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import { listedAgentVerdict } from '../../agents/agent-list-rows'
import { sendAgentActivity } from '../../agents/use-agent-activity-writes'
import type { ActionSheetAction } from '../../components/sheets/ActionSheetModal'
import { useNow } from '../../hooks/use-now'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { agentDisplayLabel } from '../../worktree/agent-lineage/agent-row-display'
import { isSameWorktreeRow } from '../../worktree/row-presentation/worktree-host-row-identity'
import type { Worktree } from '../../worktree/workspace-list/workspace-list-types'
import type { HostScreenController } from '../use-host-screen-controller'
import type { HostAgentActionTarget } from '../use-host-screen-state'

function patchAgentUnreadInRows(
  rows: readonly Worktree[],
  worktree: Worktree,
  paneKey: string,
  unread: boolean
): Worktree[] {
  return rows.map((row) => {
    if (!isSameWorktreeRow(row, worktree) || !row.agents) {
      return row
    }
    return {
      ...row,
      agents: row.agents.map((entry) =>
        entry.paneKey === paneKey && entry.activity?.listed === true
          ? { ...entry, activity: { ...entry.activity, unread } }
          : entry
      )
    }
  })
}

export function useHostAgentRowActions(args: {
  controller: HostScreenController
  target: HostAgentActionTarget | null
  onOpenWorkspaceActions: (worktree: Worktree) => void
  onClose: () => void
}): {
  title: string
  subtitle: string
  actions: ActionSheetAction[]
} {
  const { controller, target, onOpenWorkspaceActions, onClose } = args
  const { actions, catalog, client, connState, state } = controller
  const t = useMobileTranslation()
  const now = useNow(30_000, target !== null)

  const patchAgentUnread = useCallback(
    (worktree: Worktree, paneKey: string, unread: boolean) => {
      const apply = (rows: readonly Worktree[]) =>
        patchAgentUnreadInRows(rows, worktree, paneKey, unread)
      if (worktree.hostId?.startsWith('runtime:')) {
        state.setServerWorkspaces((prev) => ({ ...prev, worktrees: apply(prev.worktrees) }))
        return
      }
      state.setWorktrees(apply)
      state.setLastKnownWorktrees(apply)
    },
    [state]
  )

  const setAgentUnread = useCallback(
    async (worktree: Worktree, agent: RuntimeWorktreeAgentRow, unread: boolean) => {
      if (!client || connState !== 'connected') {
        return
      }
      const previousUnread = listedAgentVerdict(agent)?.unread === true
      patchAgentUnread(worktree, agent.paneKey, unread)
      try {
        await sendAgentActivity(client, [agent.paneKey], { unread })
        void catalog.fetchWorktrees()
      } catch {
        patchAgentUnread(worktree, agent.paneKey, previousUnread)
        void catalog.fetchWorktrees()
      }
    },
    [catalog, client, connState, patchAgentUnread]
  )

  return useMemo(() => {
    if (!target) {
      return { title: '', subtitle: '', actions: [] }
    }
    const { worktree, agent } = target
    const verdict = listedAgentVerdict(agent)
    const reply = agent.lastAssistantMessage
    const cleanedAgent = reply
      ? { ...agent, lastAssistantMessage: withoutNativeChatVisualDirectiveLines(reply) }
      : agent
    const title = verdict?.title.trim() || agentDisplayLabel(cleanedAgent, now, t)
    const subtitle = worktree.displayName || worktree.repo
    const isUnread = verdict?.unread === true
    const offline = connState !== 'connected' || !client

    const menu: ActionSheetAction[] = [
      {
        id: 'openAgent',
        label: t('agents.actions.open', 'Open'),
        icon: MessageSquare,
        disabled: offline,
        hint: offline ? t('agents.actions.offlineHint', 'Its desktop is offline.') : undefined,
        onPress: () => {
          onClose()
          actions.openWorktreeSession(worktree, agent.paneKey)
        }
      },
      ...(verdict
        ? [
            {
              id: 'toggleAgentRead',
              label: isUnread
                ? t('agents.actions.markRead', 'Mark as read')
                : t('agents.actions.markUnread', 'Mark as unread'),
              icon: isUnread ? Eye : EyeOff,
              disabled: offline,
              hint: offline
                ? t('agents.actions.offlineHint', 'Its desktop is offline.')
                : undefined,
              onPress: () => {
                onClose()
                void setAgentUnread(worktree, agent, !isUnread)
              }
            }
          ]
        : []),
      {
        id: 'workspaceActions',
        label: `${t('agents.groupBy.workspace', 'Workspace')}…`,
        icon: SlidersHorizontal,
        onPress: () => onOpenWorkspaceActions(worktree)
      }
    ]
    return { title, subtitle, actions: menu }
  }, [actions, client, connState, now, onClose, onOpenWorkspaceActions, setAgentUnread, t, target])
}
