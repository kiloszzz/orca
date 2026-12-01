import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderSourceControlActionCommandTemplate } from '../../shared/source-control/ai/recipes/source-control-ai-actions'
import { computeWorkspaceMemoryDiff } from '../../shared/workspace-memory/workspace-memory-diff'
import {
  applyWorkspaceMemoryUpdates,
  buildWorkspaceMemoryDistillPrompt,
  parseWorkspaceMemoryDistillOutput
} from '../../shared/workspace-memory/workspace-memory-distill-format'
import {
  isWorkspaceMemoryActive,
  resolveExplicitWorkspaceMemoryAgent,
  type WorkspaceMemorySettingsInput
} from '../../shared/workspace-memory/workspace-memory-types'
import type { NetworkProxySettings } from '../../shared/network/network-proxy'
import { runGenerationRequest } from '../text-generation/agent-generation-request'
import { resolveCommitMessageSettings as resolveTextGenerationParams } from '../text-generation/commit-message-text-generation'
import {
  prepareLocalCommitMessageAgentEnv,
  type CommitMessageAgentEnvironmentResolvers
} from '../text-generation/execution/commit-message-agent-environment'
import { spawnSourceControlAgent } from '../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../text-generation/execution/source-control-generation-lanes'
import {
  runAntigravityWorkspaceMemoryDistillation,
  type AntigravityHeadlessRuntime
} from './workspace-memory-antigravity-distill'
import { isSubstantiveDistillTranscript } from './workspace-memory-transcript'

const DISTILL_TIMEOUT_MS = 180_000

// One scratch directory shared across distillations so no repo files are touched or littered.
const distillScratchFolder = (): string => join(tmpdir(), 'orca-workspace-memory')

export type WorkspaceMemoryDistillExecutionOutcome =
  | {
      status: 'updated'
      nextMemory: string
      addedCount: number
      removedCount: number
      agentLabel: string
    }
  | { status: 'unchanged'; agentLabel: string }
  | { status: 'skipped'; reason: string }
  | { status: 'inactive' }
  | { status: 'failed'; reason: string }

export type WorkspaceMemoryDistillerDeps = {
  getSettings: () => Parameters<typeof resolveTextGenerationParams>[0] &
    WorkspaceMemorySettingsInput &
    NetworkProxySettings
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
  antigravityRuntime?: AntigravityHeadlessRuntime
}

function finalizeWorkspaceMemoryDistillOutput(
  currentMemory: string,
  rawOutput: string,
  agentLabel: string
): WorkspaceMemoryDistillExecutionOutcome {
  const plan = parseWorkspaceMemoryDistillOutput(rawOutput)
  if (!plan) {
    return {
      status: 'failed',
      reason: `${agentLabel} returned an invalid workspace memory payload.`
    }
  }
  if (plan.skip || plan.updates.length === 0) {
    return { status: 'unchanged', agentLabel }
  }
  const nextMemory = applyWorkspaceMemoryUpdates(currentMemory, plan.updates)
  const diff = computeWorkspaceMemoryDiff(currentMemory, nextMemory)
  if (diff.kind === 'none') {
    return { status: 'unchanged', agentLabel }
  }
  const addedCount = diff.kind === 'delta' ? diff.added.length : plan.updates.length
  const removedCount = diff.kind === 'delta' ? diff.removed.length : 0
  return { status: 'updated', nextMemory, addedCount, removedCount, agentLabel }
}

export async function runWorkspaceMemoryDistillation(
  input: {
    currentMemory: string
    transcript: string
    signal?: AbortSignal
  },
  deps: WorkspaceMemoryDistillerDeps
): Promise<WorkspaceMemoryDistillExecutionOutcome> {
  const settings = deps.getSettings()
  if (!isWorkspaceMemoryActive(settings)) {
    return { status: 'inactive' }
  }
  if (!isSubstantiveDistillTranscript(input.transcript)) {
    return { status: 'skipped', reason: 'Not enough new conversation content to distill.' }
  }
  const explicitAgent = resolveExplicitWorkspaceMemoryAgent(settings)
  if (!explicitAgent) {
    return { status: 'inactive' }
  }
  if (explicitAgent === 'antigravity') {
    return runAntigravityWorkspaceMemoryDistillation({
      currentMemory: input.currentMemory,
      transcript: input.transcript,
      signal: input.signal,
      timeoutMs: DISTILL_TIMEOUT_MS,
      settings,
      runtime: deps.antigravityRuntime,
      finalize: finalizeWorkspaceMemoryDistillOutput
    })
  }

  const resolved = resolveTextGenerationParams(settings, undefined, 'workspaceMemory')
  if (!resolved.ok) {
    return { status: 'failed', reason: resolved.error }
  }
  const { params } = resolved
  const stop = Promise.withResolvers<'timed-out' | 'canceled'>()
  const timer = setTimeout(() => stop.resolve('timed-out'), DISTILL_TIMEOUT_MS)
  const onAbort = (): void => stop.resolve('canceled')
  input.signal?.addEventListener('abort', onAbort, { once: true })
  const cwd = distillScratchFolder()
  const laneId = randomUUID()
  let stopped = false

  try {
    if (input.signal?.aborted) {
      return { status: 'skipped', reason: 'Distillation canceled.' }
    }
    const prepared = await Promise.race([
      prepareLocalCommitMessageAgentEnv(params.agentId, deps.getAgentEnvResolvers()),
      stop.promise
    ])
    if (typeof prepared === 'string') {
      return prepared === 'canceled'
        ? { status: 'skipped', reason: 'Distillation canceled.' }
        : { status: 'failed', reason: 'Distillation timed out while preparing environment.' }
    }
    if (!prepared.ok) {
      return { status: 'failed', reason: prepared.error }
    }
    await mkdir(cwd, { recursive: true })
    const basePrompt = buildWorkspaceMemoryDistillPrompt(input.currentMemory, input.transcript)
    const prompt = renderSourceControlActionCommandTemplate(
      params.commandInputTemplate ?? '{basePrompt}',
      { basePrompt }
    )
    const generation = runGenerationRequest({
      params,
      prompt,
      target: { kind: 'local', cwd, laneId, ...(prepared.env ? { env: prepared.env } : {}) },
      operation: 'workspace-memory',
      spawnAgent: spawnSourceControlAgent,
      shouldExecute: () => !input.signal?.aborted,
      timeoutMs: DISTILL_TIMEOUT_MS
    })
    const outcome = await Promise.race([generation, stop.promise])
    if (typeof outcome === 'string') {
      stopped = true
      return outcome === 'canceled'
        ? { status: 'skipped', reason: 'Distillation canceled.' }
        : { status: 'failed', reason: 'Workspace memory distillation timed out.' }
    }
    if (!outcome.success) {
      return outcome.canceled
        ? { status: 'skipped', reason: 'Distillation canceled.' }
        : { status: 'failed', reason: outcome.error }
    }
    const agentLabel = outcome.agentLabel ?? params.agentId
    return finalizeWorkspaceMemoryDistillOutput(input.currentMemory, outcome.rawOutput, agentLabel)
  } catch (error) {
    return {
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error)
    }
  } finally {
    clearTimeout(timer)
    input.signal?.removeEventListener('abort', onAbort)
    if (stopped) {
      cancelLocalGeneration('workspace-memory', cwd, laneId)
    }
  }
}
