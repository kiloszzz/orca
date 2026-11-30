import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { agentSessionShownName } from '../../../../../../shared/agent-session/conversation-naming/agent-session-fork-name'
import { isAgentSessionConversationName } from '../../../../../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import { structuredChatDisplayName } from '../../../../../../shared/agent-session/view/structured-chat-row-name'
import { parsePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { getPtyExecutionHost } from '../../../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import type { DashboardAgentRow as AgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { findSidebarBackgroundSessionTabForState } from '@/components/native-chat/session/status/sidebar-background-session-tabs'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import type { OrcaChatRenameTarget } from '@/lib/agent-session/chat-renaming/orca-chat-rename'
import { isExecutionHostForWorktree } from '@/lib/workspace/ownership/qualified-worktree-execution-owner'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useAppStore } from '@/store'

function currentStructuredChatName(
  hostId: ExecutionHostId,
  sessionId: string,
  customLabel: string | null | undefined,
  fallbackLabel: string | undefined
): string {
  const target = structuredAgentSessionTargetForHost(hostId)
  const note = target
    ? getStructuredAgentSessionStatusFeed(target).getNamingSnapshot().get(sessionId)
    : undefined
  const shown = note ? agentSessionShownName(note, undefined) : null
  const savedName = isAgentSessionConversationName(shown) ? shown : null
  return structuredChatDisplayName(customLabel, savedName, fallbackLabel ?? '') ?? ''
}

/** Resolves a rename target for a live sidebar agent row (open chat tab, parked chat, or terminal tab). */
export function resolveWorktreeAgentRowRenameTarget(
  worktreeId: string,
  paneKey: string,
  row: AgentRow,
  executionHostId?: ExecutionHostId
): OrcaChatRenameTarget | null {
  if (row.rowSource !== 'live') {
    return null
  }
  const state = useAppStore.getState()
  const nativeTab = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree).get(paneKey)
  const backgroundTab =
    nativeTab?.worktreeId === worktreeId
      ? undefined
      : findSidebarBackgroundSessionTabForState(state, paneKey)
  const chatTab =
    nativeTab?.worktreeId === worktreeId
      ? nativeTab
      : backgroundTab?.worktreeId === worktreeId
        ? backgroundTab
        : undefined
  if (chatTab) {
    const owner = structuredAgentSessionOwnerForTab(state, chatTab) ?? chatTab.executionHostId
    if (
      executionHostId &&
      owner &&
      !isExecutionHostForWorktree(state, worktreeId, executionHostId, owner)
    ) {
      return null
    }
    const hostId = owner ?? executionHostId ?? LOCAL_EXECUTION_HOST_ID
    return {
      kind: 'chat',
      hostId,
      sessionId: chatTab.entityId,
      currentName: currentStructuredChatName(
        hostId,
        chatTab.entityId,
        chatTab.customLabel,
        chatTab.label || row.tab.title
      )
    }
  }
  const parsed = parsePaneKey(paneKey)
  if (!parsed) {
    return null
  }
  const layout = state.terminalLayoutsByTabId[parsed.tabId]
  const terminalHost = getPtyExecutionHost(
    layout?.ptyIdsByLeafId?.[parsed.leafId] ?? state.ptyIdsByTabId[parsed.tabId]?.[0]
  )
  if (
    executionHostId &&
    terminalHost &&
    !isExecutionHostForWorktree(state, worktreeId, executionHostId, terminalHost)
  ) {
    return null
  }
  const unifiedTerminalTab = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
    (tab) =>
      tab.contentType === 'terminal' && (tab.entityId === parsed.tabId || tab.id === parsed.tabId)
  )
  const liveTerminalTab = (state.tabsByWorktree[worktreeId] ?? []).find(
    (tab) => tab.id === parsed.tabId
  )
  const terminalTabId = unifiedTerminalTab?.id ?? liveTerminalTab?.id ?? null
  if (!terminalTabId) {
    return null
  }
  return {
    kind: 'terminal',
    tabId: terminalTabId,
    currentName:
      liveTerminalTab?.customTitle ??
      unifiedTerminalTab?.customLabel ??
      liveTerminalTab?.title ??
      row.tab.title ??
      ''
  }
}
