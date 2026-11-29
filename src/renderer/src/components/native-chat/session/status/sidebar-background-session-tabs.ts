// Structured chats whose top tab was closed stay parked in background so their workspace sidebar row,
// live status, and unread attention persist until the user explicitly deletes the chat.
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import { isStructuredAgentId } from '../../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getStructuredAgentSessionStatusFeed,
  structuredAgentSessionStatusFeedKey,
  type StructuredAgentSessionStatusFeedOwner
} from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store'
import { getStructuredAgentSessionTabs, type StructuredTab } from './structured-agent-session-tabs'

const NO_SESSIONS: readonly StructuredTab[] = []

type ParkedHint = {
  worktreeId: string
  agent?: string
  label?: string
  awaitingClose?: boolean
  seenInFeed?: boolean
}

type HostWatcher = {
  hostId: ExecutionHostId
  target: RuntimeClientTarget
  feed: StructuredAgentSessionStatusFeedOwner
  release: () => void
  unsubscribe: () => void
}

let current: readonly StructuredTab[] = NO_SESSIONS
let currentByKey = new Map<string, StructuredTab>()
let currentByPaneKey = new Map<string, StructuredTab>()
const listeners = new Set<() => void>()
const parkedHints = new Map<string, ParkedHint>()
const hostWatchers = new Map<string, HostWatcher>()
let stopWatching: (() => void) | null = null

function parkedKey(target: RuntimeClientTarget, sessionId: string): string {
  return `${structuredAgentSessionStatusFeedKey(target)}\0${sessionId}`
}

function executionHostIdOf(target: RuntimeClientTarget): ExecutionHostId {
  return target.kind === 'local'
    ? LOCAL_EXECUTION_HOST_ID
    : toRuntimeExecutionHostId(target.environmentId)
}

function tabKey(hostId: ExecutionHostId, sessionId: string): string {
  return `${hostId}\0${sessionId}`
}

function openedSessionsByHost(state: ReturnType<typeof useAppStore.getState>): Set<string> {
  const opened = new Set<string>()
  for (const tab of getStructuredAgentSessionTabs(state.unifiedTabsByWorktree)) {
    const owner = structuredAgentSessionOwnerForTab(state, tab) ?? LOCAL_EXECUTION_HOST_ID
    opened.add(tabKey(owner, tab.entityId))
  }
  return opened
}

function projectHostBackgroundSessions(
  watcher: HostWatcher,
  opened: ReadonlySet<string>,
  out: StructuredTab[]
): void {
  const feedKey = structuredAgentSessionStatusFeedKey(watcher.target)
  const snapshot = watcher.feed.getSnapshot()
  const emitted = new Set<string>()
  const push = (sessionId: string, workspaceId: string, agent: string, label: string): void => {
    const hintKey = `${feedKey}\0${sessionId}`
    const hint = parkedHints.get(hintKey)
    if (opened.has(tabKey(watcher.hostId, sessionId))) {
      // Keep the hint until the closing tab actually leaves unifiedTabsByWorktree; clear it on later reopen.
      if (!hint?.awaitingClose) {
        parkedHints.delete(hintKey)
      }
      return
    }
    if (hint?.awaitingClose) {
      hint.awaitingClose = false
    }
    if (!workspaceId || !isStructuredAgentId(agent) || emitted.has(sessionId)) {
      return
    }
    emitted.add(sessionId)
    const id = structuredAgentSessionTabId(sessionId)
    const key = tabKey(watcher.hostId, sessionId)
    const prior = currentByKey.get(key)
    out.push(
      prior?.worktreeId === workspaceId &&
        prior.agentSessionAgent === agent &&
        prior.executionHostId === watcher.hostId
        ? prior
        : {
            id,
            entityId: sessionId,
            groupId: id,
            worktreeId: workspaceId,
            executionHostId: watcher.hostId,
            contentType: 'agent-session',
            agentSessionAgent: agent,
            label,
            customLabel: null,
            color: null,
            sortOrder: 0,
            createdAt: 0
          }
    )
  }

  for (const summary of snapshot.values()) {
    const hintKey = `${feedKey}\0${summary.sessionId}`
    const hint = parkedHints.get(hintKey)
    if (summary.background === true) {
      if (!opened.has(tabKey(watcher.hostId, summary.sessionId)) || !hint?.awaitingClose) {
        parkedHints.delete(hintKey)
      }
      push(summary.sessionId, summary.workspaceId, summary.agent, summary.conversationName ?? '')
    } else if (hint) {
      hint.seenInFeed = true
      push(summary.sessionId, summary.workspaceId, summary.agent, summary.conversationName ?? '')
    }
  }

  for (const [hintKey, hint] of parkedHints) {
    if (!hintKey.startsWith(`${feedKey}\0`)) {
      continue
    }
    const sessionId = hintKey.slice(feedKey.length + 1)
    if (emitted.has(sessionId)) {
      continue
    }
    if (hint.seenInFeed && !snapshot.has(sessionId)) {
      // The host removed this session from the status feed (e.g. deleted concurrently); drop the optimistic row.
      parkedHints.delete(hintKey)
      continue
    }
    if (opened.has(tabKey(watcher.hostId, sessionId))) {
      if (!hint.awaitingClose) {
        parkedHints.delete(hintKey)
      }
      continue
    }
    hint.awaitingClose = false
    if (hint.agent) {
      push(sessionId, hint.worktreeId, hint.agent, hint.label ?? '')
    }
  }
}

