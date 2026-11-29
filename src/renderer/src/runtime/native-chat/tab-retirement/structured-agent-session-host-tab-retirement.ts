import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { retireStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import { forgetStructuredSessionSelection } from '@/lib/agent-session/options/structured-agent-session-selection-controller'
import { closeStructuredAgentSession } from '../requests/structured-agent-session-close'
import { withLocalSessionTabCloseOwner } from '../../web-session-tabs-sync/closing/local-session-tab-close-owner'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

const inFlightRetirements = new Map<string, Promise<boolean>>()

function retirementKey(target: RuntimeClientTarget, worktreeId: string, sessionId: string): string {
  return `${target.kind}:${target.kind === 'environment' ? target.environmentId : 'local'}:${worktreeId}:${sessionId}`
}

/**
 * Best-effort host cleanup; local removal must never wait for bookkeeping. Resolves false when the
 * host tab close failed, so the host may still list the chat.
 */
export function retireStructuredAgentSessionTab(args: {
  target: RuntimeClientTarget
  worktreeId: string
  sessionId: string
  hostTabId?: string
  onError?: (error: unknown) => void
}): Promise<boolean> {
  retireStructuredAgentSessionReadOwner(args.sessionId, args.target)
  forgetStructuredSessionSelection(args.sessionId, args.target)
  const key = retirementKey(args.target, args.worktreeId, args.sessionId)
  const existing = inFlightRetirements.get(key)
  if (existing) {
    return existing
  }
  const canonicalHostTabId = `agent-session:${args.sessionId}`
  const hostTabId = args.hostTabId ?? canonicalHostTabId
  const closeTabRpc = () =>
    callRuntimeRpc(args.target, 'session.tabs.close', {
      worktree: toRuntimeWorktreeSelector(args.worktreeId),
      tabId: hostTabId,
      reason: 'user'
    })
  // Why: main echoes the host tab id it was asked to close, never this window's tab id.
  const closeHostTab = () =>
    hostTabId === canonicalHostTabId
      ? withLocalSessionTabCloseOwner(args.worktreeId, hostTabId, closeTabRpc)
      : withLocalSessionTabCloseOwner(args.worktreeId, hostTabId, () =>
          withLocalSessionTabCloseOwner(args.worktreeId, canonicalHostTabId, closeTabRpc)
        )
  const promise = Promise.allSettled([
    closeStructuredAgentSession(args.target, args.sessionId),
    closeHostTab()
  ]).then((results) => {
    inFlightRetirements.delete(key)
    const [sessionClose, hostTabClose] = results
    // agentSession.close may retire the snapshot row before session.tabs.close inspects it.
    const hostTabAlreadyGone =
      sessionClose.status === 'fulfilled' &&
      hostTabClose.status === 'rejected' &&
      hasRuntimeRpcErrorCode(hostTabClose.reason, 'tab_not_found')
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected' && !(index === 1 && hostTabAlreadyGone)) {
        if (args.onError) {
          args.onError(result.reason)
        } else {
          console.warn('[structured-agent-session] host retirement failed', result.reason)
        }
      }
    }
    return hostTabClose.status === 'fulfilled' || hostTabAlreadyGone
  })
  inFlightRetirements.set(key, promise)
  return promise
}
