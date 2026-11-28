import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { isWorktreeNotificationDeliveryMuted } from '@/attention/worktree-notification-mute'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { branchName } from '@/lib/source-control/branches/branch-name'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { revealFloatingWorkspacePanel } from '@/components/floating-terminal/workspace/floating-workspace-panel-reveal'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import {
  getSettingsFocusedExecutionHostId,
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import type {
  AgentStatusEntry,
  AgentStatusState
} from '../../../../../shared/agent-status/contracts/agent-status-types'

export type BackgroundAgentIslandKind = 'attention' | 'done' | 'failed'

export type BackgroundAgentIslandEvent = {
  id: string
  paneKey: string
  worktreeId: string
  tabId: string | null
  executionHostId: ExecutionHostId
  kind: BackgroundAgentIslandKind
  state: AgentStatusState
  workspaceName: string
  agentName: string
  detail: string
  durationMs: number
}

type SeenPaneSnapshot = {
  state: AgentStatusState
  stateStartedAt: number
}

const ATTENTION_DURATION_MS = 6500
const FAILED_DURATION_MS = 5000
const DONE_DURATION_MS = 4500

const PRIORITY: Record<BackgroundAgentIslandKind, number> = {
  attention: 3,
  failed: 2,
  done: 1
}

function cleanSnippet(value: string | undefined): string {
  if (!value) {
    return ''
  }
  return value.replace(/\s+/g, ' ').trim()
}

function buildEventDetail(entry: AgentStatusEntry, kind: BackgroundAgentIslandKind): string {
  if (kind === 'attention') {
    const toolLine = cleanSnippet(
      entry.toolInput ? `${entry.toolName ?? ''} ${entry.toolInput}` : entry.toolName
    )
    return toolLine || cleanSnippet(entry.prompt)
  }
  if (kind === 'failed') {
    return (
      cleanSnippet(entry.mainAgent?.failure?.message) ||
      cleanSnippet(entry.lastAssistantMessage) ||
      cleanSnippet(entry.prompt)
    )
  }
  return (
    cleanSnippet(entry.lastCompletedAssistantMessage) ||
    cleanSnippet(entry.lastAssistantMessage) ||
    cleanSnippet(entry.prompt)
  )
}

function formatAgentName(agentType: string | undefined): string {
  if (!agentType || agentType === 'unknown') {
    return 'Agent'
  }
  return agentType.charAt(0).toUpperCase() + agentType.slice(1)
}

function isPaneCurrentlyFocused(
  activeView: string,
  activeWorktreeId: string | null,
  activeTabIdByWorktree: Record<string, string | null | undefined>,
  worktreeId: string,
  tabId: string | null
): boolean {
  if (activeView === 'activity') {
    return true
  }
  if (activeView !== 'terminal' || activeWorktreeId !== worktreeId) {
    return false
  }
  if (!tabId) {
    return true
  }
  const activeTabId = activeTabIdByWorktree[worktreeId]
  return !activeTabId || activeTabId === tabId
}

/** Watches live agent transitions on background workspaces and surfaces a brief non-sticky event. */
export function useBackgroundAgentIslandEvent(): {
  event: BackgroundAgentIslandEvent | null
  dismiss: () => void
  openEvent: (event: BackgroundAgentIslandEvent) => void
} {
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeView = useAppStore((s) => s.activeView)
  const [event, setEvent] = useState<BackgroundAgentIslandEvent | null>(null)
  const seenRef = useRef<Map<string, SeenPaneSnapshot> | null>(null)

  const dismiss = useCallback(() => {
    setEvent(null)
  }, [])

  // Dismiss immediately if the user navigates to the event's workspace/tab or Activity page.
  useEffect(() => {
    if (!event) {
      return
    }
    const state = useAppStore.getState()
    if (
      isPaneCurrentlyFocused(
        activeView,
        activeWorktreeId,
        state.activeTabIdByWorktree,
        event.worktreeId,
        event.tabId
      )
    ) {
      setEvent(null)
    }
  }, [activeView, activeWorktreeId, event])

  useEffect(() => {
    const processStatuses = (state: ReturnType<typeof useAppStore.getState>): void => {
      const { agentStatusByPaneKey } = state
      const entries = Array.from(agentStatusByPaneKey.entries())
      if (seenRef.current === null) {
        const seed = new Map<string, SeenPaneSnapshot>()
        for (const [paneKey, entry] of entries) {
          seed.set(paneKey, { state: entry.state, stateStartedAt: entry.stateStartedAt })
        }
        seenRef.current = seed
        return
      }

      const prevSeen = seenRef.current
      const nextSeen = new Map<string, SeenPaneSnapshot>()
      const defaultHostId = getSettingsFocusedExecutionHostId(state.settings)
      const structuredByPaneKey = getStructuredAgentSessionTabsByPaneKey(
        state.unifiedTabsByWorktree
      )
      let best: BackgroundAgentIslandEvent | null = null

      for (const [paneKey, entry] of entries) {
        nextSeen.set(paneKey, { state: entry.state, stateStartedAt: entry.stateStartedAt })
        const prev = prevSeen.get(paneKey)
        const transitioned =
          !prev || prev.state !== entry.state || prev.stateStartedAt !== entry.stateStartedAt
        if (!transitioned) {
          continue
        }

        let kind: BackgroundAgentIslandKind | null = null
        let durationMs = DONE_DURATION_MS
        if (entry.state === 'waiting' || entry.state === 'blocked') {
          kind = 'attention'
          durationMs = ATTENTION_DURATION_MS
        } else if (
          entry.state === 'done' &&
          prev?.state === 'working' &&
          entry.sessionBoundary !== true &&
          entry.interrupted !== true
        ) {
          if (entry.mainAgent?.outcome === 'failure') {
            kind = 'failed'
            durationMs = FAILED_DURATION_MS
          } else {
            kind = 'done'
            durationMs = DONE_DURATION_MS
          }
        }

        if (!kind) {
          continue
        }

        const worktreeId = agentStatusByPaneKey.projection.rowWorktree(paneKey) ?? entry.worktreeId
        if (!worktreeId || isWorktreeNotificationDeliveryMuted(state, worktreeId)) {
          continue
        }

        const structuredTab = structuredByPaneKey.get(paneKey)
        const tabId = entry.tabId ?? structuredTab?.id ?? parsePaneKey(paneKey)?.tabId ?? null
        if (
          isPaneCurrentlyFocused(
            state.activeView,
            state.activeWorktreeId,
            state.activeTabIdByWorktree,
            worktreeId,
            tabId
          )
        ) {
          continue
        }

        const worktree = findKnownWorktreeById(state, worktreeId)
        const executionHostId = worktree
          ? getWorktreeExecutionHostId(worktree, undefined, defaultHostId)
          : defaultHostId
        const workspaceName =
          worktree?.displayName?.trim() ||
          (worktree?.branch ? branchName(worktree.branch) : '') ||
          cleanSnippet(entry.terminalTitle) ||
          worktreeId

        const candidate: BackgroundAgentIslandEvent = {
          id: `${paneKey}:${entry.state}:${entry.stateStartedAt}`,
          paneKey,
          worktreeId,
          tabId,
          executionHostId,
          kind,
          state: entry.state,
          workspaceName,
          agentName: formatAgentName(entry.agentType),
          detail: buildEventDetail(entry, kind),
          durationMs
        }

        if (!best || PRIORITY[candidate.kind] > PRIORITY[best.kind]) {
          best = candidate
        }
      }

      seenRef.current = nextSeen

      if (best) {
        setEvent(best)
        return
      }

      // If the currently displayed attention event was resolved elsewhere, retract immediately.
      setEvent((current) => {
        if (!current || current.kind !== 'attention') {
          return current
        }
        const live = nextSeen.get(current.paneKey)
        if (!live || (live.state !== 'waiting' && live.state !== 'blocked')) {
          return null
        }
        return current
      })
    }

    processStatuses(useAppStore.getState())
    return useAppStore.subscribe((state, prev) => {
      if (state.agentStatusByPaneKey !== prev.agentStatusByPaneKey) {
        processStatuses(state)
      }
    })
  }, [])

  const openEvent = useCallback((target: BackgroundAgentIslandEvent) => {
    const state = useAppStore.getState()
    state.acknowledgeAgents([target.paneKey], undefined, 'explicit')
    const isFloating = target.worktreeId === FLOATING_TERMINAL_WORKTREE_ID
    if (
      !isFloating &&
      activateAndRevealWorkspace(target.worktreeId, {
        executionHostId: target.executionHostId,
        revealInSidebar: false,
        clearSidebarFilters: false
      }) === false
    ) {
      setEvent(null)
      return
    }
    if (
      target.tabId &&
      activateStructuredAgentSessionTab({ worktreeId: target.worktreeId, tabId: target.tabId })
    ) {
      if (isFloating) {
        revealFloatingWorkspacePanel(useAppStore.getState())
      }
      setEvent(null)
      return
    }
    const activated = useAppStore.getState()
    if (isFloating) {
      revealFloatingWorkspacePanel(activated)
    }
    if (target.tabId) {
      const liveTabs = activated.tabsByWorktree[target.worktreeId] ?? []
      if (liveTabs.some((tab) => tab.id === target.tabId)) {
        activated.setActiveTabType('terminal', target.worktreeId)
        const parsed = parsePaneKey(target.paneKey)
        activateTabAndFocusPane(
          target.tabId,
          parsed && parsed.tabId === target.tabId ? parsed.leafId : null,
          { flashFocusedPane: true, scrollToBottomIfOutputSinceLastView: true }
        )
      }
    }
    setEvent(null)
  }, [])

  return { event, dismiss, openEvent }
}
