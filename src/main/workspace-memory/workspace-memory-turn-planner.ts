import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  computeWorkspaceMemoryDiff,
  countWorkspaceMemoryLines,
  formatWorkspaceMemoryFirstTurnPreamble,
  formatWorkspaceMemoryUpdatePreamble
} from '../../shared/workspace-memory/workspace-memory-diff'
import { workspaceMemoryNoteBody } from '../../shared/workspace-memory/workspace-memory-note'
import {
  isWorkspaceMemoryActive,
  normalizeWorkspaceMemorySettings,
  type WorkspaceMemorySessionStateView,
  type WorkspaceMemorySettingsInput
} from '../../shared/workspace-memory/workspace-memory-types'
import type { StructuredAgentSessionTurnContextPlan } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import {
  defaultWorkspaceMemorySessionState,
  workspaceMemoryHash,
  type PersistedWorkspaceMemorySessionState,
  type PersistedWorkspaceMemoryState,
  type WorkspaceMemoryStore
} from './workspace-memory-store'

export function buildWorkspaceMemorySessionView(
  state: PersistedWorkspaceMemoryState,
  currentHash: string,
  hasContent: boolean,
  sessionId: string | undefined,
  autoInjectDelayMinutes: number | null,
  now: number
): WorkspaceMemorySessionStateView | null {
  if (!sessionId) {
    return null
  }
  const entry = state.sessions[sessionId]
  if (!entry) {
    return {
      sessionId,
      bypassed: false,
      hasInjected: false,
      hasPendingUpdate: false,
      pendingUpdateSince: null,
      forceSyncNextTurn: false,
      autoInjectAt: null,
      willSyncNextTurn: false
    }
  }
  const hasPendingUpdate =
    hasContent &&
    entry.lastSeenText !== null &&
    !entry.bypassed &&
    entry.lastSeenHash !== currentHash
  const pendingSince = hasPendingUpdate
    ? (entry.pendingUpdateSince ?? state.updatedAt ?? now)
    : null
  const autoInjectAt =
    hasPendingUpdate && pendingSince !== null && autoInjectDelayMinutes !== null
      ? pendingSince + autoInjectDelayMinutes * 60_000
      : null
  return {
    sessionId,
    bypassed: entry.bypassed,
    hasInjected: entry.lastSeenText !== null,
    hasPendingUpdate,
    pendingUpdateSince: pendingSince,
    forceSyncNextTurn: entry.forceSyncNextTurn,
    autoInjectAt,
    willSyncNextTurn:
      hasPendingUpdate &&
      (entry.forceSyncNextTurn || (autoInjectAt !== null && now >= autoInjectAt))
  }
}

export function sessionContextEpoch(record: AgentSessionRecord): string {
  return record.providerContextBoundary?.operationId ?? 'root'
}

export function ensureWorkspaceMemorySessionEntry(
  state: PersistedWorkspaceMemoryState,
  sessionId: string,
  contextEpoch: string,
  now: number
): PersistedWorkspaceMemorySessionState {
  const existing = state.sessions[sessionId]
  if (!existing) {
    const created = defaultWorkspaceMemorySessionState(contextEpoch, now)
    state.sessions[sessionId] = created
    return created
  }
  // Reset injection snapshot when the user clears conversation context so the fresh epoch gets Turn 1 memory.
  if (existing.contextEpoch !== contextEpoch) {
    const reset: PersistedWorkspaceMemorySessionState = {
      ...existing,
      contextEpoch,
      lastSeenText: null,
      lastSeenHash: null,
      injectedAt: null,
      pendingUpdateSince: null,
      forceSyncNextTurn: false,
      updatedAt: now
    }
    state.sessions[sessionId] = reset
    return reset
  }
  return existing
}

export function stampPendingUpdatesForOtherSessions(
  state: PersistedWorkspaceMemoryState,
  newHash: string,
  now: number,
  excludeSessionId?: string
): void {
  for (const [sessionId, entry] of Object.entries(state.sessions)) {
    if (sessionId === excludeSessionId || entry.bypassed || entry.lastSeenText === null) {
      continue
    }
    if (entry.lastSeenHash === newHash) {
      entry.pendingUpdateSince = null
    } else if (entry.pendingUpdateSince === null) {
      entry.pendingUpdateSince = now
    }
  }
}

