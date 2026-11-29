import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { parsePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { getPtyExecutionHost } from '../../../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import { toHostSessionTabId } from '../../../../../../shared/workspace-layout/terminal-surface-id'
import { collectLeafIds } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { CLOSE_TERMINAL_PANE_EVENT, type CloseTerminalPaneDetail } from '@/constants/terminal'
import { findSidebarBackgroundSessionTab } from '@/components/native-chat/session/status/sidebar-background-session-tabs'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import type { OrcaChatDeleteTarget } from '@/lib/agent-session/chat-deletion/orca-chat-delete'
import { isExecutionHostForWorktree } from '@/lib/workspace/ownership/qualified-worktree-execution-owner'
import { getResourceExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { dispatchWorkspaceTabCommand } from '@/lib/workspace/tabs/workspace-tab-commands'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { closeWebRuntimeSessionTab } from '@/runtime/web-session-tabs-sync/actions/web-runtime-session-tab-lifecycle'
import { resolveHostSessionTabIdForWebSessionTab } from '@/runtime/web-session-tabs-sync/identity/tracking-mappings'
import { isWebRuntimeSessionActive } from '@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment'
import { useAppStore } from '@/store'

function closeSplitTerminalPane(
  worktreeId: string,
  tabId: string,
  leafId: string,
  paneKey: string
): boolean {
  const state = useAppStore.getState()
  const detail: CloseTerminalPaneDetail = {
    tabId,
    leafId,
    lastPaneCloseReason: 'user'
  }
  window.dispatchEvent(new CustomEvent(CLOSE_TERMINAL_PANE_EVENT, { detail }))
  const remainingLeafIds = collectLeafIds(
    useAppStore.getState().terminalLayoutsByTabId[tabId]?.root
  )
  if (!remainingLeafIds.includes(leafId)) {
    return true
  }
  const layout = state.terminalLayoutsByTabId[tabId]
  const paneHost =
    parseExecutionHostId(
      getPtyExecutionHost(layout?.ptyIdsByLeafId?.[leafId] ?? state.ptyIdsByTabId[tabId]?.[0])
    ) ?? parseExecutionHostId(getResourceExecutionHostIdForWorktree(state, worktreeId))
  const runtimeEnvironmentId = paneHost?.kind === 'runtime' ? paneHost.environmentId : null
  if (runtimeEnvironmentId && isWebRuntimeSessionActive(runtimeEnvironmentId)) {
    const hostBackedTabId =
      resolveHostSessionTabIdForWebSessionTab(state, {
        environmentId: runtimeEnvironmentId,
        worktreeId,
        tabId
      }) ?? toHostSessionTabId(tabId)
    void closeWebRuntimeSessionTab({
      worktreeId,
      tabId: `${hostBackedTabId}::${leafId}`,
      environmentId: runtimeEnvironmentId,
      reason: 'user'
    })
    return true
  }
  // Unmounted local split pane: terminate only this pane's PTY without closing sibling panes.
  const leafPtyId = state.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId]
  if (leafPtyId && typeof window !== 'undefined' && window.api?.pty?.kill) {
    window.api.pty.kill(leafPtyId)
    state.dropAgentStatus(paneKey)
    return true
  }
  return false
}

/** Delete a structured chat (always confirming) or close the backing terminal/split pane of a sidebar agent row. */
export function closeWorktreeAgentRow(
  worktreeId: string,
  paneKey: string,
  executionHostId?: ExecutionHostId,
  deleteOrcaChat?: (target: OrcaChatDeleteTarget) => Promise<boolean>
): void {
  const state = useAppStore.getState()
  const nativeTab = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree).get(paneKey)
  const backgroundTab =
    nativeTab?.worktreeId === worktreeId ? undefined : findSidebarBackgroundSessionTab(paneKey)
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
      return
    }
    if (deleteOrcaChat) {
      const hostId = owner ?? executionHostId ?? LOCAL_EXECUTION_HOST_ID
      void deleteOrcaChat({
        hostId,
        sessionId: chatTab.entityId,
        alwaysConfirm: true
      }).then((deleted) => {
        if (!deleted) {
          return
        }
        const latest = useAppStore.getState()
        const openTab = getStructuredAgentSessionTabsByPaneKey(latest.unifiedTabsByWorktree).get(
          paneKey
        )
        if (openTab?.worktreeId === worktreeId) {
          // Drop any still-open local tab without re-parking the deleted chat in the sidebar.
          latest.closeUnifiedTab(openTab.id, { skipAgentSessionClose: true })
        }
        latest.acknowledgeAgents([paneKey])
        latest.dropAgentStatus(paneKey, { paneRemoved: true })
      })
      return
    }
    if (
      nativeTab?.worktreeId === worktreeId &&
      dispatchWorkspaceTabCommand({
        type: 'close',
        target: { kind: 'tab', worktreeId, tabId: nativeTab.id }
      })
    ) {
      return
    }
  }
  const parsed = parsePaneKey(paneKey)
  if (parsed) {
    const layout = state.terminalLayoutsByTabId[parsed.tabId]
    const terminalHost = getPtyExecutionHost(
      layout?.ptyIdsByLeafId?.[parsed.leafId] ?? state.ptyIdsByTabId[parsed.tabId]?.[0]
    )
    if (
      executionHostId &&
      terminalHost &&
      !isExecutionHostForWorktree(state, worktreeId, executionHostId, terminalHost)
    ) {
      return
    }
    const unifiedTerminalTab = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (tab) =>
        tab.contentType === 'terminal' && (tab.entityId === parsed.tabId || tab.id === parsed.tabId)
    )
    const hasTerminalTab =
      Boolean(unifiedTerminalTab) ||
      (state.tabsByWorktree[worktreeId] ?? []).some((tab) => tab.id === parsed.tabId)
    if (hasTerminalTab) {
      const leafIds = collectLeafIds(layout?.root)
      const leafCount =
        leafIds.length > 0 ? leafIds.length : Object.keys(layout?.ptyIdsByLeafId ?? {}).length
      if (
        leafCount > 1 &&
        closeSplitTerminalPane(worktreeId, parsed.tabId, parsed.leafId, paneKey)
      ) {
        return
      }
      if (
        unifiedTerminalTab &&
        dispatchWorkspaceTabCommand({
          type: 'close',
          target: { kind: 'tab', worktreeId, tabId: unifiedTerminalTab.id }
        })
      ) {
        return
      }
      closeTerminalTab(parsed.tabId, { reason: 'user' })
      return
    }
  }
  state.dropAgentStatus(paneKey)
}
