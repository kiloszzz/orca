import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { normalizeSourceControlActionRecipe } from '../../shared/source-control/ai/recipes/source-control-ai-actions'
import {
  normalizeWorkspaceMemoryModelChoice,
  normalizeWorkspaceMemorySettings,
  type WorkspaceMemoryHostConfig
} from '../../shared/workspace-memory/workspace-memory-types'

export type PersistedWorkspaceMemorySessionState = {
  contextEpoch: string
  lastSeenText: string | null
  lastSeenHash: string | null
  injectedAt: number | null
  pendingUpdateSince: number | null
  forceSyncNextTurn: boolean
  bypassed: boolean
  extractedThroughSequence: number | null
  updatedAt: number
}

export type PersistedWorkspaceMemoryState = {
  schemaVersion: 1
  workspaceId: string
  version: number
  updatedAt: number | null
  lastDistilledAt: number | null
  lastDistillError: string | null
  lastDistillAgentLabel: string | null
  sessions: Record<string, PersistedWorkspaceMemorySessionState>
}

const MAX_RETAINED_SESSIONS = 200
const MEMORY_FILE_NAME = 'MEMORY.md'
const MEMORY_BACKUP_NAME = 'MEMORY.md.bak'
const STATE_FILE_NAME = 'state.json'
const HOST_CONFIG_FILE_NAME = 'host-config.json'