export async function recordWorkspaceMemoryInjectionAccepted(input: {
  store: WorkspaceMemoryStore
  workspaceId: string
  sessionId: string
  contextEpoch: string
  injectedText: string
  injectedHash: string
  now: () => number
  onChanged?: (workspaceId: string) => void
}): Promise<void> {
  const now = input.now()
  await input.store.withWorkspaceLock(input.workspaceId, async () => {
    const state = await input.store.readState(input.workspaceId)
    const entry = ensureWorkspaceMemorySessionEntry(state, input.sessionId, input.contextEpoch, now)
    entry.lastSeenText = input.injectedText
    entry.lastSeenHash = input.injectedHash
    entry.injectedAt = now
    entry.pendingUpdateSince = null
    entry.forceSyncNextTurn = false
    entry.updatedAt = now
    await input.store.writeState(input.workspaceId, state)
  })
  input.onChanged?.(input.workspaceId)
}

export async function buildWorkspaceMemoryTurnPlan(input: {
  record: AgentSessionRecord
  settings: WorkspaceMemorySettingsInput
  store: WorkspaceMemoryStore
  now: () => number
  onChanged?: (workspaceId: string) => void
}): Promise<StructuredAgentSessionTurnContextPlan | null> {
  if (!isWorkspaceMemoryActive(input.settings)) {
    return null
  }
  const memorySettings = normalizeWorkspaceMemorySettings(input.settings.workspaceMemory)
  const workspaceId = input.record.location.workspaceId
  const sessionId = input.record.sessionId
  const contextEpoch = sessionContextEpoch(input.record)
  const now = input.now()

  return input.store.withWorkspaceLock(workspaceId, async () => {
    const [memoryText, state] = await Promise.all([
      input.store.readMemory(workspaceId),
      input.store.readState(workspaceId)
    ])
    const trimmedMemory = memoryText.trim()
    const entry = ensureWorkspaceMemorySessionEntry(state, sessionId, contextEpoch, now)
    if (entry.bypassed) {
      return null
    }
    const currentHash = workspaceMemoryHash(trimmedMemory)

    if (entry.lastSeenText === null) {
      if (!trimmedMemory) {
        return null
      }
      return {
        text: formatWorkspaceMemoryFirstTurnPreamble(trimmedMemory),
        note: workspaceMemoryNoteBody({
          workspaceId,
          mode: 'initial',
          lineCount: countWorkspaceMemoryLines(trimmedMemory)
        }),
        given: () => {
          void recordWorkspaceMemoryInjectionAccepted({
            store: input.store,
            workspaceId,
            sessionId,
            contextEpoch,
            injectedText: trimmedMemory,
            injectedHash: currentHash,
            now: input.now,
            onChanged: input.onChanged
          })
        }
      }
    }

    if (entry.lastSeenHash === currentHash) {
      if (entry.pendingUpdateSince !== null || entry.forceSyncNextTurn) {
        entry.pendingUpdateSince = null
        entry.forceSyncNextTurn = false
        entry.updatedAt = now
        await input.store.writeState(workspaceId, state)
      }
      return null
    }

    const diff = computeWorkspaceMemoryDiff(entry.lastSeenText, trimmedMemory)
    if (diff.kind === 'none') {
      entry.lastSeenText = trimmedMemory
      entry.lastSeenHash = currentHash
      entry.pendingUpdateSince = null
      entry.forceSyncNextTurn = false
      entry.updatedAt = now
      await input.store.writeState(workspaceId, state)
      return null
    }

    const pendingSince = entry.pendingUpdateSince ?? state.updatedAt ?? now
    if (entry.pendingUpdateSince === null) {
      entry.pendingUpdateSince = pendingSince
      entry.updatedAt = now
      await input.store.writeState(workspaceId, state)
    }

    const autoDelayMs =
      memorySettings.autoInjectDelayMinutes === null
        ? null
        : memorySettings.autoInjectDelayMinutes * 60_000
    const autoReady = autoDelayMs !== null && now - pendingSince >= autoDelayMs
    if (!entry.forceSyncNextTurn && !autoReady) {
      return null
    }

    return {
      text: formatWorkspaceMemoryUpdatePreamble(diff),
      note: workspaceMemoryNoteBody({
        workspaceId,
        mode: 'sync',
        lineCount: countWorkspaceMemoryLines(trimmedMemory),
        ...(diff.kind === 'delta' ? { added: diff.added.length, removed: diff.removed.length } : {})
      }),
      given: () => {
        void recordWorkspaceMemoryInjectionAccepted({
          store: input.store,
          workspaceId,
          sessionId,
          contextEpoch,
          injectedText: trimmedMemory,
          injectedHash: currentHash,
          now: input.now,
          onChanged: input.onChanged
        })
      }
    }
  })
}
