import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

export type StructuredAgentSessionTextTaskInput = {
  agent: string
  accountHome: AgentSessionAccountHome
  prompt: string
  taskKind?: 'conversation-name' | 'raw'
  model?: string
  effort?: string
  timeoutMs?: number
  signal?: AbortSignal
  shouldExecute?: () => boolean
}
