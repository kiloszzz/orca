import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  isWorkspaceMemoryActive,
  normalizeWorkspaceMemorySettings
} from '../../shared/workspace-memory/workspace-memory-types'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import type {
  TurnEndedRows,
  TurnEndedVerdict
} from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { CommitMessageAgentEnvironmentResolvers } from '../text-generation/execution/commit-message-agent-environment'
import {
  buildSingleSessionDistillBatch,
  collectWorkspaceBackfillBatches,
  runWorkspaceDistillBatchSequence,
  type EffectiveDistillSettings,
  type PendingSessionDistillBuffer,
  type SessionDistillBatch
} from './workspace-memory-backfill-batches'
import {
  runWorkspaceMemoryDistillation,
  type WorkspaceMemoryDistillExecutionOutcome
} from './workspace-memory-distiller'
import type { WorkspaceMemoryStore } from './workspace-memory-store'
import {
  extractDistillTranscriptFromItems,
  readSessionJournalChunksForDistill
} from './workspace-memory-transcript'

export type WorkspaceMemoryDistillCoordinatorDeps = {
  store: WorkspaceMemoryStore
  getEffectiveSettings: () => Promise<EffectiveDistillSettings>
  getHost: () => StructuredAgentSessionHost | null
  getRecord: (sessionId: string) => AgentSessionRecord | null
  listWorkspaceRecords?: (workspaceId: string) => AgentSessionRecord[]
  readSessionChunks?: (
    sessionId: string,
    afterSequence: number | null
  ) => Promise<{ chunks: string[]; throughSequence: number | null }>
  isEligible: (record: AgentSessionRecord | null | undefined) => record is AgentSessionRecord
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
  now: () => number
  onChanged?: (workspaceId: string) => void
  runDistillation?: typeof runWorkspaceMemoryDistillation
}

export class WorkspaceMemoryDistillCoordinator {
  private readonly pendingBySession = new Map<string, PendingSessionDistillBuffer>()
  private readonly distillingWorkspaces = new Set<string>()
  private readonly inFlightByWorkspace = new Map<
    string,
    Promise<WorkspaceMemoryDistillExecutionOutcome>
  >()
  private readonly abortByWorkspace = new Map<string, AbortController>()

  constructor(private readonly deps: WorkspaceMemoryDistillCoordinatorDeps) {}

  isDistilling(workspaceId: string): boolean {
    return this.distillingWorkspaces.has(workspaceId) || this.inFlightByWorkspace.has(workspaceId)
  }

  clearSessionTimer(sessionId: string): void {
    const pending = this.pendingBySession.get(sessionId)
    if (pending?.timer) {
      clearTimeout(pending.timer)
      pending.timer = null
    }
  }

  dropSession(sessionId: string): void {
    this.clearSessionTimer(sessionId)
    this.pendingBySession.delete(sessionId)
  }

  clearWorkspacePending(workspaceId: string): void {
    for (const [sessionId, pending] of this.pendingBySession.entries()) {
      if (pending.workspaceId === workspaceId) {
        this.dropSession(sessionId)
      }
    }
  }

  flushSessionOnClose(sessionId: string): void {
    if (this.pendingBySession.has(sessionId)) {
      void this.flushPendingSession(sessionId)
    }
  }

  cancelWorkspace(workspaceId: string): void {
    this.clearWorkspacePending(workspaceId)
    this.abortByWorkspace.get(workspaceId)?.abort()
  }

  dispose(): void {
    for (const sessionId of this.pendingBySession.keys()) {
      this.dropSession(sessionId)
    }
    for (const controller of this.abortByWorkspace.values()) {
      controller.abort()
    }
    this.abortByWorkspace.clear()
  }

  observeTurnEnded(
    sessionId: string,
    readItems: (since: number | null) => Promise<TurnEndedRows>,
    ended?: TurnEndedVerdict
  ): void {
    if (ended?.outcome !== 'success') {
      return
    }
    const record = this.deps.getRecord(sessionId)
    if (!this.deps.isEligible(record)) {
      return
    }
    void (async () => {
      const settings = await this.deps.getEffectiveSettings()
      if (!isWorkspaceMemoryActive(settings)) {
        return
      }
      const memorySettings = normalizeWorkspaceMemorySettings(settings.workspaceMemory)
      const workspaceId = record.location.workspaceId
      const state = await this.deps.store.readState(workspaceId)
      const existing = state.sessions[sessionId]
      if (existing?.bypassed) {
        return
      }
      const pending = this.pendingBySession.get(sessionId)
      const since = pending?.latestSequence ?? existing?.extractedThroughSequence ?? null
      const rows = await readItems(since).catch(() => null)
      const snippet = rows ? extractDistillTranscriptFromItems(rows.items) : ''
      if (!rows || !snippet) {
        return
      }
      const nextPending: PendingSessionDistillBuffer = pending ?? {
        workspaceId,
        sessionId,
        snippets: [],
        latestSequence: since,
        timer: null
      }
      nextPending.snippets.push(snippet)
      if (typeof rows.head === 'number') {
        nextPending.latestSequence = Math.max(nextPending.latestSequence ?? 0, rows.head)
      }
      this.pendingBySession.set(sessionId, nextPending)
      this.scheduleIdleDistill(sessionId, memorySettings.idleDistillMinutes * 60_000)
    })()
  }

