import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { parsePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { getPtyExecutionHost } from '../../../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import { toHostSessionTabId } from '../../../../../../shared/workspace-layout/terminal-surface-id'
import { collectLeafIds } from '../../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'
import { CLOSE_TERMINAL_PANE_EVENT, type CloseTerminalPaneDetail } from '@/constants/terminal'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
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

/** Close the backing chat tab, terminal tab, or split pane represented by a sidebar agent row. */
export function closeWorktreeAgentRow(
  worktreeId: string,
  paneKey: string,
  executionHostId?: ExecutionHostId
): void {
  const state = useAppStore.getState()
  const nativeTab = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree).get(paneKey)
  if (nativeTab?.worktreeId === worktreeId) {
    const owner = structuredAgentSessionOwnerForTab(state, nativeTab)
    if (
      executionHostId &&
      owner &&
      !isExecutionHostForWorktree(state, worktreeId, executionHostId, owner)
    ) {
      return
    }
    if (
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
