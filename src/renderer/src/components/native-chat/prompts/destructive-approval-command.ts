import {
  isPlanApprovalSubject,
  isUrlApprovalSubject
} from '../../../../../shared/agent-session/requests/prompts/agent-session-approval-subject'
import type { ChatApproval } from '../../../../../shared/native-chat/input/native-chat-interactive-prompt'

const DESTRUCTIVE_COMMAND_PATTERNS: readonly RegExp[] = [
  /(?:^|[;&|]\s*)(?:sudo\s+)?rm\s+(?:-[a-zA-Z]*[rR][a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*[rR]|--recursive\b[^\n]*--force\b|--force\b[^\n]*--recursive\b)/,
  /(?:^|[;&|]\s*)git\s+push\b[^\n]*(?:\s--force(?!-with-lease)\b|\s-f\b)/,
  /(?:^|[;&|]\s*)git\s+reset\s+--hard\b/,
  /(?:^|[;&|]\s*)git\s+clean\s+-[a-zA-Z]*f/,
  /\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/i,
  /(?:^|[;&|]\s*)(?:sudo\s+)?(?:mkfs(?:\.[a-z0-9]+)?|dd\s+if=|chmod\s+-R\s+777)\b/,
  />\s*\/dev\/(?:sd[a-z]|nvme\d|disk\d)/
]

/** High-confidence check for destructive shell commands that warrant a press-and-hold guard. */
export function isDestructiveApprovalRequest(
  approval: Pick<ChatApproval, 'title' | 'description' | 'detail' | 'subject'>
): boolean {
  if (isUrlApprovalSubject(approval.subject) || isPlanApprovalSubject(approval.subject)) {
    return false
  }
  const haystack = [approval.detail, approval.description, approval.title]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n')
  if (haystack.length === 0) {
    return false
  }
  return DESTRUCTIVE_COMMAND_PATTERNS.some((pattern) => pattern.test(haystack))
}
