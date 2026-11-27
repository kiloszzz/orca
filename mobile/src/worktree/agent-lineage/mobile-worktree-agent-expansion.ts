import { useCallback, useSyncExternalStore } from 'react'

export type MobileWorktreeAgentExpansionState = {
  agentsCollapsed: boolean
  compactRootListExpanded: boolean
}

const COLLAPSED_AGENTS_STORAGE_KEY = 'orca:mobile:collapsed-worktree-agents:v1'
const MAX_PERSISTED_WORKTREE_AGENT_EXPANSIONS = 512

const DEFAULT_EXPANSION_STATE: MobileWorktreeAgentExpansionState = {
  agentsCollapsed: false,
  compactRootListExpanded: false
}

const expansionByKey = new Map<string, MobileWorktreeAgentExpansionState>()
const listenersByKey = new Map<string, Set<() => void>>()
let collapsedKeysHydrated = false

function readBrowserStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage
    }
  } catch {
    // Restricted WebViews can throw on localStorage property access.
  }
  return null
}

function readPersistedCollapsedKeys(): string[] {
  const storage = readBrowserStorage()
  if (!storage) {
    return []
  }
  try {
    const raw = storage.getItem(COLLAPSED_AGENTS_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : []
  } catch {
    return []
  }
}

function writePersistedCollapsedKeys(): void {
  const storage = readBrowserStorage()
  if (!storage) {
    return
  }
  try {
    const collapsed = [...expansionByKey.entries()]
      .filter(([, state]) => state.agentsCollapsed)
      .map(([key]) => key)
    if (collapsed.length === 0) {
      storage.removeItem(COLLAPSED_AGENTS_STORAGE_KEY)
    } else {
      storage.setItem(COLLAPSED_AGENTS_STORAGE_KEY, JSON.stringify(collapsed))
    }
  } catch {
    // Ignore storage quota or restricted WebView environments.
  }
}

function ensureCollapsedKeysHydrated(): void {
  if (collapsedKeysHydrated) {
    return
  }
  collapsedKeysHydrated = true
  for (const key of readPersistedCollapsedKeys()) {
    if (!expansionByKey.has(key)) {
      expansionByKey.set(key, { ...DEFAULT_EXPANSION_STATE, agentsCollapsed: true })
    }
  }
}

function notifyExpansion(key: string): void {
  for (const listener of listenersByKey.get(key) ?? []) {
    listener()
  }
}

function trimPersistedExpansions(): void {
  while (expansionByKey.size > MAX_PERSISTED_WORKTREE_AGENT_EXPANSIONS) {
    const oldest = expansionByKey.keys().next().value
    if (oldest === undefined) {
      break
    }
    expansionByKey.delete(oldest)
    notifyExpansion(oldest)
  }
}

function readExpansionState(key: string): MobileWorktreeAgentExpansionState {
  ensureCollapsedKeysHydrated()
  return expansionByKey.get(key) ?? DEFAULT_EXPANSION_STATE
}

function persistExpansionState(key: string, next: MobileWorktreeAgentExpansionState): void {
  ensureCollapsedKeysHydrated()
  const wasCollapsed = expansionByKey.get(key)?.agentsCollapsed === true
  const isCollapsed = next.agentsCollapsed === true
  expansionByKey.delete(key)
  if (isCollapsed || next.compactRootListExpanded) {
    expansionByKey.set(key, {
      agentsCollapsed: isCollapsed,
      compactRootListExpanded: next.compactRootListExpanded
    })
    trimPersistedExpansions()
  }
  if (wasCollapsed !== isCollapsed) {
    writePersistedCollapsedKeys()
  }
}

function subscribeExpansion(key: string, listener: () => void): () => void {
  let listeners = listenersByKey.get(key)
  if (!listeners) {
    listeners = new Set()
    listenersByKey.set(key, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      listenersByKey.delete(key)
    }
  }
}

/** Expand a workspace's collapsed inline AI session list when navigating into it. */
export function expandCollapsedMobileWorktreeAgents(worktreeIdentity: string): void {
  const base = readExpansionState(worktreeIdentity)
  if (!base.agentsCollapsed) {
    return
  }
  persistExpansionState(worktreeIdentity, { ...base, agentsCollapsed: false })
  notifyExpansion(worktreeIdentity)
}

export type MobileWorktreeAgentExpansionControls = MobileWorktreeAgentExpansionState & {
  toggleAgentsCollapsed: () => void
  toggleCompactRootList: () => void
}

/** Retains per-workspace inline agent collapse/summary expansion across list recycling and route changes. */
export function useMobileWorktreeAgentExpansionState(
  worktreeIdentity: string
): MobileWorktreeAgentExpansionControls {
  const subscribe = useCallback(
    (listener: () => void) => subscribeExpansion(worktreeIdentity, listener),
    [worktreeIdentity]
  )
  const getSnapshot = useCallback(() => readExpansionState(worktreeIdentity), [worktreeIdentity])
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  const toggleAgentsCollapsed = useCallback(() => {
    const base = readExpansionState(worktreeIdentity)
    persistExpansionState(worktreeIdentity, { ...base, agentsCollapsed: !base.agentsCollapsed })
    notifyExpansion(worktreeIdentity)
  }, [worktreeIdentity])

  const toggleCompactRootList = useCallback(() => {
    const base = readExpansionState(worktreeIdentity)
    persistExpansionState(worktreeIdentity, {
      ...base,
      compactRootListExpanded: !base.compactRootListExpanded
    })
    notifyExpansion(worktreeIdentity)
  }, [worktreeIdentity])

  return {
    agentsCollapsed: current.agentsCollapsed,
    compactRootListExpanded: current.compactRootListExpanded,
    toggleAgentsCollapsed,
    toggleCompactRootList
  }
}

export function clearMobileWorktreeAgentExpansionStateForTests(): void {
  expansionByKey.clear()
  collapsedKeysHydrated = false
  const storage = readBrowserStorage()
  if (storage) {
    try {
      storage.removeItem(COLLAPSED_AGENTS_STORAGE_KEY)
    } catch {
      // Ignore storage cleanup errors in tests.
    }
  }
}