function recompute(): void {
  const state = useAppStore.getState()
  const opened = openedSessionsByHost(state)
  const next: StructuredTab[] = []
  for (const watcher of hostWatchers.values()) {
    projectHostBackgroundSessions(watcher, opened, next)
  }
  if (next.length === current.length && next.every((tab, index) => tab === current[index])) {
    return
  }
  current = next.length > 0 ? next : NO_SESSIONS
  currentByKey = new Map(
    current.map((tab) => [
      tabKey(tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID, tab.entityId),
      tab
    ])
  )
  currentByPaneKey = new Map(
    current.map((tab) => [structuredAgentSessionPaneKey(tab.id, tab.entityId), tab])
  )
  listeners.forEach((listener) => listener())
}

function syncHostWatchers(): void {
  const desired = new Map<string, RuntimeClientTarget>([['local', { kind: 'local' }]])
  for (const environment of useAppStore.getState().runtimeEnvironments) {
    const target: RuntimeClientTarget = { kind: 'environment', environmentId: environment.id }
    desired.set(structuredAgentSessionStatusFeedKey(target), target)
  }
  for (const [key, watcher] of hostWatchers) {
    if (!desired.has(key)) {
      watcher.unsubscribe()
      watcher.release()
      hostWatchers.delete(key)
    }
  }
  for (const [key, target] of desired) {
    if (hostWatchers.has(key)) {
      continue
    }
    const feed = getStructuredAgentSessionStatusFeed(target)
    const unsubscribe = feed.subscribe(() => recompute())
    const release = feed.activate()
    hostWatchers.set(key, {
      hostId: executionHostIdOf(target),
      target,
      feed,
      release,
      unsubscribe
    })
  }
  recompute()
}

function watch(): () => void {
  syncHostWatchers()
  const stopStore = useAppStore.subscribe((state, previous) => {
    if (state.runtimeEnvironments !== previous.runtimeEnvironments) {
      syncHostWatchers()
      return
    }
    if (state.unifiedTabsByWorktree !== previous.unifiedTabsByWorktree) {
      recompute()
    }
  })
  return () => {
    stopStore()
    for (const watcher of hostWatchers.values()) {
      watcher.unsubscribe()
      watcher.release()
    }
    hostWatchers.clear()
  }
}

/** Optimistically park a chat row in the sidebar during tab-bar close so it never flickers out. */
export function markSidebarSessionParked(
  target: RuntimeClientTarget,
  sessionId: string,
  hint: Pick<ParkedHint, 'worktreeId' | 'agent' | 'label'>
): void {
  const awaitingClose = openedSessionsByHost(useAppStore.getState()).has(
    tabKey(executionHostIdOf(target), sessionId)
  )
  parkedHints.set(parkedKey(target, sessionId), { ...hint, awaitingClose })
  if (!awaitingClose && stopWatching) {
    recompute()
  }
}

export function clearSidebarSessionParked(target: RuntimeClientTarget, sessionId: string): void {
  if (parkedHints.delete(parkedKey(target, sessionId)) && stopWatching) {
    recompute()
  }
}

export function subscribeSidebarBackgroundSessionTabs(listener: () => void): () => void {
  listeners.add(listener)
  stopWatching ??= watch()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopWatching?.()
      stopWatching = null
      current = NO_SESSIONS
      currentByKey = new Map()
      currentByPaneKey = new Map()
    }
  }
}

export function readSidebarBackgroundSessionTabs(): readonly StructuredTab[] {
  return current
}

export function findSidebarBackgroundSessionTab(paneKey: string): StructuredTab | undefined {
  return currentByPaneKey.get(paneKey)
}

let lastJoined: {
  sidebar: readonly StructuredTab[]
  tabs: readonly StructuredTab[]
  joined: readonly StructuredTab[]
} | null = null

export function joinSidebarBackgroundSessions(
  sidebar: readonly StructuredTab[],
  tabs: readonly StructuredTab[]
): readonly StructuredTab[] {
  if (sidebar.length === 0) {
    return tabs
  }
  if (lastJoined?.sidebar !== sidebar || lastJoined.tabs !== tabs) {
    lastJoined = { sidebar, tabs, joined: [...sidebar, ...tabs] }
  }
  return lastJoined.joined
}

export type SidebarBackgroundSummary = AgentSessionStatusSummary
