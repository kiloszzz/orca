import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { WorkspaceMemoryReadResult } from '../../../../../shared/workspace-memory/workspace-memory-types'
import { useTranslate } from '@/i18n/use-translate'
import {
  queueWorkspaceMemorySyncRpc,
  readWorkspaceMemoryRpc,
  setWorkspaceMemorySessionBypassRpc,
  writeWorkspaceMemoryRpc
} from '@/lib/workspace-memory/workspace-memory-rpc'
import { useAppStore } from '@/store/index'
import {
  getWorkspaceMemorySnapshotRevision,
  startBackgroundWorkspaceMemoryDistill,
  syncServerWorkspaceMemoryDistilling,
  useIsWorkspaceMemoryDistilling,
  useWorkspaceMemorySnapshotSignal,
  type WorkspaceMemoryDrawerRequest
} from './workspace-memory-drawer-state'

const SERVER_DISTILL_POLL_MS = 2_500

function resolveTargetSessionAndHost(
  workspaceId: string,
  explicitSessionId?: string,
  explicitHostId?: ExecutionHostId | null
): { sessionId?: string; hostId?: ExecutionHostId | null } {
  const state = useAppStore.getState()
  const activeTabId = state.activeTabId
  const tabs = state.unifiedTabsByWorktree[workspaceId] ?? []
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]
  const sessionId =
    explicitSessionId ??
    (activeTab?.contentType === 'agent-session' ? activeTab.entityId : undefined)
  const hostId = explicitHostId ?? activeTab?.executionHostId ?? null
  return { sessionId, hostId }
}

async function runWorkspaceMemoryRefresh(args: {
  hostId: ExecutionHostId | null | undefined
  workspaceId: string
  sessionId: string | undefined
  silent: boolean
  isDirty: () => boolean
  loadFailedMessage: string
  setLoading: (loading: boolean) => void
  setSnapshot: (snapshot: WorkspaceMemoryReadResult) => void
  setDraft: (draft: string) => void
}): Promise<void> {
  if (!args.silent) {
    args.setLoading(true)
  }
  try {
    const next = await readWorkspaceMemoryRpc(args.hostId, args.workspaceId, args.sessionId)
    syncServerWorkspaceMemoryDistilling(args.workspaceId, next.distilling)
    args.setSnapshot(next)
    if (!args.silent || !args.isDirty()) {
      args.setDraft(next.content)
    }
  } catch (error) {
    if (!args.silent) {
      toast.error(error instanceof Error ? error.message : args.loadFailedMessage)
    }
  } finally {
    if (!args.silent) {
      args.setLoading(false)
    }
  }
}

async function runWorkspaceMemoryWrite(args: {
  hostId: ExecutionHostId | null | undefined
  workspaceId: string
  sessionId: string | undefined
  content: string
  successToast: string
  saveFailedMessage: string
  setSaving: (saving: boolean) => void
  setSnapshot: (snapshot: WorkspaceMemoryReadResult) => void
  setDraft: (draft: string) => void
}): Promise<void> {
  args.setSaving(true)
  try {
    const next = await writeWorkspaceMemoryRpc(
      args.hostId,
      args.workspaceId,
      args.content,
      args.sessionId
    )
    args.setSnapshot(next)
    args.setDraft(next.content)
    toast.success(args.successToast)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : args.saveFailedMessage)
  } finally {
    args.setSaving(false)
  }
}

