import type { AgentJournalMessageItem } from '../../../agent-session/journal/agent-session-journal-types'
import type { AgentTurnOutcome } from '../../../agent-status/lifecycle/agent-turn-outcome'
import type { NativeChatMessage } from '../../native-chat-types'
import { isStoppedBeforeStartBlock } from '../pending-sends/native-chat-stopped-before-start'
import type { NativeChatTurnStatus } from './native-chat-turn-status'

export function isInterruptedTurnVerdict(verdict: AgentTurnOutcome | undefined): boolean {
  return (
    verdict === 'cancellation' ||
    verdict === 'superseded' ||
    verdict === 'interruption' ||
    verdict === 'failure'
  )
}

/** Extract user-authored text and attached local images for returning to the composer. */
export function nativeChatMessageToComposerBlocks(
  message: Pick<NativeChatMessage, 'blocks'>
): AgentJournalMessageItem['blocks'] {
  const result: AgentJournalMessageItem['blocks'] = []
  for (const block of message.blocks) {
    if (block.type === 'text') {
      result.push({ type: 'text', text: block.text })
    } else if (block.type === 'image-ref' && block.path) {
      result.push({
        type: 'image-ref',
        path: block.path,
        ...(block.alt ? { alt: block.alt } : {})
      })
    }
  }
  return result
}

export function nativeChatMessageHasEditableContent(
  message: Pick<NativeChatMessage, 'blocks'>
): boolean {
  return message.blocks.some(
    (block) =>
      (block.type === 'text' && block.text.trim().length > 0) ||
      (block.type === 'image-ref' && typeof block.path === 'string' && block.path.length > 0)
  )
}

function isStoppedBeforeStartRow(message: NativeChatMessage): boolean {
  if (message.role !== 'system') {
    return false
  }
  return (
    message.id.startsWith('stopped-before-start:') || message.blocks.some(isStoppedBeforeStartBlock)
  )
}

/** Identify user prompts whose turn was interrupted, failed, or stopped before start. */
export function collectInterruptedEditableMessageIds(args: {
  messages: readonly NativeChatMessage[]
  turnKeys: readonly (string | undefined)[]
  completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
  liveTurnKey?: string | null
}): ReadonlySet<string> {
  const { messages, turnKeys, completedByTurn, liveTurnKey } = args
  const stoppedBeforeStartIds = new Set<string>()
  const cutTurnIds = new Set<string>()

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!
    if (isStoppedBeforeStartRow(message)) {
      // One notice row follows a contiguous run of sends cancelled before starting a turn.
      for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
        const candidate = messages[cursor]!
        if (candidate.role !== 'user' || candidate.from || candidate.orcaNotice) {
          break
        }
        stoppedBeforeStartIds.add(candidate.id)
      }
      continue
    }
    if (message.role === 'system') {
      for (const block of message.blocks) {
        if (block.type !== 'text') {
          continue
        }
        if (block.orcaStop?.turnItemId) {
          cutTurnIds.add(block.orcaStop.turnItemId)
        }
        if (block.usageLimitTurnItemId) {
          cutTurnIds.add(block.usageLimitTurnItemId)
        }
      }
    }
  }

  const editable = new Set<string>()
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!
    if (
      message.role !== 'user' ||
      message.from ||
      message.orcaNotice ||
      !nativeChatMessageHasEditableContent(message)
    ) {
      continue
    }
    const turnKey = turnKeys[index]
    if (turnKey !== undefined && liveTurnKey != null && turnKey === liveTurnKey) {
      continue
    }
    const openedTurn = turnKey === message.id
    const interruptedByVerdict =
      openedTurn && isInterruptedTurnVerdict(completedByTurn[turnKey]?.verdict)
    if (
      interruptedByVerdict ||
      stoppedBeforeStartIds.has(message.id) ||
      cutTurnIds.has(message.id) ||
      message.unsent === true
    ) {
      editable.add(message.id)
    }
  }
  return editable
}
