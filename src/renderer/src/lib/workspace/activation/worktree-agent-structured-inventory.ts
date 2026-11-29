import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { hostSnapshotAffirmsAgentSessions } from '../../../../../shared/remote-runtime/session-graph/host-session-snapshot-authority'
import { UNRESOLVED_OWNER_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeRpcTargetForAuthorityKey } from '@/runtime/rpc/targets/runtime-client-target'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStore } from '@/store/index'
import { worktreeIdsEqual } from '../../../../../shared/worktree/id'

export type StructuredActivationInventory = {
  snapshot: RuntimeMobileSessionTabsResult
  ownerBySessionId: ReadonlyMap<string, { owner: 'native' }>
}

export async function readWorktreeStructuredActivationInventory(
  worktreeId: string
): Promise<false | StructuredActivationInventory> {
  if (typeof window === 'undefined') {
    return false
  }
  const executionHostId = getExecutionHostIdForWorktree(useAppStore.getState(), worktreeId)
  if (executionHostId === UNRESOLVED_OWNER_HOST_ID) {
    throw new Error('structured session inventory owner unresolved')
  }
  const target = runtimeRpcTargetForAuthorityKey(executionHostId)
  if (!target) {
    // Direct-SSH workspaces do not host structured native chats.
    return false
  }
  const snapshot = await callRuntimeRpc<RuntimeMobileSessionTabsResult>(
    target,
    'session.tabs.list',
    { worktree: toRuntimeWorktreeSelector(worktreeId) }
  )
  if (
    !snapshot ||
    typeof snapshot.worktree !== 'string' ||
    !worktreeIdsEqual(snapshot.worktree, worktreeId) ||
    !Array.isArray(snapshot.tabs)
  ) {
    throw new Error('structured session inventory scope unavailable')
  }
  if (!hostSnapshotAffirmsAgentSessions(snapshot)) {
    throw new Error('structured session inventory unverifiable')
  }
  if (
    !snapshot.initialSurfaceLaunch &&
    !snapshot.tabs.some((tab) => tab.type === 'agent-session')
  ) {
    return false
  }
  const ownerBySessionId = new Map<string, { owner: 'native' }>()
  await Promise.all(
    snapshot.tabs.flatMap((tab) =>
      tab.type === 'agent-session'
        ? [
            callRuntimeRpc<unknown>(target, 'agentSession.handoffStatus', {
              sessionId: tab.sessionId
            })
              .then((status) => {
                if (
                  typeof status === 'object' &&
                  status !== null &&
                  'owner' in status &&
                  status.owner === 'native'
                ) {
                  ownerBySessionId.set(tab.sessionId, { owner: 'native' })
                }
              })
              .catch(() => undefined)
          ]
        : []
    )
  )
  return { snapshot, ownerBySessionId }
}
