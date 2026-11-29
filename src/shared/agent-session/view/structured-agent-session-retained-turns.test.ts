import { expect, it } from 'vitest'
import type { AgentSessionTurnUsage } from '../conversation-context/agent-session-turn-usage'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import type { AgentSessionHistoryPage, AgentSessionLatestTurn } from '../agent-session-wire'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  reduceStructuredAgentSession
} from './live-read/structured-agent-session-reducer'
import { selectStructuredAgentTurnBars } from './structured-agent-session-turn-timing'
import { nativeChatTurnMembership } from '../../native-chat/transcript/turns/native-chat-turn-membership'
import { MAX_RETAINED_OWN_ITEMS } from './structured-agent-session-item-retention'

const USAGE_1: AgentSessionTurnUsage = {
  inputTokens: 2_000,
  outputTokens: 500,
  totalTokens: 10_500,
  cachedReadTokens: 8_000
}

const USAGE_2: AgentSessionTurnUsage = {
  inputTokens: 1_000,
  outputTokens: 400,
  totalTokens: 11_400,
  cachedReadTokens: 10_000
}

function assistantItem(
  sequence: number,
  itemId: string,
  turnItemId: string
): AgentJournalRenderItem {
  return {
    sequence,
    revision: 1,
    itemId,
    observedAt: 10_000 + sequence,
    turnScope: { kind: 'turn', turnItemId },
    body: {
      kind: 'message',
      role: 'assistant',
      blocks: [{ type: 'text', text: `reply-${sequence}` }]
    }
  }
}

function turnItem(
  sequence: number,
  itemId: string,
  turnId: string,
  turnUsage?: AgentSessionTurnUsage
): AgentJournalRenderItem {
  return {
    sequence,
    revision: turnUsage ? 2 : 1,
    itemId,
    observedAt: 10_000 + sequence,
    turnScope: { kind: 'thread' },
    body: {
      kind: 'turn',
      turnId,
      state: 'completed',
      startedAt: 1_000,
      completedAt: 5_000,
      ...(turnUsage ? { turnUsage } : {})
    }
  }
}

it('preserves turnKey and turnUsage from referencedTurns and late out-of-window batches', () => {
  const referenced: AgentSessionLatestTurn = {
    itemId: 'turn-old',
    observedAt: 10_001,
    turn: {
      turnId: 't-old',
      state: 'completed',
      startedAt: 1_000,
      completedAt: 4_000
    }
  }
  const reply = assistantItem(250, 'msg-old-reply', 'turn-old')
  const page: AgentSessionHistoryPage = {
    sessionId: 's1',
    epoch: 'e1',
    direction: 'before',
    window: {
      oldest: { epoch: 'e1', sequence: 250 },
      newest: { epoch: 'e1', sequence: 250 },
      nextCursor: { epoch: 'e1', sequence: 250 }
    },
    liveCursor: { epoch: 'e1', sequence: 250 },
    items: [reply],
    removedItemIds: [],
    submissions: [],
    hasOlder: true,
    hasNewer: false,
    referencedTurns: [referenced],
    latestTurn: referenced
  }

  let state = reduceStructuredAgentSession(EMPTY_STRUCTURED_AGENT_SESSION, {
    type: 'event',
    event: { type: 'snapshot', sessionId: 's1', page, fence: 1 }
  })

  // Late turn.usage revision arrives for the turn record whose sequence predates state.items[0].
  state = reduceStructuredAgentSession(state, {
    type: 'event',
    event: {
      type: 'batch',
      sessionId: 's1',
      batch: {
        cursor: { epoch: 'e1', sequence: 251 },
        items: [turnItem(10, 'turn-old', 't-old', USAGE_1)],
        removedItemIds: [],
        submissions: []
      }
    }
  })

  expect(state.items.map((item) => item.itemId)).toEqual(['msg-old-reply'])
  const membership = nativeChatTurnMembership(
    [{ id: 'msg-old-reply', role: 'assistant', blocks: [{ type: 'text', text: 'reply-250' }] }],
    {
      items: state.items,
      submissions: state.submissions,
      latestTurn: state.latestTurn,
      retainedTurns: state.retainedTurns
    }
  )
  expect(membership.turnKeys).toEqual(['turn-old'])

  const { settledTurns } = selectStructuredAgentTurnBars(
    state.items,
    state.submissions,
    null,
    state.latestTurn,
    state.retainedTurns
  )
  expect(settledTurns.get('turn-old')?.turnUsage).toEqual(USAGE_1)
})

it('retains turnUsage across trim-history when an opening turn row is trimmed off-window', () => {
  const opener = turnItem(1, 'turn-long', 't-long', USAGE_2)
  const filler = Array.from({ length: MAX_RETAINED_OWN_ITEMS + 20 }, (_, index) =>
    assistantItem(index + 2, `msg-${index + 2}`, 'turn-long')
  )
  const lastSeq = filler.at(-1)!.sequence
  const page: AgentSessionHistoryPage = {
    sessionId: 's2',
    epoch: 'e2',
    direction: 'before',
    window: {
      oldest: { epoch: 'e2', sequence: 1 },
      newest: { epoch: 'e2', sequence: lastSeq },
      nextCursor: { epoch: 'e2', sequence: lastSeq }
    },
    liveCursor: { epoch: 'e2', sequence: lastSeq },
    items: [opener, ...filler],
    removedItemIds: [],
    submissions: [],
    hasOlder: false,
    hasNewer: false
  }

  let state = reduceStructuredAgentSession(EMPTY_STRUCTURED_AGENT_SESSION, {
    type: 'history-page',
    page
  })
  state = reduceStructuredAgentSession(state, { type: 'trim-history' })

  expect(state.items.some((item) => item.itemId === 'turn-long')).toBe(false)
  const tailReply = state.items.at(-1)!
  const membership = nativeChatTurnMembership(
    [{ id: tailReply.itemId, role: 'assistant', blocks: [{ type: 'text', text: 'tail' }] }],
    {
      items: state.items,
      submissions: state.submissions,
      latestTurn: state.latestTurn,
      retainedTurns: state.retainedTurns
    }
  )
  expect(membership.turnKeys).toEqual(['turn-long'])

  const { settledTurns } = selectStructuredAgentTurnBars(
    state.items,
    state.submissions,
    null,
    state.latestTurn,
    state.retainedTurns
  )
  expect(settledTurns.get('turn-long')?.turnUsage).toEqual(USAGE_2)
})
