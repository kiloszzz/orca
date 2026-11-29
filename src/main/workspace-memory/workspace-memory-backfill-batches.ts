import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { computeWorkspaceMemoryDiff } from '../../shared/workspace-memory/workspace-memory-diff'
import type { WorkspaceMemorySettingsInput } from '../../shared/workspace-memory/workspace-memory-types'
import type { resolveCommitMessageSettings } from '../text-generation/commit-message-text-generation'
import type { CommitMessageAgentEnvironmentResolvers } from '../text-generation/execution/commit-message-agent-environment'
import type {
  runWorkspaceMemoryDistillation,
  WorkspaceMemoryDistillExecutionOutcome
} from './workspace-memory-distiller'
import {
  workspaceMemoryHash,
  type PersistedWorkspaceMemoryState,
  type WorkspaceMemoryStore
} from './workspace-memory-store'
import { isSubstantiveDistillTranscript } from './workspace-memory-transcript'
import {
  ensureWorkspaceMemorySessionEntry,
  sessionContextEpoch,
  stampPendingUpdatesForOtherSessions
} from './workspace-memory-turn-planner'

const MAX_BACKFILL_SESSIONS = 6

export type EffectiveDistillSettings = Parameters<typeof resolveCommitMessageSettings>[0] &
  WorkspaceMemorySettingsInput

export type PendingSessionDistillBuffer = {
  workspaceId: string
  sessionId: string
  snippets: string[]
  latestSequence: number | null
  timer: ReturnType<typeof setTimeout> | null
}

export type SessionDistillBatch = {
  sessionId: string | undefined
  chunks: string[]
  throughSequence: number | null
}

export async function collectWorkspaceBackfillBatches(input: {
  workspaceId: string
  activeSessionId?: string
  state: PersistedWorkspaceMemoryState
  workspaceRecords: readonly AgentSessionRecord[]
  getRecord: (sessionId: string) => AgentSessionRecord | null
  isEligible: (record: AgentSessionRecord | null | undefined) => record is AgentSessionRecord
  takePending: (sessionId: string) => PendingSessionDistillBuffer | undefined
  takeRemainingWorkspacePending: (workspaceId: string) => PendingSessionDistillBuffer[]
  readChunksForSession: (
    sessionId: string,
    afterSequence: number | null
  ) => Promise<{ chunks: string[]; throughSequence: number | null }>
}): Promise<SessionDistillBatch[]> {
  const { workspaceId, activeSessionId, state } = input
  const eligible = input.workspaceRecords.filter(
    (record) => input.isEligible(record) && !state.sessions[record.sessionId]?.bypassed
  )
  if (activeSessionId && !eligible.some((record) => record.sessionId === activeSessionId)) {
    const activeRecord = input.getRecord(activeSessionId)
    if (
      input.isEligible(activeRecord) &&
      activeRecord.location.workspaceId === workspaceId &&
      !state.sessions[activeSessionId]?.bypassed
    ) {
      eligible.push(activeRecord)
    }
  }
  const newestFirst = [...eligible].sort((a, b) => b.updatedAt - a.updatedAt)
  const selected = newestFirst.slice(0, MAX_BACKFILL_SESSIONS)
  if (activeSessionId && !selected.some((record) => record.sessionId === activeSessionId)) {
    const activeRecord = newestFirst.find((record) => record.sessionId === activeSessionId)
    if (activeRecord) {
      selected[selected.length - 1] = activeRecord
    }
  }
  // Oldest -> newest so newer decisions supersede earlier ones.
  selected.sort((a, b) => a.updatedAt - b.updatedAt)

  const batches: SessionDistillBatch[] = []
  for (const record of selected) {
    const sid = record.sessionId
    const pending = input.takePending(sid)
    const cursor = state.sessions[sid]?.extractedThroughSequence ?? null
    const journal = await input.readChunksForSession(sid, cursor)
    const chunks = journal.chunks.filter(isSubstantiveDistillTranscript)
    if (chunks.length > 0) {
      batches.push({ sessionId: sid, chunks, throughSequence: journal.throughSequence })
    } else if (pending) {
      const fallback = pending.snippets.join('\n\n').trim()
      if (isSubstantiveDistillTranscript(fallback)) {
        batches.push({
          sessionId: sid,
          chunks: [fallback],
          throughSequence: pending.latestSequence
        })
      }
    }
  }
  if (batches.length === 0) {
    const remaining = input.takeRemainingWorkspacePending(workspaceId)
    const fallback = remaining
      .flatMap((entry) => entry.snippets)
      .join('\n\n')
      .trim()
    if (isSubstantiveDistillTranscript(fallback)) {
      batches.push({ sessionId: activeSessionId, chunks: [fallback], throughSequence: null })
    }
  }
  return batches
}

export async function buildSingleSessionDistillBatch(input: {
  sessionId: string
  pending: PendingSessionDistillBuffer
  state: PersistedWorkspaceMemoryState
  readChunksForSession: (
    sessionId: string,
    afterSequence: number | null
  ) => Promise<{ chunks: string[]; throughSequence: number | null }>
}): Promise<SessionDistillBatch | null> {
  if (input.state.sessions[input.sessionId]?.bypassed) {
    return null
  }
  const cursor = input.state.sessions[input.sessionId]?.extractedThroughSequence ?? null
  const journal = await input.readChunksForSession(input.sessionId, cursor)
  const chunks = journal.chunks.filter(isSubstantiveDistillTranscript)
  if (chunks.length > 0) {
    return { sessionId: input.sessionId, chunks, throughSequence: journal.throughSequence }
  }
  const fallback = input.pending.snippets.join('\n\n').trim()
  return isSubstantiveDistillTranscript(fallback)
    ? {
        sessionId: input.sessionId,
        chunks: [fallback],
        throughSequence: input.pending.latestSequence
      }
    : null
}

