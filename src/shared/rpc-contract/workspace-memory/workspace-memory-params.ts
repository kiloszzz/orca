import * as z from 'zod'
import { MAX_WORKSPACE_MEMORY_MINUTES } from '../../workspace-memory/workspace-memory-types'

const WorkspaceIdParam = z.string().trim().min(1).max(1024)
const SessionIdParam = z.string().trim().min(1).max(256)

export const WorkspaceMemoryReadParams = z
  .object({
    workspaceId: WorkspaceIdParam,
    sessionId: SessionIdParam.optional()
  })
  .strict()

export const WorkspaceMemoryWriteParams = z
  .object({
    workspaceId: WorkspaceIdParam,
    content: z.string().max(64_000),
    sessionId: SessionIdParam.optional()
  })
  .strict()

export const WorkspaceMemoryDistillNowParams = z
  .object({
    workspaceId: WorkspaceIdParam,
    sessionId: SessionIdParam.optional()
  })
  .strict()

export const WorkspaceMemoryQueueSyncParams = z
  .object({
    workspaceId: WorkspaceIdParam,
    sessionId: SessionIdParam
  })
  .strict()

export const WorkspaceMemorySetSessionBypassParams = z
  .object({
    workspaceId: WorkspaceIdParam,
    sessionId: SessionIdParam,
    bypassed: z.boolean()
  })
  .strict()

export const WorkspaceMemorySyncConfigParams = z
  .object({
    settings: z
      .object({
        enabled: z.boolean(),
        idleDistillMinutes: z.number().int().min(1).max(MAX_WORKSPACE_MEMORY_MINUTES),
        autoInjectDelayMinutes: z.number().int().min(0).max(MAX_WORKSPACE_MEMORY_MINUTES).nullable()
      })
      .strict(),
    recipe: z.record(z.string(), z.unknown()).nullable(),
    modelChoice: z.record(z.string(), z.unknown()).nullable(),
    customAgentCommand: z.string().max(4_096)
  })
  .strict()
