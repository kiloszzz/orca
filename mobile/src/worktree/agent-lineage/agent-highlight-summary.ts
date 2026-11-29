import {
  resolveAgentRowHighlightTone,
  type AgentRowHighlightTone
} from '../../../../src/shared/agent-row-dot-state'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { listedAgentVerdict } from '../../agents/agent-list-rows'
import { agentDotState } from './agent-row-display'

export type MobileAgentHighlightSummary = {
  unreadDoneCount: number
  attentionCount: number
  unreadFailedCount: number
  highlightTone: AgentRowHighlightTone | null
}

/** Counts active attention prompts and unread finished turns across a workspace's agent rows. */
export function summarizeMobileAgentHighlights(
  agents: readonly RuntimeWorktreeAgentRow[] | null | undefined,
  now: number
): MobileAgentHighlightSummary {
  let unreadDoneCount = 0
  let attentionCount = 0
  let unreadFailedCount = 0
  if (agents) {
    for (const agent of agents) {
      const tone = resolveAgentRowHighlightTone(
        agentDotState(agent, now),
        listedAgentVerdict(agent)?.unread === true
      )
      if (tone === 'attention') {
        attentionCount += 1
      } else if (tone === 'failed') {
        unreadFailedCount += 1
      } else if (tone === 'unread') {
        unreadDoneCount += 1
      }
    }
  }
  const highlightTone: AgentRowHighlightTone | null =
    attentionCount > 0
      ? 'attention'
      : unreadFailedCount > 0
        ? 'failed'
        : unreadDoneCount > 0
          ? 'unread'
          : null
  return { unreadDoneCount, attentionCount, unreadFailedCount, highlightTone }
}
