import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { isStructuredAgentId } from '../../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { structuredAgentSessionTabId } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  structuredAgentSessionStatusFeedKey,
  type StructuredAgentSessionStatusFeedOwner
} from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { WorktreeRuntimeOwnerState } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import type { AppState } from '@/store/types'
import { getStructuredAgentSessionTabs, type StructuredTab } from './structured-agent-session-tabs'

export type SidebarBackgroundTabsState = Pick<AppState, 'unifiedTabsByWorktree'> &
  WorktreeRuntimeOwnerState

export type ParkedSidebarSessionHint = {
  hostId: ExecutionHostId
  worktreeId: string
  agent?: string
  label?: string
  awaitingClose?: boolean
  seenInFeed?: boolean
}

export type SidebarBackgroundHostWatcher = {
  hostId: ExecutionHostId
  target: RuntimeClientTarget
  feed: StructuredAgentSessionStatusFeedOwner
  release: () => void
  unsubscribe: () => void
}

export function sidebarBackgroundTabKey(hostId: ExecutionHostId, sessionId: string): string {
  return `${hostId}\0${sessionId}`
}

export function openedStructuredSessionsByHost(state: SidebarBackgroundTabsState): Set<string> {
  const opened = new Set<string>()
  for (const tab of getStructuredAgentSessionTabs(state.unifiedTabsByWorktree)) {
    const owner = structuredAgentSessionOwnerForTab(state, tab) ?? LOCAL_EXECUTION_HOST_ID
    opened.add(sidebarBackgroundTabKey(owner, tab.entityId))
  }
  return opened
}

function buildBackgroundSessionTab(
  currentByKey: ReadonlyMap<string, StructuredTab>,
  hostId: ExecutionHostId,
  sessionId: string,
  workspaceId: string,
  agent: string,
  label: string
): StructuredTab | null {
  if (!workspaceId || !isStructuredAgentId(agent)) {
    return null
  }
  const id = structuredAgentSessionTabId(sessionId)
  const key = sidebarBackgroundTabKey(hostId, sessionId)
  const prior = currentByKey.get(key)
  return prior?.worktreeId === workspaceId &&
    prior.agentSessionAgent === agent &&
    prior.executionHostId === hostId &&
    prior.label === label
    ? prior
    : {
        id,
        entityId: sessionId,
        groupId: id,
        worktreeId: workspaceId,
        executionHostId: hostId,
        contentType: 'agent-session',
        agentSessionAgent: agent,
        label,
        customLabel: null,
        color: null,
        sortOrder: 0,
        createdAt: 0
      }
}

function projectHostBackgroundSessions(
  watcher: SidebarBackgroundHostWatcher,
  opened: ReadonlySet<string>,
  parkedHints: Map<string, ParkedSidebarSessionHint>,
  currentByKey: ReadonlyMap<string, StructuredTab>,
  out: StructuredTab[],
  mutateHints: boolean,
  emittedKeys: Set<string>
): void {
  const feedKey = structuredAgentSessionStatusFeedKey(watcher.target)
  const snapshot = watcher.feed.getSnapshot()
  const push = (sessionId: string, workspaceId: string, agent: string, label: string): void => {
    const hintKey = `${feedKey}\0${sessionId}`
    const hint = parkedHints.get(hintKey)
    const compositeKey = sidebarBackgroundTabKey(watcher.hostId, sessionId)
    if (opened.has(compositeKey)) {
      // Keep the hint until the closing tab actually leaves unifiedTabsByWorktree; clear it on later reopen.
      if (mutateHints && !hint?.awaitingClose) {
        parkedHints.delete(hintKey)
      }
      return
    }
    if (mutateHints && hint?.awaitingClose) {
      hint.awaitingClose = false
    }
    if (emittedKeys.has(compositeKey)) {
      return
    }
    const tab = buildBackgroundSessionTab(
      currentByKey,
      watcher.hostId,
      sessionId,
      workspaceId,
      agent,
      label
    )
    if (!tab) {
      return
    }
    emittedKeys.add(compositeKey)
    out.push(tab)
  }

  for (const summary of snapshot.values()) {
    const hintKey = `${feedKey}\0${summary.sessionId}`
    const hint = parkedHints.get(hintKey)
    const label = summary.conversationName ?? hint?.label ?? ''
    if (summary.background === true) {
      if (
        mutateHints &&
        (!opened.has(sidebarBackgroundTabKey(watcher.hostId, summary.sessionId)) ||
          !hint?.awaitingClose)
      ) {
        parkedHints.delete(hintKey)
      }
      push(summary.sessionId, summary.workspaceId, summary.agent, label)
    } else if (hint) {
      if (mutateHints) {
        hint.seenInFeed = true
      }
      push(summary.sessionId, summary.workspaceId, summary.agent, label)
    }
  }

  for (const [hintKey, hint] of parkedHints) {
    if (!hintKey.startsWith(`${feedKey}\0`)) {
      continue
    }
    const sessionId = hintKey.slice(feedKey.length + 1)
    const compositeKey = sidebarBackgroundTabKey(watcher.hostId, sessionId)
    if (emittedKeys.has(compositeKey)) {
      continue
    }
    if (hint.seenInFeed && !snapshot.has(sessionId)) {
      // The host removed this session from the status feed (e.g. deleted concurrently); drop the optimistic row.
      if (mutateHints) {
        parkedHints.delete(hintKey)
      }
      continue
    }
    if (opened.has(compositeKey)) {
      if (mutateHints && !hint.awaitingClose) {
        parkedHints.delete(hintKey)
      }
      continue
    }
    if (mutateHints) {
      hint.awaitingClose = false
    }
    if (hint.agent) {
      push(sessionId, hint.worktreeId, hint.agent, hint.label ?? '')
    }
  }
}

export function projectSidebarBackgroundSessions(input: {
  state: SidebarBackgroundTabsState
  hostWatchers: ReadonlyMap<string, SidebarBackgroundHostWatcher>
  parkedHints: Map<string, ParkedSidebarSessionHint>
  currentByKey: ReadonlyMap<string, StructuredTab>
  mutateHints: boolean
}): StructuredTab[] {
  const { state, hostWatchers, parkedHints, currentByKey, mutateHints } = input
  const opened = openedStructuredSessionsByHost(state)
  const next: StructuredTab[] = []
  const emittedKeys = new Set<string>()
  for (const watcher of hostWatchers.values()) {
    projectHostBackgroundSessions(
      watcher,
      opened,
      parkedHints,
      currentByKey,
      next,
      mutateHints,
      emittedKeys
    )
  }
  for (const [hintKey, hint] of parkedHints) {
    const separator = hintKey.indexOf('\0')
    if (separator === -1 || !hint.agent) {
      continue
    }
    const sessionId = hintKey.slice(separator + 1)
    const compositeKey = sidebarBackgroundTabKey(hint.hostId, sessionId)
    if (emittedKeys.has(compositeKey) || opened.has(compositeKey)) {
      continue
    }
    const tab = buildBackgroundSessionTab(
      currentByKey,
      hint.hostId,
      sessionId,
      hint.worktreeId,
      hint.agent,
      hint.label ?? ''
    )
    if (tab) {
      emittedKeys.add(compositeKey)
      next.push(tab)
    }
  }
  return next
}
