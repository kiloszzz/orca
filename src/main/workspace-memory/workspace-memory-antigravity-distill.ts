import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import type { NetworkProxySettings } from '../../shared/network/network-proxy'
import { renderSourceControlActionCommandTemplate } from '../../shared/source-control/ai/recipes/source-control-ai-actions'
import { normalizeSourceControlAiSettings } from '../../shared/source-control/ai/settings/source-control-ai-settings'
import type { SourceControlAiModelChoice } from '../../shared/source-control/ai/settings/source-control-ai-settings-types'
import {
  buildAntigravityGenerationInput,
  extractAntigravityConversationId,
  parseAntigravityGenerationOutput
} from '../../shared/text-generation/output/antigravity-generation-stream'
import { buildWorkspaceMemoryDistillPrompt } from '../../shared/workspace-memory/workspace-memory-distill-format'
import type { WorkspaceMemorySettingsInput } from '../../shared/workspace-memory/workspace-memory-types'
import { withConfiguredProxyEnv } from '../network/configured-proxy-child-env'
import {
  buildAntigravityHostProbeEnv,
  resolveAntigravityHostProgram
} from '../rate-limits/providers/antigravity/antigravity-usage-host-program'
import { hostShellEnvironment } from '../runtime/agent-session/environment/structured-agent-shell-environment'
import type { WorkspaceMemoryDistillExecutionOutcome } from './workspace-memory-distiller'

const DISTILL_MAX_OUTPUT_BYTES = 2 * 1024 * 1024
const CLEANUP_TIMEOUT_MS = 10_000
const CLEANUP_MAX_OUTPUT_BYTES = 64 * 1024

// Memory distillation gets the full transcript on stdin and must never touch workspace files, shell, or network tools.
const DISTILL_SETTINGS_JSON = JSON.stringify({
  toolPermission: 'request-review',
  permissions: {
    deny: ['write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'read_file(*)']
  }
})

const distillScratchFolder = (): string => join(tmpdir(), 'orca-workspace-memory')

export type AntigravityWorkspaceMemorySelection = {
  model?: string
  effort?: string
  commandInputTemplate: string
}

export type AntigravityHeadlessRuntime = {
  resolveProgram?: () => Promise<{ program: string; env: NodeJS.ProcessEnv } | null>
  runCommand?: typeof runProcess
}

function pickSavedAntigravityModel(
  choice: SourceControlAiModelChoice | null | undefined
): string | undefined {
  const direct = choice?.selectedModelByAgent?.antigravity?.trim()
  if (direct) {
    return direct === 'default' ? undefined : direct
  }
  for (const hostModels of Object.values(choice?.selectedModelByAgentByHost ?? {})) {
    const candidate = hostModels?.antigravity?.trim()
    if (candidate) {
      return candidate === 'default' ? undefined : candidate
    }
  }
  return undefined
}

export function resolveAntigravityWorkspaceMemorySelection(
  settings: WorkspaceMemorySettingsInput
): AntigravityWorkspaceMemorySelection {
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const choice = source.modelOverridesByOperation?.workspaceMemory
  const model = pickSavedAntigravityModel(choice)
  const effort = model ? choice?.selectedThinkingByModel?.[model]?.trim() || undefined : undefined
  const commandInputTemplate =
    source.actions?.workspaceMemory?.commandInputTemplate?.trim() || '{basePrompt}'
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}), commandInputTemplate }
}

export function buildAntigravityWorkspaceMemoryDistillArgs(
  selection: Pick<AntigravityWorkspaceMemorySelection, 'model' | 'effort'>
): string[] {
  return [
    '--print=',
    '--input-format=stream-json',
    '--output-format=stream-json',
    '--disable-slash-commands',
    '--sandbox',
    '--settings',
    DISTILL_SETTINGS_JSON,
    ...(selection.model ? ['--model', selection.model] : []),
    ...(selection.effort ? ['--effort', selection.effort] : [])
  ]
}

