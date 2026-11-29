import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { activateTabAndFocusPane } from '@/lib/workspace/tabs/activate-tab-and-focus-pane'
import { activateStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { revealFloatingWorkspacePanel } from '@/components/floating-terminal/workspace/floating-workspace-panel-reveal'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import {
  collectBackgroundAgentIslandUpdates,
  isPaneCurrentlyFocused,
  reconcileAttentionIslandEvents,
  type BackgroundAgentIslandEvent,
  type BackgroundAgentIslandKind,
  type SeenPaneSnapshot
} from './background-agent-island-events'

export type { BackgroundAgentIslandEvent, BackgroundAgentIslandKind }

/**
 * Watches live agent transitions on background workspaces:
 * - `attention` items stay pinned and stack until resolved, visited, or dismissed.
 * - `done`/`failed` items share a single auto-retracting slot where newer events replace older ones.
 */
export function useBackgroundAgentIslandEvent(): {
  attentionEvents: BackgroundAgentIslandEvent[]
  transientEvent: BackgroundAgentIslandEvent | null
  dismissEvent: (id: string) => void
  dismissTransient: () => void
  openEvent: (event: BackgroundAgentIslandEvent) => void
} {
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeView = useAppStore((s) => s.activeView)
  const activeTabId = useAppStore((s) =>
    s.activeWorktreeId ? (s.activeTabIdByWorktree[s.activeWorktreeId] ?? null) : null
  )
  const [attentionEvents, setAttentionEvents] = useState<BackgroundAgentIslandEvent[]>([])
  const [transientEvent, setTransientEvent] = useState<BackgroundAgentIslandEvent | null>(null)
  const seenRef = useRef<Map<string, SeenPaneSnapshot> | null>(null)

  const dismissEvent = useCallback((id: string) => {
    setAttentionEvents((current) => {
      const next = current.filter((item) => item.id !== id)
      return next.length === current.length ? current : next
    })
    setTransientEvent((current) => (current?.id === id ? null : current))
  }, [])

  const dismissTransient = useCallback(() => {
    setTransientEvent(null)
  }, [])

  // Dismiss only the island(s) whose workspace/tab just became focused (or all on Activity page).
  useEffect(() => {
    const state = useAppStore.getState()
    setAttentionEvents((current) => {
      if (current.length === 0) {
        return current
      }
      const next = current.filter(
        (item) =>
          !isPaneCurrentlyFocused(
            activeView,
            activeWorktreeId,
            state.activeTabIdByWorktree,
            item.worktreeId,
            item.tabId
          )
      )
      return next.length === current.length ? current : next
    })
    setTransientEvent((current) => {
      if (!current) {
        return current
      }
      return isPaneCurrentlyFocused(
        activeView,
        activeWorktreeId,
        state.activeTabIdByWorktree,
        current.worktreeId,
        current.tabId
      )
        ? null
        : current
    })
  }, [activeTabId, activeView, activeWorktreeId])

  useEffect(() => {
    const processStatuses = (state: ReturnType<typeof useAppStore.getState>): void => {
      if (seenRef.current === null) {
        const seed = new Map<string, SeenPaneSnapshot>()
        for (const [paneKey, entry] of state.agentStatusByPaneKey.entries()) {
          seed.set(paneKey, { state: entry.state, stateStartedAt: entry.stateStartedAt })
        }
        seenRef.current = seed
        return
      }

      const { nextSeen, incomingAttention, bestTransient } = collectBackgroundAgentIslandUpdates(
        state,
        seenRef.current
      )
      seenRef.current = nextSeen

      setAttentionEvents((current) =>
        reconcileAttentionIslandEvents(current, incomingAttention, nextSeen, state)
      )
      if (bestTransient) {
        setTransientEvent(bestTransient)
      }
    }

    processStatuses(useAppStore.getState())
    return useAppStore.subscribe((state, prev) => {
      if (state.agentStatusByPaneKey !== prev.agentStatusByPaneKey) {
        processStatuses(state)
      }
    })
  }, [])

  const openEvent = useCallback(
    (target: BackgroundAgentIslandEvent) => {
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
        dismissEvent(target.id)
        return
      }
      if (
        target.tabId &&
        activateStructuredAgentSessionTab({ worktreeId: target.worktreeId, tabId: target.tabId })
      ) {
        if (isFloating) {
          revealFloatingWorkspacePanel(useAppStore.getState())
        }
        dismissEvent(target.id)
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
      dismissEvent(target.id)
    },
    [dismissEvent]
  )

  return { attentionEvents, transientEvent, dismissEvent, dismissTransient, openEvent }
}
