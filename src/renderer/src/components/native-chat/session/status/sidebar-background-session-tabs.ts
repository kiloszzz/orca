// Structured chats whose top tab was closed stay parked in background so their workspace sidebar row,
// live status, and unread attention persist until the user explicitly deletes the chat.
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getStructuredAgentSessionStatusFeed,
  structuredAgentSessionStatusFeedKey
} from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useAppStore } from '@/store'
import {
  getStructuredAgentSessionTabsByPaneKey,
  type StructuredTab
} from './structured-agent-session-tabs'
import {
  openedStructuredSessionsByHost,
  projectSidebarBackgroundSessions,
  sidebarBackgroundTabKey,
  type ParkedSidebarSessionHint,
  type SidebarBackgroundHostWatcher,
  type SidebarBackgroundTabsState
} from './sidebar-background-session-projection'

const NO_SESSIONS: readonly StructuredTab[] = []

let current: readonly StructuredTab[] = NO_SESSIONS
let currentByKey = new Map<string, StructuredTab>()
let currentByPaneKey = new Map<string, StructuredTab>()
const listeners = new Set<() => void>()
const parkedHints = new Map<string, ParkedSidebarSessionHint>()
const hostWatchers = new Map<string, SidebarBackgroundHostWatcher>()
let stopWatching: (() => void) | null = null

function parkedKey(target: RuntimeClientTarget, sessionId: string): string {
  return `${structuredAgentSessionStatusFeedKey(target)}\0${sessionId}`
}

function executionHostIdOf(target: RuntimeClientTarget): ExecutionHostId {
  return target.kind === 'local'
    ? LOCAL_EXECUTION_HOST_ID
    : toRuntimeExecutionHostId(target.environmentId)
}

function recompute(): void {
  const next = projectSidebarBackgroundSessions({
    state: useAppStore.getState(),
    hostWatchers,
    parkedHints,
    currentByKey,
    mutateHints: true
  })
  if (next.length === current.length && next.every((tab, index) => tab === current[index])) {
    return
  }
  current = next.length > 0 ? next : NO_SESSIONS
  currentByKey = new Map(
    current.map((tab) => [
      sidebarBackgroundTabKey(tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID, tab.entityId),
      tab
    ])
  )
  currentByPaneKey = new Map(current.map((tab) => [chatPaneKey(tab.entityId), tab]))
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
  hint: Pick<ParkedSidebarSessionHint, 'worktreeId' | 'agent' | 'label'>
): void {
  const hostId = executionHostIdOf(target)
  const awaitingClose = openedStructuredSessionsByHost(useAppStore.getState()).has(
    sidebarBackgroundTabKey(hostId, sessionId)
  )
  parkedHints.set(parkedKey(target, sessionId), { ...hint, hostId, awaitingClose })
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

/** Pure snapshot evaluated against a staged AppState so projection staging sees parked tabs before subscribers run. */
export function readSidebarBackgroundSessionTabsForState(
  state: SidebarBackgroundTabsState
): readonly StructuredTab[] {
  if (hostWatchers.size === 0 && parkedHints.size === 0) {
    return current
  }
  const next = projectSidebarBackgroundSessions({
    state,
    hostWatchers,
    parkedHints,
    currentByKey,
    mutateHints: false
  })
  if (next.length === current.length && next.every((tab, index) => tab === current[index])) {
    return current
  }
  return next.length > 0 ? next : NO_SESSIONS
}

export function findSidebarBackgroundSessionTab(paneKey: string): StructuredTab | undefined {
  return currentByPaneKey.get(paneKey)
}

export function findSidebarBackgroundSessionTabForState(
  state: SidebarBackgroundTabsState,
  paneKey: string
): StructuredTab | undefined {
  const cached = currentByPaneKey.get(paneKey)
  if (cached) {
    const owner = cached.executionHostId ?? LOCAL_EXECUTION_HOST_ID
    if (
      !openedStructuredSessionsByHost(state).has(sidebarBackgroundTabKey(owner, cached.entityId))
    ) {
      return cached
    }
  }
  for (const tab of readSidebarBackgroundSessionTabsForState(state)) {
    if (chatPaneKey(tab.entityId) === paneKey) {
      return tab
    }
  }
  return undefined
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

export function stageSidebarBackgroundSessionTopology(input: {
  state: SidebarBackgroundTabsState
  previousTabs: SidebarBackgroundTabsState['unifiedTabsByWorktree'] | undefined
  priorBackgroundTabs: readonly StructuredTab[]
  represented: { set(key: string, tab: StructuredTab): void; delete(key: string): void }
  nextTabOwners: Map<string, string | null>
  changedTabs: Set<string>
  changedKeys: Set<string>
}): readonly StructuredTab[] {
  const {
    state,
    previousTabs,
    priorBackgroundTabs,
    represented,
    nextTabOwners,
    changedTabs,
    changedKeys
  } = input
  const backgroundTabs = readSidebarBackgroundSessionTabsForState(state)
  if (
    (backgroundTabs.length === 0 && priorBackgroundTabs.length === 0) ||
    (state.unifiedTabsByWorktree === previousTabs && backgroundTabs === priorBackgroundTabs)
  ) {
    return backgroundTabs
  }
  const openTabsByPaneKey = getStructuredAgentSessionTabsByPaneKey(state.unifiedTabsByWorktree)
  const nextBgByPaneKey = new Map(backgroundTabs.map((tab) => [chatPaneKey(tab.entityId), tab]))
  const priorBgByPaneKey = new Map(
    priorBackgroundTabs.map((tab) => [chatPaneKey(tab.entityId), tab])
  )
  for (const [key, oldTab] of priorBgByPaneKey) {
    if (!nextBgByPaneKey.has(key) && !openTabsByPaneKey.has(key)) {
      changedTabs.add(oldTab.id)
      changedKeys.add(key)
      represented.delete(key)
      nextTabOwners.set(oldTab.id, null)
    }
  }
  for (const [key, tab] of nextBgByPaneKey) {
    if (openTabsByPaneKey.has(key)) {
      continue
    }
    represented.set(key, tab)
    nextTabOwners.set(tab.id, tab.worktreeId)
    if (priorBgByPaneKey.get(key) !== tab || changedKeys.has(key) || changedTabs.has(tab.id)) {
      changedTabs.add(tab.id)
      changedKeys.add(key)
    }
  }
  return backgroundTabs
}

export type SidebarBackgroundSummary = AgentSessionStatusSummary