async function resolveDefaultAntigravityProgram(
  networkProxySettings?: NetworkProxySettings
): Promise<{ program: string; env: NodeJS.ProcessEnv } | null> {
  const platform = process.platform
  const env = buildAntigravityHostProbeEnv(await hostShellEnvironment(), platform)
  const program = await resolveAntigravityHostProgram('agy', { platform, env })
  if (!program) {
    return null
  }
  const probeEnv = withConfiguredProxyEnv(env, networkProxySettings) ?? env
  return { program, env: probeEnv }
}

function summarizeProcessFailure(code: number | null, stderr: string, stdout: string): string {
  const detail = (stderr.trim() || stdout.trim()).split(/\r?\n/).find((line) => line.trim())
  if (detail) {
    return detail.slice(0, 300)
  }
  return code !== null
    ? `Antigravity exited with code ${code}.`
    : 'Antigravity failed to finish workspace memory distillation.'
}

export async function runAntigravityWorkspaceMemoryDistillation(input: {
  currentMemory: string
  transcript: string
  signal?: AbortSignal
  timeoutMs: number
  settings: WorkspaceMemorySettingsInput & NetworkProxySettings
  runtime?: AntigravityHeadlessRuntime
  finalize: (
    currentMemory: string,
    rawOutput: string,
    agentLabel: string
  ) => WorkspaceMemoryDistillExecutionOutcome
}): Promise<WorkspaceMemoryDistillExecutionOutcome> {
  if (input.signal?.aborted) {
    return { status: 'skipped', reason: 'Distillation canceled.' }
  }
  const resolved = input.runtime?.resolveProgram
    ? await input.runtime.resolveProgram()
    : await resolveDefaultAntigravityProgram(input.settings)
  if (input.signal?.aborted) {
    return { status: 'skipped', reason: 'Distillation canceled.' }
  }
  if (!resolved) {
    return { status: 'failed', reason: 'Antigravity CLI (agy) was not found on this host.' }
  }

  const selection = resolveAntigravityWorkspaceMemorySelection(input.settings)
  const basePrompt = buildWorkspaceMemoryDistillPrompt(input.currentMemory, input.transcript)
  const prompt = renderSourceControlActionCommandTemplate(selection.commandInputTemplate, {
    basePrompt
  })
  const cwd = distillScratchFolder()
  const runCommand = input.runtime?.runCommand ?? runProcess
  let conversationId: string | null = null

  try {
    await mkdir(cwd, { recursive: true })
    const result = await runCommand({
      program: resolved.program,
      args: buildAntigravityWorkspaceMemoryDistillArgs(selection),
      cwd,
      env: resolved.env,
      input: buildAntigravityGenerationInput(prompt),
      timeoutMs: input.timeoutMs,
      maxOutputBytes: DISTILL_MAX_OUTPUT_BYTES,
      signal: input.signal
    })
    conversationId = extractAntigravityConversationId(result.stdout)
    if (input.signal?.aborted) {
      return { status: 'skipped', reason: 'Distillation canceled.' }
    }
    if (result.timedOut) {
      return { status: 'failed', reason: 'Workspace memory distillation timed out.' }
    }
    const parsed = parseAntigravityGenerationOutput(result.stdout)
    if (!parsed.ok) {
      return {
        status: 'failed',
        reason:
          result.code !== 0
            ? summarizeProcessFailure(result.code, result.stderr, result.stdout)
            : parsed.error
      }
    }
    return input.finalize(input.currentMemory, parsed.text, 'Antigravity')
  } catch (error) {
    if (input.signal?.aborted) {
      return { status: 'skipped', reason: 'Distillation canceled.' }
    }
    return {
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error)
    }
  } finally {
    // Delete the ephemeral headless print conversation so background distillation never clutters history.
    if (conversationId) {
      await runCommand({
        program: resolved.program,
        args: ['conversations', 'clean', '--yes', conversationId],
        cwd,
        env: resolved.env,
        timeoutMs: CLEANUP_TIMEOUT_MS,
        maxOutputBytes: CLEANUP_MAX_OUTPUT_BYTES
      }).catch(() => undefined)
    }
  }
}
