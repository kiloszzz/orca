import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeSourceControlAiSettings } from '../../../../shared/source-control/ai/settings/source-control-ai-settings'
import {
  normalizeWorkspaceMemorySettings,
  type WorkspaceMemoryDistillResult,
  type WorkspaceMemoryHostConfig,
  type WorkspaceMemoryReadResult
} from '../../../../shared/workspace-memory/workspace-memory-types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'

function targetForHost(hostId: ExecutionHostId | null | undefined) {
  return ipcOrRuntimeTargetForHostId(hostId) ?? { kind: 'local' as const }
}

export function buildWorkspaceMemoryHostConfig(
  settings: Pick<GlobalSettings, 'workspaceMemory' | 'sourceControlAi' | 'commitMessageAi'>
): WorkspaceMemoryHostConfig {
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  return {
    settings: normalizeWorkspaceMemorySettings(settings.workspaceMemory),
    recipe: source.actions?.workspaceMemory ?? null,
    modelChoice: source.modelOverridesByOperation?.workspaceMemory ?? null,
    customAgentCommand: source.customAgentCommand
  }
}

export async function syncWorkspaceMemoryConfigToHost(
  hostId: ExecutionHostId | null | undefined,
  settings: Pick<GlobalSettings, 'workspaceMemory' | 'sourceControlAi' | 'commitMessageAi'>
): Promise<void> {
  const target = targetForHost(hostId)
  if (target.kind !== 'environment') {
    return
  }
  await callRuntimeRpc(
    target,
    'workspaceMemory.syncConfig',
    buildWorkspaceMemoryHostConfig(settings),
    {
      background: true
    }
  ).catch(() => undefined)
}

export function syncWorkspaceMemoryConfigToConnectedHosts(
  settings: Pick<GlobalSettings, 'workspaceMemory' | 'sourceControlAi' | 'commitMessageAi'>
): void {
  const environments = useAppStore.getState().runtimeEnvironments ?? []
  const payload = buildWorkspaceMemoryHostConfig(settings)
  for (const env of environments) {
    if (!env?.id) {
      continue
    }
    void callRuntimeRpc(
      { kind: 'environment', environmentId: env.id },
      'workspaceMemory.syncConfig',
      payload,
      { background: true }
    ).catch(() => undefined)
  }
}

export async function readWorkspaceMemoryRpc(
  hostId: ExecutionHostId | null | undefined,
  workspaceId: string,
  sessionId?: string
): Promise<WorkspaceMemoryReadResult> {
  const target = targetForHost(hostId)
  if (target.kind === 'environment') {
    const currentSettings = useAppStore.getState().settings
    if (currentSettings) {
      await syncWorkspaceMemoryConfigToHost(hostId, currentSettings)
    }
  }
  return callRuntimeRpc<WorkspaceMemoryReadResult>(target, 'workspaceMemory.read', {
    workspaceId,
    ...(sessionId ? { sessionId } : {})
  })
}

export async function writeWorkspaceMemoryRpc(
  hostId: ExecutionHostId | null | undefined,
  workspaceId: string,
  content: string,
  sessionId?: string
): Promise<WorkspaceMemoryReadResult> {
  return callRuntimeRpc<WorkspaceMemoryReadResult>(targetForHost(hostId), 'workspaceMemory.write', {
    workspaceId,
    content,
    ...(sessionId ? { sessionId } : {})
  })
}

export async function distillWorkspaceMemoryNowRpc(
  hostId: ExecutionHostId | null | undefined,
  workspaceId: string,
  sessionId?: string
): Promise<WorkspaceMemoryDistillResult> {
  const target = targetForHost(hostId)
  if (target.kind === 'environment') {
    const currentSettings = useAppStore.getState().settings
    if (currentSettings) {
      await syncWorkspaceMemoryConfigToHost(hostId, currentSettings)
    }
  }
  return callRuntimeRpc<WorkspaceMemoryDistillResult>(
    target,
    'workspaceMemory.distillNow',
    {
      workspaceId,
      ...(sessionId ? { sessionId } : {})
    },
    { timeoutMs: 100_000 }
  )
}

export async function queueWorkspaceMemorySyncRpc(
  hostId: ExecutionHostId | null | undefined,
  workspaceId: string,
  sessionId: string
): Promise<WorkspaceMemoryReadResult> {
  return callRuntimeRpc<WorkspaceMemoryReadResult>(
    targetForHost(hostId),
    'workspaceMemory.queueSync',
    { workspaceId, sessionId }
  )
}

export async function setWorkspaceMemorySessionBypassRpc(
  hostId: ExecutionHostId | null | undefined,
  workspaceId: string,
  sessionId: string,
  bypassed: boolean
): Promise<WorkspaceMemoryReadResult> {
  return callRuntimeRpc<WorkspaceMemoryReadResult>(
    targetForHost(hostId),
    'workspaceMemory.setSessionBypass',
    { workspaceId, sessionId, bypassed }
  )
}
