import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { normalizeSourceControlAiSettings } from '../../shared/source-control/ai/settings/source-control-ai-settings'
import { countWorkspaceMemoryLines } from '../../shared/workspace-memory/workspace-memory-diff'
import {
  isWorkspaceMemoryActive,
  normalizeWorkspaceMemorySettings,
  resolveExplicitWorkspaceMemoryAgent,
  WORKSPACE_MEMORY_MAX_LINES,
  type WorkspaceMemoryDistillResult,
  type WorkspaceMemoryHostConfig,
  type WorkspaceMemoryReadResult,
  type WorkspaceMemorySettingsInput
} from '../../shared/workspace-memory/workspace-memory-types'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { StructuredAgentSessionTurnContext } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { resolveCommitMessageSettings } from '../text-generation/commit-message-text-generation'
import type { CommitMessageAgentEnvironmentResolvers } from '../text-generation/execution/commit-message-agent-environment'
import { WorkspaceMemoryDistillCoordinator } from './workspace-memory-distill-coordinator'
import type { runWorkspaceMemoryDistillation } from './workspace-memory-distiller'
import { workspaceMemoryHash, WorkspaceMemoryStore } from './workspace-memory-store'
import {
  buildWorkspaceMemorySessionView,
  buildWorkspaceMemoryTurnPlan,
  ensureWorkspaceMemorySessionEntry,
  sessionContextEpoch,
  stampPendingUpdatesForOtherSessions
} from './workspace-memory-turn-planner'

export type WorkspaceMemoryServiceSettings = Parameters<typeof resolveCommitMessageSettings>[0] &
  WorkspaceMemorySettingsInput

export type WorkspaceMemoryServiceDeps = {
  resolveRootDirectory: () => string
  getSettings: () => WorkspaceMemoryServiceSettings
  getHost: () => StructuredAgentSessionHost | null
  getRecord?: (sessionId: string) => AgentSessionRecord | null
  listWorkspaceRecords?: (workspaceId: string) => AgentSessionRecord[]
  readSessionChunks?: (
    sessionId: string,
    afterSequence: number | null
  ) => Promise<{ chunks: string[]; throughSequence: number | null }>
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
  isBotHome: (workspaceId: string) => boolean
  isOrchestrationWorker: (record: AgentSessionRecord) => boolean
  now?: () => number
  onChanged?: (workspaceId: string) => void
  runDistillation?: typeof runWorkspaceMemoryDistillation
}

export class WorkspaceMemoryService {
  readonly store: WorkspaceMemoryStore
  private readonly now: () => number
  private readonly distiller: WorkspaceMemoryDistillCoordinator
  private hostConfigCache: WorkspaceMemoryHostConfig | null | undefined = undefined

  constructor(private readonly deps: WorkspaceMemoryServiceDeps) {
    this.store = new WorkspaceMemoryStore(deps.resolveRootDirectory)
    this.now = deps.now ?? Date.now
    this.distiller = new WorkspaceMemoryDistillCoordinator({
      store: this.store,
      getEffectiveSettings: () => this.effectiveSettings(),
      getHost: deps.getHost,
      getRecord: (sessionId) => this.sessionRecord(sessionId),
      listWorkspaceRecords: deps.listWorkspaceRecords,
      readSessionChunks: deps.readSessionChunks,
      isEligible: (record): record is AgentSessionRecord => this.isEligibleRecord(record),
      getAgentEnvResolvers: deps.getAgentEnvResolvers,
      now: this.now,
      onChanged: deps.onChanged,
      runDistillation: deps.runDistillation
    })
  }

  private async effectiveSettings(): Promise<WorkspaceMemoryServiceSettings> {
    const local = this.deps.getSettings()
    if (
      local.workspaceMemory !== undefined ||
      local.sourceControlAi?.actions?.workspaceMemory?.agentId
    ) {
      return local
    }
    if (this.hostConfigCache === undefined) {
      this.hostConfigCache = await this.store.readHostConfig()
    }
    const synced = this.hostConfigCache
    if (!synced) {
      return local
    }
    const normalizedSource = normalizeSourceControlAiSettings(
      local.sourceControlAi,
      local.commitMessageAi
    )
    return {
      ...local,
      workspaceMemory: synced.settings,
      sourceControlAi: {
        ...normalizedSource,
        ...(synced.customAgentCommand ? { customAgentCommand: synced.customAgentCommand } : {}),
        actions: {
          ...normalizedSource.actions,
          ...(synced.recipe ? { workspaceMemory: synced.recipe } : {})
        },
        modelOverridesByOperation: {
          ...normalizedSource.modelOverridesByOperation,
          ...(synced.modelChoice ? { workspaceMemory: synced.modelChoice } : {})
        }
      }
    }
  }

  private isEligibleRecord(
    record: AgentSessionRecord | null | undefined
  ): record is AgentSessionRecord {
    return (
      Boolean(record) &&
      !this.deps.isBotHome(record!.location.workspaceId) &&
      !this.deps.isOrchestrationWorker(record!)
    )
  }

  private sessionRecord(sessionId: string): AgentSessionRecord | null {
    return (
      this.deps.getRecord?.(sessionId) ??
      this.deps.getHost()?.deps.store.getRecord(sessionId) ??
      null
    )
  }

  private async planForSession(sessionId: string) {
    const record = this.sessionRecord(sessionId)
    if (!this.isEligibleRecord(record)) {
      return null
    }
    return buildWorkspaceMemoryTurnPlan({
      record,
      settings: await this.effectiveSettings(),
      store: this.store,
      now: this.now,
      onChanged: this.deps.onChanged
    })
  }

