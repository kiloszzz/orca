import {
  WorkspaceMemoryDistillNowParams,
  WorkspaceMemoryQueueSyncParams,
  WorkspaceMemoryReadParams,
  WorkspaceMemorySetSessionBypassParams,
  WorkspaceMemorySyncConfigParams,
  WorkspaceMemoryWriteParams
} from '../../../../../shared/rpc-contract/workspace-memory/workspace-memory-params'
import { normalizeSourceControlActionRecipe } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import {
  normalizeWorkspaceMemoryModelChoice,
  normalizeWorkspaceMemorySettings
} from '../../../../../shared/workspace-memory/workspace-memory-types'
import { requireRegisteredWorkspaceMemoryService } from '../../../../workspace-memory/workspace-memory-runtime-registry'
import { defineMethod } from '../../core'

export const WORKSPACE_MEMORY_METHODS = [
  defineMethod({
    name: 'workspaceMemory.read',
    permission: 'workspace',
    params: WorkspaceMemoryReadParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      return requireRegisteredWorkspaceMemoryService().read(params.workspaceId, params.sessionId)
    }
  }),
  defineMethod({
    name: 'workspaceMemory.write',
    permission: 'workspace',
    params: WorkspaceMemoryWriteParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      return requireRegisteredWorkspaceMemoryService().write(
        params.workspaceId,
        params.content,
        params.sessionId
      )
    }
  }),
  defineMethod({
    name: 'workspaceMemory.distillNow',
    permission: 'workspace',
    params: WorkspaceMemoryDistillNowParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      return requireRegisteredWorkspaceMemoryService().distillNow(
        params.workspaceId,
        params.sessionId
      )
    }
  }),
  defineMethod({
    name: 'workspaceMemory.queueSync',
    permission: 'workspace',
    params: WorkspaceMemoryQueueSyncParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      return requireRegisteredWorkspaceMemoryService().queueSyncForSession(
        params.workspaceId,
        params.sessionId
      )
    }
  }),
  defineMethod({
    name: 'workspaceMemory.setSessionBypass',
    permission: 'workspace',
    params: WorkspaceMemorySetSessionBypassParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      return requireRegisteredWorkspaceMemoryService().setSessionBypass(
        params.workspaceId,
        params.sessionId,
        params.bypassed
      )
    }
  }),
  defineMethod({
    name: 'workspaceMemory.syncConfig',
    permission: 'settings-write',
    params: WorkspaceMemorySyncConfigParams,
    handler: async (params, { runtime }) => {
      await runtime.ensureStructuredAgentSessionHost()
      await requireRegisteredWorkspaceMemoryService().syncHostConfig({
        settings: normalizeWorkspaceMemorySettings(params.settings),
        recipe: params.recipe ? (normalizeSourceControlActionRecipe(params.recipe) ?? null) : null,
        modelChoice: normalizeWorkspaceMemoryModelChoice(params.modelChoice),
        customAgentCommand: params.customAgentCommand
      })
      return { ok: true as const }
    }
  })
] as const
