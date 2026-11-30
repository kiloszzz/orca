// Status row written into a chat journal when workspace memory or its update rides with a turn.
// Older clients (including official Mobile App) render `text` cleanly as a plain notice line.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type {
  AgentJournalItemBody,
  AgentJournalPlainStatusItem
} from '../agent-session/journal/agent-session-journal-types'

export const WORKSPACE_MEMORY_NOTE_PRESENTATION = 'workspace-memory'

export type WorkspaceMemoryNoteMode = 'initial' | 'sync'

export type WorkspaceMemoryNote = {
  workspaceId: string
  mode: WorkspaceMemoryNoteMode
  lineCount: number
  added?: number
  removed?: number
}

export function workspaceMemoryNoteText(note: WorkspaceMemoryNote): string {
  if (note.mode === 'sync') {
    const parts: string[] = []
    if (typeof note.added === 'number' && note.added > 0) {
      parts.push(`+${note.added}`)
    }
    if (typeof note.removed === 'number' && note.removed > 0) {
      parts.push(`-${note.removed}`)
    }
    return parts.length > 0
      ? `Workspace memory updated (${parts.join(' / ')})`
      : `Workspace memory synced (${note.lineCount} lines)`
  }
  return `Workspace memory loaded (${note.lineCount} lines)`
}

export function workspaceMemoryNoteBody(
  note: WorkspaceMemoryNote
): AgentJournalPlainStatusItem & { workspaceMemory: WorkspaceMemoryNote } {
  return {
    kind: 'status',
    text: workspaceMemoryNoteText(note),
    presentation: WORKSPACE_MEMORY_NOTE_PRESENTATION,
    workspaceMemory: note
  }
}

export function workspaceMemoryNoteOf(body: AgentJournalItemBody): WorkspaceMemoryNote | null {
  return 'workspaceMemory' in body ? readWorkspaceMemoryNote(body.workspaceMemory) : null
}

const WorkspaceMemoryNoteSchema = lazyZodSchema(() =>
  z.object({
    workspaceId: z.string().min(1),
    mode: z.enum(['initial', 'sync']),
    lineCount: z.number().finite().min(0),
    added: z.unknown().optional(),
    removed: z.unknown().optional()
  })
)

export function readWorkspaceMemoryNote(value: unknown): WorkspaceMemoryNote | null {
  const parsed = WorkspaceMemoryNoteSchema.safeParse(value)
  if (!parsed.success) {
    return null
  }
  const { workspaceId, mode, lineCount, added, removed } = parsed.data
  return {
    workspaceId,
    mode,
    lineCount: Math.floor(lineCount),
    ...(typeof added === 'number' && Number.isFinite(added) && added >= 0
      ? { added: Math.floor(added) }
      : {}),
    ...(typeof removed === 'number' && Number.isFinite(removed) && removed >= 0
      ? { removed: Math.floor(removed) }
      : {})
  }
}
