import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { WorkspaceMemoryReadResult } from '../../../../../shared/workspace-memory/workspace-memory-types'
import { distillWorkspaceMemoryNowRpc } from '@/lib/workspace-memory/workspace-memory-rpc'

export type WorkspaceMemoryDrawerRequest = {
  workspaceId: string
  sessionId?: string
  hostId?: ExecutionHostId | null
}

export type WorkspaceMemorySnapshotSignal = {
  revision: number
  snapshot: WorkspaceMemoryReadResult
}

let currentRequest: WorkspaceMemoryDrawerRequest | null = null
let snapshotRevision = 0
const clientDistillingWorkspaces = new Set<string>()
const serverDistillingWorkspaces = new Set<string>()
const latestSnapshots = new Map<string, WorkspaceMemorySnapshotSignal>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function openWorkspaceMemoryDrawer(request: WorkspaceMemoryDrawerRequest): void {
  currentRequest = request
  notify()
}

export function closeWorkspaceMemoryDrawer(): void {
  if (currentRequest === null) {
    return
  }
  currentRequest = null
  notify()
}

export function isWorkspaceMemoryDistilling(workspaceId: string): boolean {
  return clientDistillingWorkspaces.has(workspaceId) || serverDistillingWorkspaces.has(workspaceId)
}

export function syncServerWorkspaceMemoryDistilling(
  workspaceId: string,
  distilling: boolean
): void {
  const already = serverDistillingWorkspaces.has(workspaceId)
  if (already === distilling) {
    return
  }
  if (distilling) {
    serverDistillingWorkspaces.add(workspaceId)
  } else {
    serverDistillingWorkspaces.delete(workspaceId)
  }
  notify()
}

function publishWorkspaceMemorySnapshot(
  workspaceId: string,
  snapshot: WorkspaceMemoryReadResult
): void {
  snapshotRevision += 1
  latestSnapshots.set(workspaceId, { revision: snapshotRevision, snapshot })
  if (snapshot.distilling) {
    serverDistillingWorkspaces.add(workspaceId)
  } else {
    serverDistillingWorkspaces.delete(workspaceId)
  }
  notify()
}

export type WorkspaceMemoryDistillMessages = {
  formatUpdated: (added: number, removed: number) => string
  unchanged: string
  failed: string
}

/**
 * Starts workspace memory distillation detached from drawer lifecycle so users can close the
 * drawer or switch chats while all chats in the workspace display the active spinner.
 */
export function startBackgroundWorkspaceMemoryDistill(input: {
  hostId: ExecutionHostId | null | undefined
  workspaceId: string
  sessionId?: string
  messages: WorkspaceMemoryDistillMessages
}): void {
  const { workspaceId } = input
  if (isWorkspaceMemoryDistilling(workspaceId)) {
    return
  }
  clientDistillingWorkspaces.add(workspaceId)
  notify()

  void distillWorkspaceMemoryNowRpc(input.hostId, workspaceId, input.sessionId)
    .then((result) => {
      publishWorkspaceMemorySnapshot(workspaceId, result.snapshot)
      if (result.status === 'updated') {
        toast.success(
          input.messages.formatUpdated(result.addedCount ?? 0, result.removedCount ?? 0)
        )
      } else if (result.status === 'unchanged') {
        toast.info(input.messages.unchanged)
      } else if (result.reason) {
        toast.warning(result.reason)
      }
    })
    .catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : input.messages.failed)
    })
    .finally(() => {
      clientDistillingWorkspaces.delete(workspaceId)
      notify()
    })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function requestSnapshot(): WorkspaceMemoryDrawerRequest | null {
  return currentRequest
}

export function useWorkspaceMemoryDrawerRequest(): WorkspaceMemoryDrawerRequest | null {
  return useSyncExternalStore(subscribe, requestSnapshot, requestSnapshot)
}

export function useIsWorkspaceMemoryDistilling(workspaceId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (workspaceId ? isWorkspaceMemoryDistilling(workspaceId) : false),
    () => false
  )
}

export function getWorkspaceMemorySnapshotRevision(workspaceId: string): number {
  return latestSnapshots.get(workspaceId)?.revision ?? 0
}

export function useWorkspaceMemorySnapshotSignal(
  workspaceId: string | undefined
): WorkspaceMemorySnapshotSignal | null {
  return useSyncExternalStore(
    subscribe,
    () => (workspaceId ? (latestSnapshots.get(workspaceId) ?? null) : null),
    () => null
  )
}
