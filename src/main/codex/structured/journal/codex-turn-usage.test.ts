import { expect, it } from 'vitest'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { StructuredAgentSessionEventSink } from '../../../native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink'
import { CodexTurnUsageTracker } from './codex-turn-usage'

it('publishes a late thread/tokenUsage/updated frame arriving right after turn/completed until the next turn starts', () => {
  const writes: unknown[] = []
  const sink: StructuredAgentSessionEventSink = {
    appendItem: () => {},
    appendTombstone: () => {},
    publish: () => {},
    tryReviseResolvedItemAndPublish: (_reservedBytes, resolution) => {
      writes.push(resolution)
      return { accepted: true }
    }
  }
  const active = new Map<string, string>()
  const activeTurns = {
    current: (threadId: string) => active.get(threadId) ?? null,
    has: (threadId: string, turnId: string) => active.get(threadId) === turnId
  }
  const attributionFor = (threadId: string, turnId: string | null) => ({
    turnScope: {
      kind: 'turn' as const,
      turnItemId: agentJournalItemKey({
        provider: 'codex',
        threadId,
        turnId: turnId ?? 'none',
        ordinal: 0
      })
    }
  })

  const tracker = new CodexTurnUsageTracker()
  active.set('thread-1', 'turn-1')
  tracker.observeTurnStarted('thread-1', 'turn-1')

  // Turn completes before the final tokenUsage frame arrives.
  active.delete('thread-1')
  tracker.observeTurnCompleted('thread-1', 'turn-1')

  tracker.record({
    sink,
    activeTurns,
    attributionFor,
    threadId: 'thread-1',
    params: {
      turnId: 'turn-1',
      tokenUsage: {
        total: {
          totalTokens: 12_000,
          inputTokens: 10_000,
          cachedInputTokens: 8_500,
          outputTokens: 2_000
        },
        last: {
          totalTokens: 12_000,
          inputTokens: 10_000,
          cachedInputTokens: 8_500,
          outputTokens: 2_000
        }
      }
    }
  })
  expect(writes).toHaveLength(1)

  // Once turn-2 starts, stale frames naming turn-1 are ignored.
  active.set('thread-1', 'turn-2')
  tracker.observeTurnStarted('thread-1', 'turn-2')
  tracker.record({
    sink,
    activeTurns,
    attributionFor,
    threadId: 'thread-1',
    params: {
      turnId: 'turn-1',
      tokenUsage: {
        total: {
          totalTokens: 13_000,
          inputTokens: 11_000,
          cachedInputTokens: 9_000,
          outputTokens: 2_000
        }
      }
    }
  })
  expect(writes).toHaveLength(1)
})
