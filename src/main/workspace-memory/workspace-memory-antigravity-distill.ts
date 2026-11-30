import { homedir } from 'node:os'
import { renderSourceControlActionCommandTemplate } from '../../shared/source-control/ai/recipes/source-control-ai-actions'
import { normalizeSourceControlAiSettings } from '../../shared/source-control/ai/settings/source-control-ai-settings'
import type { SourceControlAiModelChoice } from '../../shared/source-control/ai/settings/source-control-ai-settings-types'
import { buildWorkspaceMemoryDistillPrompt } from '../../shared/workspace-memory/workspace-memory-distill-format'
import type { WorkspaceMemorySettingsInput } from '../../shared/workspace-memory/workspace-memory-types'
import { antigravityAgyOrcaAccountHome } from '../antigravity/antigravity-agy-orca-home'
import { savedChatAuthIsPersonal } from '../antigravity/antigravity-chat-route'
import { antigravityHostAccountHome } from '../antigravity/antigravity-host-acp'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionAdapter } from '../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import type { WorkspaceMemoryDistillExecutionOutcome } from './workspace-memory-distiller'

export type AntigravityWorkspaceMemorySelection = {
  model?: string
  effort?: string
  commandInputTemplate: string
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

export async function runAntigravityWorkspaceMemoryDistillation(input: {
  currentMemory: string
  transcript: string
  signal?: AbortSignal
  timeoutMs: number
  settings: WorkspaceMemorySettingsInput
  generateText?: StructuredAgentSessionAdapter['generateText']
  finalize: (
    currentMemory: string,
    rawOutput: string,
    agentLabel: string
  ) => WorkspaceMemoryDistillExecutionOutcome
}): Promise<WorkspaceMemoryDistillExecutionOutcome> {
  if (input.signal?.aborted) {
    return { status: 'skipped', reason: 'Distillation canceled.' }
  }
  const generateText =
    input.generateText ?? getStructuredAgentSessionHost()?.deps.adapter.generateText
  if (!generateText) {
    return { status: 'failed', reason: 'Antigravity native ACP runtime is unavailable.' }
  }
  const selection = resolveAntigravityWorkspaceMemorySelection(input.settings)
  const basePrompt = buildWorkspaceMemoryDistillPrompt(input.currentMemory, input.transcript)
  const prompt = renderSourceControlActionCommandTemplate(selection.commandInputTemplate, {
    basePrompt
  })
  const accountHome = savedChatAuthIsPersonal(input.settings.antigravityChatAuth)
    ? antigravityHostAccountHome(homedir())
    : antigravityAgyOrcaAccountHome(getProfileUserDataPath())
  try {
    const output = await generateText({
      agent: 'antigravity',
      accountHome,
      prompt,
      taskKind: 'raw',
      ...(selection.model ? { model: selection.model } : {}),
      ...(selection.effort ? { effort: selection.effort } : {}),
      timeoutMs: input.timeoutMs,
      signal: input.signal
    })
    if (input.signal?.aborted) {
      return { status: 'skipped', reason: 'Distillation canceled.' }
    }
    if (output === null) {
      return {
        status: 'failed',
        reason:
          'Antigravity could not authenticate for background distillation on this host. Check agy sign-in.'
      }
    }
    return input.finalize(input.currentMemory, output, 'Antigravity')
  } catch (error) {
    if (input.signal?.aborted) {
      return { status: 'skipped', reason: 'Distillation canceled.' }
    }
    return {
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error)
    }
  }
}
