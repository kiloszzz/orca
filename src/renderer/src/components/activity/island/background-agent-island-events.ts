import { isWorktreeNotificationDeliveryMuted } from '@/attention/worktree-notification-mute'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { branchName } from '@/lib/source-control/branches/branch-name'
import { getResourceExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import type { AppState } from '@/store/types'
import type {
  AgentStatusEntry,
  AgentStatusState
} from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'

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
  /** Null for persistent attention items; finite milliseconds for auto-retracting done/failed items. */
  durationMs: number | null
}

export type SeenPaneSnapshot = {
  state: AgentStatusState
  stateStartedAt: number
}

export const FAILED_DURATION_MS = 12_000
export const DONE_DURATION_MS = 10_000

function cleanSnippet(value: string | undefined): string {
  return value ? value.replace(/\s+/g, ' ').trim() : ''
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

export function isPaneCurrentlyFocused(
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

export function collectBackgroundAgentIslandUpdates(
  state: AppState,
  prevSeen: ReadonlyMap<string, SeenPaneSnapshot>
): {
  nextSeen: Map<string, SeenPaneSnapshot>
  incomingAttention: BackgroundAgentIslandEvent[]
  bestTransient: BackgroundAgentIslandEvent | null
} {
  const { agentStatusByPaneKey } = state
  const nextSeen = new Map<string, SeenPaneSnapshot>()
  const structuredByPaneKey = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree)
  const incomingAttention: BackgroundAgentIslandEvent[] = []
  let bestTransient: BackgroundAgentIslandEvent | null = null

  for (const [paneKey, entry] of agentStatusByPaneKey.entries()) {
    nextSeen.set(paneKey, { state: entry.state, stateStartedAt: entry.stateStartedAt })
    const prev = prevSeen.get(paneKey)
    const transitioned =
      !prev || prev.state !== entry.state || prev.stateStartedAt !== entry.stateStartedAt
    if (!transitioned) {
      continue
    }

    let kind: BackgroundAgentIslandKind | null = null
    let durationMs: number | null = DONE_DURATION_MS
    if (entry.state === 'waiting' || entry.state === 'blocked') {
      kind = 'attention'
      durationMs = null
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
      executionHostId: getResourceExecutionHostIdForWorktree(state, worktreeId),
      kind,
      state: entry.state,
      workspaceName,
      agentName: formatAgentName(entry.agentType),
      detail: buildEventDetail(entry, kind),
      durationMs
    }

    if (kind === 'attention') {
      incomingAttention.push(candidate)
    } else if (!bestTransient || kind === 'failed' || bestTransient.kind !== 'failed') {
      bestTransient = candidate
    }
  }

  return { nextSeen, incomingAttention, bestTransient }
}

/** Keep active attention items stacked in place and retract any that resolved or were muted elsewhere. */
export function reconcileAttentionIslandEvents(
  current: BackgroundAgentIslandEvent[],
  incomingAttention: readonly BackgroundAgentIslandEvent[],
  nextSeen: ReadonlyMap<string, SeenPaneSnapshot>,
  state: AppState
): BackgroundAgentIslandEvent[] {
  if (current.length === 0 && incomingAttention.length === 0) {
    return current
  }
  let changed = false
  const next: BackgroundAgentIslandEvent[] = []
  for (const item of current) {
    const live = nextSeen.get(item.paneKey)
    if (
      !live ||
      (live.state !== 'waiting' && live.state !== 'blocked') ||
      isWorktreeNotificationDeliveryMuted(state, item.worktreeId)
    ) {
      changed = true
      continue
    }
    next.push(item)
  }
  for (const incoming of incomingAttention) {
    const existingIndex = next.findIndex((item) => item.paneKey === incoming.paneKey)
    if (existingIndex === -1) {
      next.push(incoming)
      changed = true
    } else if (next[existingIndex].id !== incoming.id) {
      next[existingIndex] = incoming
      changed = true
    }
  }
  return changed ? next : current
}
