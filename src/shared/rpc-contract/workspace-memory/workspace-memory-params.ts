import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { MAX_WORKSPACE_MEMORY_MINUTES } from '../../workspace-memory/workspace-memory-types'

const WorkspaceIdParam = lazyZodSchema(() => z.string().trim().min(1).max(1024))
const SessionIdParam = lazyZodSchema(() => z.string().trim().min(1).max(256))

export const WorkspaceMemoryReadParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: WorkspaceIdParam,
      sessionId: SessionIdParam.optional()
    })
    .strict()
)

export const WorkspaceMemoryWriteParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: WorkspaceIdParam,
      content: z.string().max(64_000),
      sessionId: SessionIdParam.optional()
    })
    .strict()
)

export const WorkspaceMemoryDistillNowParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: WorkspaceIdParam,
      sessionId: SessionIdParam.optional()
    })
    .strict()
)

export const WorkspaceMemoryQueueSyncParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: WorkspaceIdParam,
      sessionId: SessionIdParam
    })
    .strict()
)

export const WorkspaceMemorySetSessionBypassParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: WorkspaceIdParam,
      sessionId: SessionIdParam,
      bypassed: z.boolean()
    })
    .strict()
)

export const WorkspaceMemorySyncConfigParams = lazyZodSchema(() =>
  z
    .object({
      settings: z
        .object({
          enabled: z.boolean(),
          idleDistillMinutes: z.number().int().min(1).max(MAX_WORKSPACE_MEMORY_MINUTES),
          autoInjectDelayMinutes: z
            .number()
            .int()
            .min(0)
            .max(MAX_WORKSPACE_MEMORY_MINUTES)
            .nullable()
        })
        .strict(),
      recipe: z.record(z.string(), z.unknown()).nullable(),
      modelChoice: z.record(z.string(), z.unknown()).nullable(),
      customAgentCommand: z.string().max(4_096)
    })
    .strict()
)