  readonly turnContext: StructuredAgentSessionTurnContext = {
    plan: (sessionId) => this.planForSession(sessionId),
    launchUpdate: (sessionId) => this.planForSession(sessionId),
    handedOver: (sessionId) => this.distiller.clearSessionTimer(sessionId),
    turnEnded: (sessionId, _turnId, readItems, _writeNote, ended) =>
      this.distiller.observeTurnEnded(sessionId, readItems, ended)
  }

  flushSessionOnClose(sessionId: string): void {
    this.distiller.flushSessionOnClose(sessionId)
  }

  async read(workspaceId: string, sessionId?: string): Promise<WorkspaceMemoryReadResult> {
    const settings = await this.effectiveSettings()
    const memorySettings = normalizeWorkspaceMemorySettings(settings.workspaceMemory)
    const extractorAgentId = resolveExplicitWorkspaceMemoryAgent(settings)
    const [content, state] = await Promise.all([
      this.store.readMemory(workspaceId),
      this.store.readState(workspaceId)
    ])
    const trimmed = content.trim()
    return {
      workspaceId,
      active: isWorkspaceMemoryActive(settings),
      enabled: memorySettings.enabled,
      extractorConfigured: extractorAgentId !== null,
      extractorAgentId,
      content: trimmed,
      lineCount: countWorkspaceMemoryLines(trimmed),
      maxLines: WORKSPACE_MEMORY_MAX_LINES,
      updatedAt: state.updatedAt,
      version: state.version,
      distilling: this.distiller.isDistilling(workspaceId),
      lastDistilledAt: state.lastDistilledAt,
      lastDistillError: state.lastDistillError,
      lastDistillAgentLabel: state.lastDistillAgentLabel,
      session: buildWorkspaceMemorySessionView(
        state,
        workspaceMemoryHash(trimmed),
        trimmed.length > 0,
        sessionId,
        memorySettings.autoInjectDelayMinutes,
        this.now()
      )
    }
  }

  async write(
    workspaceId: string,
    content: string,
    sessionId?: string
  ): Promise<WorkspaceMemoryReadResult> {
    const now = this.now()
    const trimmed = content.trim()
    if (trimmed === '') {
      this.distiller.clearWorkspacePending(workspaceId)
    }
    await this.store.withWorkspaceLock(workspaceId, async () => {
      const state = await this.store.readState(workspaceId)
      await this.store.writeMemory(workspaceId, trimmed)
      state.version += 1
      state.updatedAt = now
      state.lastDistillError = null
      if (trimmed === '') {
        // Clearing memory resets injection snapshots and extraction cursors for a clean rebuild.
        for (const entry of Object.values(state.sessions)) {
          entry.lastSeenText = null
          entry.lastSeenHash = null
          entry.pendingUpdateSince = null
          entry.forceSyncNextTurn = false
          entry.extractedThroughSequence = null
        }
      } else {
        stampPendingUpdatesForOtherSessions(state, workspaceMemoryHash(trimmed), now, sessionId)
      }
      await this.store.writeState(workspaceId, state)
    })
    this.deps.onChanged?.(workspaceId)
    return this.read(workspaceId, sessionId)
  }

  private async mutateSessionEntry(
    workspaceId: string,
    sessionId: string,
    mutate: (entry: ReturnType<typeof ensureWorkspaceMemorySessionEntry>) => void
  ): Promise<WorkspaceMemoryReadResult> {
    const now = this.now()
    await this.store.withWorkspaceLock(workspaceId, async () => {
      const state = await this.store.readState(workspaceId)
      const record = this.sessionRecord(sessionId)
      const entry = ensureWorkspaceMemorySessionEntry(
        state,
        sessionId,
        record ? sessionContextEpoch(record) : 'root',
        now
      )
      mutate(entry)
      entry.updatedAt = now
      await this.store.writeState(workspaceId, state)
    })
    this.deps.onChanged?.(workspaceId)
    return this.read(workspaceId, sessionId)
  }

  queueSyncForSession(workspaceId: string, sessionId: string): Promise<WorkspaceMemoryReadResult> {
    return this.mutateSessionEntry(workspaceId, sessionId, (entry) => {
      entry.forceSyncNextTurn = true
    })
  }

  setSessionBypass(
    workspaceId: string,
    sessionId: string,
    bypassed: boolean
  ): Promise<WorkspaceMemoryReadResult> {
    if (bypassed) {
      this.distiller.dropSession(sessionId)
    }
    return this.mutateSessionEntry(workspaceId, sessionId, (entry) => {
      entry.bypassed = bypassed
    })
  }

  async distillNow(workspaceId: string, sessionId?: string): Promise<WorkspaceMemoryDistillResult> {
    const outcome = await this.distiller.distillNow(workspaceId, sessionId)
    const snapshot = await this.read(workspaceId, sessionId)
    if (outcome.status === 'updated') {
      return {
        status: 'updated',
        addedCount: outcome.addedCount,
        removedCount: outcome.removedCount,
        snapshot
      }
    }
    if (outcome.status === 'inactive') {
      return {
        status: 'inactive',
        reason: 'Enable workspace memory and select an extraction model in Settings -> Chat.',
        snapshot
      }
    }
    return outcome.status === 'unchanged'
      ? { status: 'unchanged', snapshot }
      : { status: outcome.status, reason: outcome.reason, snapshot }
  }

  async syncHostConfig(config: WorkspaceMemoryHostConfig): Promise<void> {
    this.hostConfigCache = config
    await this.store.writeHostConfig(config)
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    this.distiller.cancelWorkspace(workspaceId)
    await this.store.deleteWorkspace(workspaceId)
  }

  dispose(): void {
    this.distiller.dispose()
  }
}