  async distillNow(
    workspaceId: string,
    activeSessionId?: string
  ): Promise<WorkspaceMemoryDistillExecutionOutcome> {
    if (!isWorkspaceMemoryActive(await this.deps.getEffectiveSettings())) {
      return { status: 'inactive' }
    }
    return this.joinOrStartFlight(workspaceId, () =>
      this.runWorkspaceBackfill(workspaceId, activeSessionId)
    )
  }

  private async joinOrStartFlight(
    workspaceId: string,
    start: () => Promise<WorkspaceMemoryDistillExecutionOutcome>
  ): Promise<WorkspaceMemoryDistillExecutionOutcome> {
    const existing = this.inFlightByWorkspace.get(workspaceId)
    if (existing) {
      return existing
    }
    const flight = start()
    this.inFlightByWorkspace.set(workspaceId, flight)
    try {
      return await flight
    } finally {
      if (this.inFlightByWorkspace.get(workspaceId) === flight) {
        this.inFlightByWorkspace.delete(workspaceId)
      }
    }
  }

  private readChunksForSession(sessionId: string, afterSequence: number | null) {
    return this.deps.readSessionChunks
      ? this.deps.readSessionChunks(sessionId, afterSequence)
      : readSessionJournalChunksForDistill(this.deps.getHost(), sessionId, afterSequence)
  }

  private takePending(sessionId: string): PendingSessionDistillBuffer | undefined {
    const entry = this.pendingBySession.get(sessionId)
    this.dropSession(sessionId)
    return entry
  }

  private async runWorkspaceBackfill(
    workspaceId: string,
    activeSessionId?: string
  ): Promise<WorkspaceMemoryDistillExecutionOutcome> {
    const host = this.deps.getHost()
    const workspaceRecords = this.deps.listWorkspaceRecords
      ? this.deps.listWorkspaceRecords(workspaceId)
      : host
        ? host.deps.store
            .listRecords()
            .filter((record) => record.location.workspaceId === workspaceId)
        : []
    const batches = await collectWorkspaceBackfillBatches({
      workspaceId,
      activeSessionId,
      state: await this.deps.store.readState(workspaceId),
      workspaceRecords,
      getRecord: this.deps.getRecord,
      isEligible: this.deps.isEligible,
      takePending: (sid) => this.takePending(sid),
      takeRemainingWorkspacePending: (wsId) => {
        const entries: PendingSessionDistillBuffer[] = []
        for (const [sid, entry] of this.pendingBySession.entries()) {
          if (entry.workspaceId === wsId) {
            this.dropSession(sid)
            entries.push(entry)
          }
        }
        return entries
      },
      readChunksForSession: (sid, after) => this.readChunksForSession(sid, after)
    })
    if (batches.length === 0) {
      return { status: 'skipped', reason: 'No new substantive conversation turns to distill.' }
    }
    return this.executeDistillBatches(workspaceId, batches)
  }

  private scheduleIdleDistill(sessionId: string, delayMs: number): void {
    const pending = this.pendingBySession.get(sessionId)
    if (!pending) {
      return
    }
    this.clearSessionTimer(sessionId)
    pending.timer = setTimeout(() => {
      pending.timer = null
      void this.flushPendingSession(sessionId)
    }, delayMs)
    pending.timer.unref?.()
  }

  private async flushPendingSession(sessionId: string): Promise<void> {
    const pending = this.takePending(sessionId)
    if (!pending || this.inFlightByWorkspace.has(pending.workspaceId)) {
      return
    }
    const batch = await buildSingleSessionDistillBatch({
      sessionId,
      pending,
      state: await this.deps.store.readState(pending.workspaceId),
      readChunksForSession: (sid, after) => this.readChunksForSession(sid, after)
    })
    if (!batch) {
      return
    }
    await this.joinOrStartFlight(pending.workspaceId, () =>
      this.executeDistillBatches(pending.workspaceId, [batch])
    )
  }

  private async executeDistillBatches(
    workspaceId: string,
    batches: readonly SessionDistillBatch[]
  ): Promise<WorkspaceMemoryDistillExecutionOutcome> {
    const settings = await this.deps.getEffectiveSettings()
    if (!isWorkspaceMemoryActive(settings)) {
      return { status: 'inactive' }
    }
    const runner = this.deps.runDistillation ?? runWorkspaceMemoryDistillation
    const controller = new AbortController()
    this.abortByWorkspace.set(workspaceId, controller)
    this.distillingWorkspaces.add(workspaceId)
    this.deps.onChanged?.(workspaceId)
    try {
      // Never hold store.withWorkspaceLock across LLM calls so live chat sends are never blocked.
      return await runWorkspaceDistillBatchSequence({
        workspaceId,
        batches,
        settings,
        signal: controller.signal,
        store: this.deps.store,
        getRecord: this.deps.getRecord,
        getAgentEnvResolvers: this.deps.getAgentEnvResolvers,
        now: this.deps.now,
        runner
      })
    } finally {
      this.distillingWorkspaces.delete(workspaceId)
      if (this.abortByWorkspace.get(workspaceId) === controller) {
        this.abortByWorkspace.delete(workspaceId)
      }
      this.deps.onChanged?.(workspaceId)
    }
  }
}
