import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../agent-launch/catalog/tui-agent-config'
import { isTuiAgentEnabled } from '../agent-launch/catalog/tui-agent-selection'
import type { GlobalSettings } from '../settings/global-settings-types'
import {
  isCustomAgentId,
  type CustomAgentId
} from '../source-control/ai/generation/commit-message-agent-spec'
import { normalizeSourceControlAiSettings } from '../source-control/ai/settings/source-control-ai-settings'
import type { SourceControlActionRecipe } from '../source-control/ai/recipes/source-control-ai-actions'
import type { SourceControlAiModelChoice } from '../source-control/ai/settings/source-control-ai-settings-types'

export const WORKSPACE_MEMORY_MAX_LINES = 80
export const WORKSPACE_MEMORY_MAX_CHARS = 5_000
export const DEFAULT_WORKSPACE_MEMORY_IDLE_DISTILL_MINUTES = 3
export const DEFAULT_WORKSPACE_MEMORY_AUTO_INJECT_DELAY_MINUTES = 5
export const MAX_WORKSPACE_MEMORY_MINUTES = 1_440

export type WorkspaceMemorySettings = {
  enabled: boolean
  /** Minutes of idle time after a completed turn before distilling incremental facts. */
  idleDistillMinutes: number
  /** Minutes to wait after external memory updates before auto-injecting diff on next turn; null = manual only. */
  autoInjectDelayMinutes: number | null
}

export type WorkspaceMemoryGlobalSettings = {
  /** Per-workspace shared memory across chats; requires an explicit extraction agent to take effect. */
  workspaceMemory?: WorkspaceMemorySettings
}

export const DEFAULT_WORKSPACE_MEMORY_SETTINGS: WorkspaceMemorySettings = {
  enabled: false,
  idleDistillMinutes: DEFAULT_WORKSPACE_MEMORY_IDLE_DISTILL_MINUTES,
  autoInjectDelayMinutes: DEFAULT_WORKSPACE_MEMORY_AUTO_INJECT_DELAY_MINUTES
}

function clampMinutes(value: unknown, fallback: number, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  const rounded = Math.round(value)
  return Math.min(MAX_WORKSPACE_MEMORY_MINUTES, Math.max(min, rounded))
}

const WorkspaceMemorySettingsInputSchema = lazyZodSchema(() =>
  z.object({
    enabled: z.unknown().optional(),
    idleDistillMinutes: z.unknown().optional(),
    autoInjectDelayMinutes: z.unknown().optional()
  })
)

const ModelChoiceInputSchema = lazyZodSchema(() =>
  z.object({
    selectedModelByAgent: z.record(z.string(), z.unknown()).optional(),
    selectedModelByAgentByHost: z
      .record(z.string(), z.record(z.string(), z.unknown()).catch({}))
      .optional(),
    selectedThinkingByModel: z.record(z.string(), z.unknown()).optional()
  })
)

export function normalizeWorkspaceMemorySettings(value: unknown): WorkspaceMemorySettings {
  const parsed = WorkspaceMemorySettingsInputSchema.safeParse(value)
  if (!parsed.success) {
    return { ...DEFAULT_WORKSPACE_MEMORY_SETTINGS }
  }
  const enabled = parsed.data.enabled === true
  const idleDistillMinutes = clampMinutes(
    parsed.data.idleDistillMinutes,
    DEFAULT_WORKSPACE_MEMORY_IDLE_DISTILL_MINUTES,
    1
  )
  const rawAutoInject = parsed.data.autoInjectDelayMinutes
  const autoInjectDelayMinutes =
    rawAutoInject === null
      ? null
      : clampMinutes(rawAutoInject, DEFAULT_WORKSPACE_MEMORY_AUTO_INJECT_DELAY_MINUTES, 0)
  return { enabled, idleDistillMinutes, autoInjectDelayMinutes }
}

function filterAgentStringMap(
  raw: Record<string, unknown> | undefined
): Partial<Record<TuiAgent, string>> | undefined {
  if (!raw) {
    return undefined
  }
  const result: Partial<Record<TuiAgent, string>> = {}
  let count = 0
  for (const [key, entry] of Object.entries(raw)) {
    if (isTuiAgent(key) && typeof entry === 'string') {
      result[key] = entry
      count += 1
    }
  }
  return count > 0 ? result : undefined
}