export function useWorkspaceMemoryDrawerController(request: WorkspaceMemoryDrawerRequest | null) {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<WorkspaceMemoryReadResult | null>(null)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const lastSignalRevisionRef = useRef(0)
  const isDirtyRef = useRef(false)

  const resolved = useMemo(
    () =>
      request
        ? resolveTargetSessionAndHost(request.workspaceId, request.sessionId, request.hostId)
        : null,
    [request]
  )
  const distilling = useIsWorkspaceMemoryDistilling(request?.workspaceId)
  const snapshotSignal = useWorkspaceMemorySnapshotSignal(request?.workspaceId)

  const dirty = snapshot !== null && draft.trim() !== snapshot.content.trim()

  useEffect(() => {
    isDirtyRef.current = dirty
  }, [dirty])

  const refresh = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!request || !resolved) {
        return
      }
      await runWorkspaceMemoryRefresh({
        hostId: resolved.hostId,
        workspaceId: request.workspaceId,
        sessionId: resolved.sessionId,
        silent: options.silent === true,
        isDirty: () => isDirtyRef.current,
        loadFailedMessage: t(
          'components.native-chat.workspaceMemory.loadFailed',
          'Failed to load workspace memory.'
        ),
        setLoading,
        setSnapshot,
        setDraft
      })
    },
    [request, resolved, t]
  )

  useEffect(() => {
    if (request) {
      lastSignalRevisionRef.current = getWorkspaceMemorySnapshotRevision(request.workspaceId)
      void refresh()
    } else {
      setSnapshot(null)
      setDraft('')
    }
  }, [request, refresh])

  useEffect(() => {
    if (!request || !snapshotSignal || snapshotSignal.revision <= lastSignalRevisionRef.current) {
      return
    }
    lastSignalRevisionRef.current = snapshotSignal.revision
    setSnapshot(snapshotSignal.snapshot)
    if (!isDirtyRef.current) {
      setDraft(snapshotSignal.snapshot.content)
    }
  }, [request, snapshotSignal])

  useEffect(() => {
    if (!request || !snapshot?.distilling) {
      return
    }
    const timer = window.setTimeout(() => {
      void refresh({ silent: true })
    }, SERVER_DISTILL_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [request, snapshot, refresh])

  const writeContent = async (content: string, successToast: string): Promise<void> => {
    if (!request || !resolved) {
      return
    }
    await runWorkspaceMemoryWrite({
      hostId: resolved.hostId,
      workspaceId: request.workspaceId,
      sessionId: resolved.sessionId,
      content,
      successToast,
      saveFailedMessage: t(
        'components.native-chat.workspaceMemory.saveFailed',
        'Failed to save workspace memory.'
      ),
      setSaving,
      setSnapshot,
      setDraft
    })
  }

  const handleSave = (): Promise<void> =>
    writeContent(
      draft,
      t('components.native-chat.workspaceMemory.saved', 'Workspace memory saved.')
    )

  const handleClear = (): Promise<void> =>
    writeContent(
      '',
      t('components.native-chat.workspaceMemory.cleared', 'Workspace memory cleared.')
    )

  const handleDistillNow = (): void => {
    if (!request || !resolved) {
      return
    }
    startBackgroundWorkspaceMemoryDistill({
      hostId: resolved.hostId,
      workspaceId: request.workspaceId,
      sessionId: resolved.sessionId,
      messages: {
        formatUpdated: (added, removed) =>
          t(
            'components.native-chat.workspaceMemory.distilledUpdated',
            'Workspace memory updated (+{{added}} / -{{removed}}).',
            { added, removed }
          ),
        unchanged: t(
          'components.native-chat.workspaceMemory.distilledUnchanged',
          'No new workspace facts found in recent turns.'
        ),
        failed: t('components.native-chat.workspaceMemory.distillFailed', 'Distillation failed.')
      }
    })
  }

  const handleQueueSync = async (): Promise<void> => {
    if (!request || !resolved?.sessionId) {
      return
    }
    try {
      const next = await queueWorkspaceMemorySyncRpc(
        resolved.hostId,
        request.workspaceId,
        resolved.sessionId
      )
      setSnapshot(next)
      toast.success(
        t(
          'components.native-chat.workspaceMemory.syncQueued',
          'Latest memory diff will ride on your next message.'
        )
      )
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t('components.native-chat.workspaceMemory.syncFailed', 'Could not queue memory sync.')
      )
    }
  }

  const handleToggleBypass = async (bypassed: boolean): Promise<void> => {
    if (!request || !resolved?.sessionId) {
      return
    }
    try {
      const next = await setWorkspaceMemorySessionBypassRpc(
        resolved.hostId,
        request.workspaceId,
        resolved.sessionId,
        bypassed
      )
      setSnapshot(next)
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t(
              'components.native-chat.workspaceMemory.saveFailed',
              'Failed to save workspace memory.'
            )
      )
    }
  }

  return {
    resolved,
    snapshot,
    draft,
    setDraft,
    dirty,
    loading,
    saving,
    isBusyDistilling: distilling || Boolean(snapshot?.distilling),
    refresh,
    handleSave,
    handleClear,
    handleDistillNow,
    handleQueueSync,
    handleToggleBypass
  }
}