function advanceSessionCursor(input: {
  state: PersistedWorkspaceMemoryState
  sessionId: string | undefined
  throughSequence: number | null
  now: number
  getRecord: (sessionId: string) => AgentSessionRecord | null
  updatedMemory?: { text: string; hash: string }
}): void {
  if (!input.sessionId) {
    return
  }
  const record = input.getRecord(input.sessionId)
  const entry = ensureWorkspaceMemorySessionEntry(
    input.state,
    input.sessionId,
    record ? sessionContextEpoch(record) : 'root',
    input.now
  )
  if (input.updatedMemory) {
    entry.lastSeenText = input.updatedMemory.text
    entry.lastSeenHash = input.updatedMemory.hash
    entry.pendingUpdateSince = null
    entry.forceSyncNextTurn = false
  }
  if (input.throughSequence !== null) {
    entry.extractedThroughSequence = Math.max(
      entry.extractedThroughSequence ?? 0,
      input.throughSequence
    )
  }
  entry.updatedAt = input.now
}

export async function runWorkspaceDistillBatchSequence(input: {
  workspaceId: string
  batches: readonly SessionDistillBatch[]
  settings: EffectiveDistillSettings
  signal: AbortSignal
  store: WorkspaceMemoryStore
  getRecord: (sessionId: string) => AgentSessionRecord | null
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
  now: () => number
  runner: typeof runWorkspaceMemoryDistillation
}): Promise<WorkspaceMemoryDistillExecutionOutcome> {
  const commitState = (
    mutate: (state: PersistedWorkspaceMemoryState) => void | Promise<void>
  ): Promise<void> =>
    input.store.withWorkspaceLock(input.workspaceId, async () => {
      const state = await input.store.readState(input.workspaceId)
      await mutate(state)
      await input.store.writeState(input.workspaceId, state)
    })

  const initialMemory = await input.store.withWorkspaceLock(input.workspaceId, async () => {
    const [memory, state] = await Promise.all([
      input.store.readMemory(input.workspaceId),
      input.store.readState(input.workspaceId)
    ])
    if (state.lastDistillError !== null) {
      state.lastDistillError = null
      await input.store.writeState(input.workspaceId, state)
    }
    return memory
  })
  let currentMemory = initialMemory.trim()
  let anyUpdated = false
  let lastAgentLabel = ''
  let lastError: string | null = null
  const singleSessionSelfDistill = input.batches.length === 1

  for (const batch of input.batches) {
    let batchFailed = false
    for (const chunk of batch.chunks) {
      if (input.signal.aborted) {
        return { status: 'skipped', reason: 'Distillation canceled.' }
      }
      const outcome = await input.runner(
        { currentMemory, transcript: chunk, signal: input.signal },
        { getSettings: () => input.settings, getAgentEnvResolvers: input.getAgentEnvResolvers }
      )
      const now = input.now()
      if (outcome.status === 'updated') {
        currentMemory = outcome.nextMemory.trim()
        anyUpdated = true
        lastAgentLabel = outcome.agentLabel
        lastError = null
        const nextHash = workspaceMemoryHash(currentMemory)
        await commitState(async (state) => {
          await input.store.writeMemory(input.workspaceId, currentMemory)
          state.version += 1
          state.updatedAt = now
          state.lastDistilledAt = now
          state.lastDistillError = null
          state.lastDistillAgentLabel = outcome.agentLabel
          stampPendingUpdatesForOtherSessions(
            state,
            nextHash,
            now,
            singleSessionSelfDistill ? batch.sessionId : undefined
          )
        })
      } else if (outcome.status === 'unchanged') {
        lastAgentLabel = outcome.agentLabel
        lastError = null
        await commitState((state) => {
          state.lastDistilledAt = now
          state.lastDistillError = null
          state.lastDistillAgentLabel = outcome.agentLabel
        })
      } else if (outcome.status === 'failed') {
        batchFailed = true
        lastError = outcome.reason
        await commitState((state) => {
          state.lastDistillError = outcome.reason
        })
        break
      } else if (outcome.status === 'inactive') {
        return outcome
      }
    }
    if (!batchFailed) {
      await commitState((state) => {
        advanceSessionCursor({
          state,
          sessionId: batch.sessionId,
          throughSequence: batch.throughSequence,
          now: input.now(),
          getRecord: input.getRecord,
          updatedMemory:
            singleSessionSelfDistill && anyUpdated
              ? { text: currentMemory, hash: workspaceMemoryHash(currentMemory) }
              : undefined
        })
      })
    }
  }

  if (anyUpdated) {
    if (lastError) {
      await commitState((state) => {
        if (state.lastDistillError === lastError) {
          state.lastDistillError = null
        }
      })
    }
    const net = computeWorkspaceMemoryDiff(initialMemory, currentMemory)
    return {
      status: 'updated',
      nextMemory: currentMemory,
      addedCount: net.kind === 'delta' ? net.added.length : 1,
      removedCount: net.kind === 'delta' ? net.removed.length : 0,
      agentLabel: lastAgentLabel || 'extractor'
    }
  }
  return lastError
    ? { status: 'failed', reason: lastError }
    : { status: 'unchanged', agentLabel: lastAgentLabel || 'extractor' }
}