export function normalizeWorkspaceMemoryModelChoice(
  value: unknown
): SourceControlAiModelChoice | null {
  const parsed = ModelChoiceInputSchema.safeParse(value)
  if (!parsed.success) {
    return null
  }
  const selectedModelByAgent = filterAgentStringMap(parsed.data.selectedModelByAgent)
  let selectedModelByAgentByHost:
    | Partial<Record<string, Partial<Record<TuiAgent, string>>>>
    | undefined
  if (parsed.data.selectedModelByAgentByHost) {
    const byHost: Partial<Record<string, Partial<Record<TuiAgent, string>>>> = {}
    let hostCount = 0
    for (const [hostId, agentMap] of Object.entries(parsed.data.selectedModelByAgentByHost)) {
      const filtered = filterAgentStringMap(agentMap)
      if (filtered) {
        byHost[hostId] = filtered
        hostCount += 1
      }
    }
    if (hostCount > 0) {
      selectedModelByAgentByHost = byHost
    }
  }
  let selectedThinkingByModel: Record<string, string> | undefined
  if (parsed.data.selectedThinkingByModel) {
    const thinking: Record<string, string> = {}
    let thinkingCount = 0
    for (const [modelId, level] of Object.entries(parsed.data.selectedThinkingByModel)) {
      if (typeof level === 'string') {
        thinking[modelId] = level
        thinkingCount += 1
      }
    }
    if (thinkingCount > 0) {
      selectedThinkingByModel = thinking
    }
  }
  if (!selectedModelByAgent && !selectedModelByAgentByHost && !selectedThinkingByModel) {
    return null
  }
  return {
    ...(selectedModelByAgent ? { selectedModelByAgent } : {}),
    ...(selectedModelByAgentByHost ? { selectedModelByAgentByHost } : {}),
    ...(selectedThinkingByModel ? { selectedThinkingByModel } : {})
  }
}

export type WorkspaceMemorySettingsInput = Partial<
  Pick<
    GlobalSettings,
    | 'workspaceMemory'
    | 'sourceControlAi'
    | 'commitMessageAi'
    | 'disabledTuiAgents'
    | 'antigravityChatAuth'
  >
>

/** Only an explicitly chosen extractor agent activates workspace memory; never fall back to global defaults. */
export function resolveExplicitWorkspaceMemoryAgent(
  settings: WorkspaceMemorySettingsInput | null | undefined
): TuiAgent | CustomAgentId | null {
  if (!settings) {
    return null
  }
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const agentId = source.actions?.workspaceMemory?.agentId ?? null
  if (!agentId) {
    return null
  }
  if (isCustomAgentId(agentId)) {
    return source.customAgentCommand.trim().length > 0 ? agentId : null
  }
  return isTuiAgentEnabled(agentId, settings.disabledTuiAgents) ? agentId : null
}

/** True only when workspace memory is enabled AND an explicit extraction agent is configured. */
export function isWorkspaceMemoryActive(
  settings: WorkspaceMemorySettingsInput | null | undefined
): boolean {
  if (!settings) {
    return false
  }
  return (
    normalizeWorkspaceMemorySettings(settings.workspaceMemory).enabled &&
    resolveExplicitWorkspaceMemoryAgent(settings) !== null
  )
}

/** Compact config pushed from desktop to remote orcad hosts so remote workspaces share the same policy. */
export type WorkspaceMemoryHostConfig = {
  settings: WorkspaceMemorySettings
  recipe: SourceControlActionRecipe | null
  modelChoice: SourceControlAiModelChoice | null
  customAgentCommand: string
}

export type WorkspaceMemorySessionStateView = {
  sessionId: string
  bypassed: boolean
  hasInjected: boolean
  hasPendingUpdate: boolean
  pendingUpdateSince: number | null
  forceSyncNextTurn: boolean
  autoInjectAt: number | null
  willSyncNextTurn: boolean
}

export type WorkspaceMemoryReadResult = {
  workspaceId: string
  active: boolean
  enabled: boolean
  extractorConfigured: boolean
  extractorAgentId: TuiAgent | CustomAgentId | null
  content: string
  lineCount: number
  maxLines: number
  updatedAt: number | null
  version: number
  distilling: boolean
  lastDistilledAt: number | null
  lastDistillError: string | null
  lastDistillAgentLabel: string | null
  session: WorkspaceMemorySessionStateView | null
}

export type WorkspaceMemoryDistillResult = {
  status: 'updated' | 'unchanged' | 'skipped' | 'inactive' | 'failed'
  reason?: string
  addedCount?: number
  removedCount?: number
  snapshot: WorkspaceMemoryReadResult
}