export function workspaceMemoryHash(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function workspaceMemoryFolderKey(workspaceId: string): string {
  return createHash('sha256').update(workspaceId).digest('hex').slice(0, 32)
}

export function defaultWorkspaceMemoryState(workspaceId: string): PersistedWorkspaceMemoryState {
  return {
    schemaVersion: 1,
    workspaceId,
    version: 0,
    updatedAt: null,
    lastDistilledAt: null,
    lastDistillError: null,
    lastDistillAgentLabel: null,
    sessions: {}
  }
}

export function defaultWorkspaceMemorySessionState(
  contextEpoch: string,
  now: number
): PersistedWorkspaceMemorySessionState {
  return {
    contextEpoch,
    lastSeenText: null,
    lastSeenHash: null,
    injectedAt: null,
    pendingUpdateSince: null,
    forceSyncNextTurn: false,
    bypassed: false,
    extractedThroughSequence: null,
    updatedAt: now
  }
}

const NodeErrorCodeSchema = lazyZodSchema(() => z.object({ code: z.string().optional() }))

const PersistedSessionStateSchema = lazyZodSchema(() =>
  z.object({
    contextEpoch: z.string().min(1).catch('root'),
    lastSeenText: z.string().nullable().catch(null),
    lastSeenHash: z.string().nullable().catch(null),
    injectedAt: z.number().finite().nullable().catch(null),
    pendingUpdateSince: z.number().finite().nullable().catch(null),
    forceSyncNextTurn: z.boolean().catch(false),
    bypassed: z.boolean().catch(false),
    extractedThroughSequence: z.number().finite().nullable().catch(null),
    updatedAt: z.number().finite().catch(0)
  })
)

const RawPersistedStateSchema = lazyZodSchema(() =>
  z.object({
    workspaceId: z.string().optional().catch(undefined),
    version: z.number().finite().catch(0),
    updatedAt: z.number().finite().nullable().catch(null),
    lastDistilledAt: z.number().finite().nullable().catch(null),
    lastDistillError: z.string().nullable().catch(null),
    lastDistillAgentLabel: z.string().nullable().catch(null),
    sessions: z.record(z.string(), z.unknown()).catch({})
  })
)

const RawHostConfigSchema = lazyZodSchema(() =>
  z.object({
    settings: z.record(z.string(), z.unknown()),
    recipe: z.unknown().optional(),
    modelChoice: z.unknown().optional(),
    customAgentCommand: z.string().catch('')
  })
)

function isMissingFileError(error: unknown): boolean {
  const parsed = NodeErrorCodeSchema.safeParse(error)
  return parsed.success && parsed.data.code === 'ENOENT'
}

async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const tempPath = `${filePath}.${randomUUID()}.tmp`
  await writeFile(tempPath, content, 'utf8')
  try {
    await rename(tempPath, filePath)
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

function pruneOldSessions(
  sessions: Record<string, PersistedWorkspaceMemorySessionState>
): Record<string, PersistedWorkspaceMemorySessionState> {
  const entries = Object.entries(sessions)
  if (entries.length <= MAX_RETAINED_SESSIONS) {
    return sessions
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
  return Object.fromEntries(entries.slice(0, MAX_RETAINED_SESSIONS))
}

function parsePersistedState(raw: string, workspaceId: string): PersistedWorkspaceMemoryState {
  try {
    const parsed = RawPersistedStateSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      return defaultWorkspaceMemoryState(workspaceId)
    }
    const sessions: Record<string, PersistedWorkspaceMemorySessionState> = {}
    for (const [id, value] of Object.entries(parsed.data.sessions)) {
      const session = PersistedSessionStateSchema.safeParse(value)
      if (session.success) {
        sessions[id] = session.data
      }
    }
    return {
      schemaVersion: 1,
      workspaceId: parsed.data.workspaceId ?? workspaceId,
      version: parsed.data.version,
      updatedAt: parsed.data.updatedAt,
      lastDistilledAt: parsed.data.lastDistilledAt,
      lastDistillError: parsed.data.lastDistillError,
      lastDistillAgentLabel: parsed.data.lastDistillAgentLabel,
      sessions
    }
  } catch {
    return defaultWorkspaceMemoryState(workspaceId)
  }
}

export class WorkspaceMemoryStore {
  private readonly locks = new Map<string, Promise<void>>()

  constructor(private readonly resolveRootDirectory: () => string) {}

  private rootDir(): string {
    return join(this.resolveRootDirectory(), 'workspace-memory')
  }

  workspaceDir(workspaceId: string): string {
    return join(this.rootDir(), workspaceMemoryFolderKey(workspaceId))
  }

  /** Serializes reads/writes per workspace so concurrent sessions never clobber MEMORY.md or state.json. */
  async withWorkspaceLock<T>(workspaceId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(workspaceId) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.then(() => gate)
    this.locks.set(workspaceId, tail)
    await previous
    try {
      return await work()
    } finally {
      release()
      if (this.locks.get(workspaceId) === tail) {
        this.locks.delete(workspaceId)
      }
    }
  }

  async readMemory(workspaceId: string): Promise<string> {
    try {
      return await readFile(join(this.workspaceDir(workspaceId), MEMORY_FILE_NAME), 'utf8')
    } catch (error) {
      if (isMissingFileError(error)) {
        return ''
      }
      throw error
    }
  }

  async readState(workspaceId: string): Promise<PersistedWorkspaceMemoryState> {
    try {
      const raw = await readFile(join(this.workspaceDir(workspaceId), STATE_FILE_NAME), 'utf8')
      return parsePersistedState(raw, workspaceId)
    } catch (error) {
      if (isMissingFileError(error)) {
        return defaultWorkspaceMemoryState(workspaceId)
      }
      throw error
    }
  }

  async writeState(workspaceId: string, state: PersistedWorkspaceMemoryState): Promise<void> {
    const dir = this.workspaceDir(workspaceId)
    await mkdir(dir, { recursive: true })
    const pruned: PersistedWorkspaceMemoryState = {
      ...state,
      sessions: pruneOldSessions(state.sessions)
    }
    await atomicWriteFile(join(dir, STATE_FILE_NAME), `${JSON.stringify(pruned, null, 2)}\n`)
  }

  async writeMemory(workspaceId: string, content: string): Promise<void> {
    const dir = this.workspaceDir(workspaceId)
    await mkdir(dir, { recursive: true })
    const target = join(dir, MEMORY_FILE_NAME)
    const backup = join(dir, MEMORY_BACKUP_NAME)
    await copyFile(target, backup).catch(() => undefined)
    const normalized = content.trim()
    await atomicWriteFile(target, normalized ? `${normalized}\n` : '')
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await this.withWorkspaceLock(workspaceId, async () => {
      await rm(this.workspaceDir(workspaceId), { recursive: true, force: true })
    })
  }

  async readHostConfig(): Promise<WorkspaceMemoryHostConfig | null> {
    try {
      const raw = await readFile(join(this.rootDir(), HOST_CONFIG_FILE_NAME), 'utf8')
      const parsed = RawHostConfigSchema.safeParse(JSON.parse(raw))
      if (!parsed.success) {
        return null
      }
      return {
        settings: normalizeWorkspaceMemorySettings(parsed.data.settings),
        recipe: parsed.data.recipe
          ? (normalizeSourceControlActionRecipe(parsed.data.recipe) ?? null)
          : null,
        modelChoice: normalizeWorkspaceMemoryModelChoice(parsed.data.modelChoice),
        customAgentCommand: parsed.data.customAgentCommand
      }
    } catch {
      return null
    }
  }

  async writeHostConfig(config: WorkspaceMemoryHostConfig): Promise<void> {
    const dir = this.rootDir()
    await mkdir(dir, { recursive: true })
    await atomicWriteFile(join(dir, HOST_CONFIG_FILE_NAME), `${JSON.stringify(config, null, 2)}\n`)
  }
}
