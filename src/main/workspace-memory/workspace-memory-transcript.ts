import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'

const MAX_CHUNK_CHARS = 15_000
const MAX_CHUNKS_PER_SESSION = 3
const MAX_USER_TURN_CHARS = 800
const MAX_ASSISTANT_TURN_CHARS = 1_200
const MAX_CODE_BLOCK_CHARS = 300
const MIN_SUBSTANTIVE_TRANSCRIPT_CHARS = 40
const SHORT_FINAL_REPLY_THRESHOLD = 100
const RICH_EARLIER_REPLY_THRESHOLD = 200

type LogicalTurn = {
  userParts: string[]
  assistantParts: string[]
}

function compactCodeBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, (block) =>
    block.length > MAX_CODE_BLOCK_CHARS
      ? `${block.slice(0, MAX_CODE_BLOCK_CHARS)}\n... [truncated]\n\`\`\``
      : block
  )
}

function clipText(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

function extractMessageText(item: AgentJournalRenderItem): string {
  if (item.body.kind !== 'message' || item.body.from !== undefined) {
    return ''
  }
  return item.body.blocks
    .flatMap((block) => (block.type === 'text' && block.text.trim() ? [block.text.trim()] : []))
    .join('\n')
    .trim()
}

function selectAssistantSummary(parts: readonly string[]): string {
  const last = parts.at(-1)
  if (last === undefined) {
    return ''
  }
  if (parts.length === 1 || last.length >= SHORT_FINAL_REPLY_THRESHOLD) {
    return clipText(compactCodeBlocks(last), MAX_ASSISTANT_TURN_CHARS)
  }
  let richest = ''
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parts[i].length > richest.length) {
      richest = parts[i]
    }
  }
  if (richest.length >= RICH_EARLIER_REPLY_THRESHOLD) {
    const combined = `${clipText(compactCodeBlocks(richest), MAX_ASSISTANT_TURN_CHARS - 200)}\n${last}`
    return clipText(combined, MAX_ASSISTANT_TURN_CHARS)
  }
  return clipText(compactCodeBlocks(last), MAX_ASSISTANT_TURN_CHARS)
}

/**
 * Collapses journal items into per-turn User + final Assistant blocks so intermediate
 * tool-call progress narrations do not crowd out substantive decisions and context.
 */
export function extractDistillTurnBlocks(items: readonly AgentJournalRenderItem[]): string[] {
  const turns: LogicalTurn[] = []
  let current: LogicalTurn | null = null

  for (const item of items) {
    if (item.body.kind !== 'message' || item.body.from !== undefined) {
      continue
    }
    const role = item.body.role
    if (role !== 'user' && role !== 'assistant') {
      continue
    }
    const text = extractMessageText(item)
    if (!text) {
      continue
    }
    if (role === 'user') {
      if (current && current.assistantParts.length === 0) {
        current.userParts.push(text)
      } else {
        current = { userParts: [text], assistantParts: [] }
        turns.push(current)
      }
      continue
    }
    if (!current) {
      current = { userParts: [], assistantParts: [text] }
      turns.push(current)
    } else {
      current.assistantParts.push(text)
    }
  }

  const blocks: string[] = []
  for (const turn of turns) {
    const lines: string[] = []
    if (turn.userParts.length > 0) {
      const userText = clipText(compactCodeBlocks(turn.userParts.join('\n')), MAX_USER_TURN_CHARS)
      lines.push(`User: ${userText}`)
    }
    const assistantText = selectAssistantSummary(turn.assistantParts)
    if (assistantText) {
      lines.push(`Assistant: ${assistantText}`)
    }
    if (lines.length > 0) {
      blocks.push(lines.join('\n'))
    }
  }
  return blocks
}

function packFromStart(blocks: readonly string[], budget: number): string {
  const selected: string[] = []
  let total = 0
  for (const block of blocks) {
    const cost = block.length + (selected.length > 0 ? 2 : 0)
    if (total + cost > budget) {
      if (selected.length === 0 && budget > 120) {
        selected.push(clipText(block, budget))
      }
      break
    }
    selected.push(block)
    total += cost
  }
  return selected.join('\n\n')
}

