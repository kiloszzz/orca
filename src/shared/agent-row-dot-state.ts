import type { AgentDotState } from './agent-dot-state'
import type { AgentChildRowModel } from './agent-status/presentation/agent-child-row-model'
import { agentVerdictDisplayMark } from './agent-status/lifecycle/agent-main-agent-verdict'
import type {
  AgentStatusEntry,
  AgentWorkingMode
} from './agent-status/contracts/agent-status-types'
import type { AgentRowState } from './agent-status/presentation/agent-row-decay-state'

/** Share row-state mapping across sidebar, dashboard and notes so new states cannot diverge. */
export function agentRowDotState(
  state: AgentRowState,
  workingMode?: AgentWorkingMode
): AgentDotState {
  switch (state) {
    case 'working':
      return workingMode === 'monitoring' ? 'monitoring' : 'working'
    case 'blocked':
    case 'waiting':
    case 'done':
    case 'idle':
    case 'unverifiable':
      return state
  }
  return 'idle'
}

/** Use a child’s own verdict; otherwise prefer main-agent stop/failure, including failure while subagents still work. */
export function agentRowDisplayDotState(agent: {
  state: AgentRowState
  entry: Pick<AgentStatusEntry, 'state' | 'interrupted' | 'mainAgent' | 'workingMode'>
  childRow?: Pick<AgentChildRowModel, 'displayState'>
}): AgentDotState {
  if (agent.childRow) {
    return agent.childRow.displayState
  }
  return (
    agentVerdictDisplayMark(agent.entry) ?? agentRowDotState(agent.state, agent.entry.workingMode)
  )
}

/** Semantic highlight tone for sidebar/mobile agent rows and workspace cards. */
export type AgentRowHighlightTone = 'attention' | 'failed' | 'unread'

/** True while an agent actively waits on user input, selection, or approval. */
export function isAgentRowAttentionDotState(state: AgentDotState): boolean {
  return state === 'waiting' || state === 'blocked' || state === 'permission'
}

/** Row states representing a finished or needs-attention turn eligible for unread/attention emphasis. */
export function isAgentRowUnreadDotState(state: AgentDotState): boolean {
  return state === 'done' || state === 'failed' || isAgentRowAttentionDotState(state)
}

/**
 * Resolve a live agent row's highlight tone:
 * - `attention` (orange) persists while the agent waits for choice/approval.
 * - `failed` (red) and `unread` (blue) clear once visited or marked read.
 */
export function resolveAgentRowHighlightTone(
  state: AgentDotState,
  isUnvisited: boolean
): AgentRowHighlightTone | null {
  if (isAgentRowAttentionDotState(state)) {
    return 'attention'
  }
  if (!isUnvisited) {
    return null
  }
  if (state === 'failed') {
    return 'failed'
  }
  return state === 'done' ? 'unread' : null
}