function packFromEnd(blocks: readonly string[], budget: number): string {
  const selected: string[] = []
  let total = 0
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]
    const cost = block.length + (selected.length > 0 ? 2 : 0)
    if (total + cost > budget) {
      if (selected.length === 0 && budget > 120) {
        selected.unshift(clipText(block, budget))
      }
      break
    }
    selected.unshift(block)
    total += cost
  }
  return selected.join('\n\n')
}

function packStrided(blocks: readonly string[], budget: number): string {
  if (blocks.length === 0) {
    return ''
  }
  const totalLen = blocks.reduce((sum, block) => sum + block.length + 2, 0)
  if (totalLen <= budget) {
    return blocks.join('\n\n')
  }
  const stride = Math.max(2, Math.ceil(totalLen / budget))
  const sampled = blocks.filter((_, index) => index % stride === 0)
  return packFromStart(sampled, budget)
}

/** Splits turn blocks chronologically into bounded chunks covering opening, middle, and latest turns. */
export function buildDistillTranscriptChunks(
  blocks: readonly string[],
  limits: { maxChunkChars?: number; maxChunks?: number } = {}
): string[] {
  const maxChunkChars = limits.maxChunkChars ?? MAX_CHUNK_CHARS
  const maxChunks = limits.maxChunks ?? MAX_CHUNKS_PER_SESSION
  if (blocks.length === 0) {
    return []
  }
  const sequential: string[] = []
  let current: string[] = []
  let currentLen = 0
  for (const block of blocks) {
    const cost = block.length + (current.length > 0 ? 2 : 0)
    if (current.length > 0 && currentLen + cost > maxChunkChars) {
      sequential.push(current.join('\n\n'))
      current = [block]
      currentLen = block.length
    } else {
      current.push(block)
      currentLen += cost
    }
  }
  if (current.length > 0) {
    sequential.push(current.join('\n\n'))
  }
  if (sequential.length <= maxChunks) {
    return sequential
  }
  if (maxChunks === 1) {
    return [packFromEnd(blocks, maxChunkChars)]
  }
  const third = Math.max(1, Math.floor(blocks.length / 3))
  const opening = packFromStart(blocks.slice(0, third), maxChunkChars)
  const middle = packStrided(blocks.slice(third, blocks.length - third), maxChunkChars)
  const closing = packFromEnd(blocks.slice(blocks.length - third), maxChunkChars)
  return [opening, middle, closing].filter((chunk) => chunk.trim().length > 0).slice(0, maxChunks)
}

export function extractDistillTranscriptFromItems(
  items: readonly AgentJournalRenderItem[]
): string {
  const chunks = buildDistillTranscriptChunks(extractDistillTurnBlocks(items), { maxChunks: 1 })
  return chunks[0] ?? ''
}

export function isSubstantiveDistillTranscript(transcript: string): boolean {
  return transcript.trim().length >= MIN_SUBSTANTIVE_TRANSCRIPT_CHARS
}

export async function readSessionJournalChunksForDistill(
  host: StructuredAgentSessionHost | null,
  sessionId: string,
  afterSequence: number | null
): Promise<{ chunks: string[]; throughSequence: number | null }> {
  if (!host) {
    return { chunks: [], throughSequence: null }
  }
  const reads = await host.journalReads(sessionId).catch(() => null)
  const window = reads
    ? await reads
        .operationWindow({
          afterSequence: afterSequence ?? 0,
          anchorsOnly: true,
          withoutTurnAhead: true,
          withoutToolOutput: true,
          turnShape: true
        })
        .catch(() => null)
    : null
  if (!window) {
    return { chunks: [], throughSequence: null }
  }
  const blocks = extractDistillTurnBlocks(window.snapshot.items)
  return {
    chunks: buildDistillTranscriptChunks(blocks),
    throughSequence: window.snapshot.cursor.sequence
  }
}
