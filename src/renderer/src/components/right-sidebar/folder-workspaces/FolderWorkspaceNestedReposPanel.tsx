import { useEffect, useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceToWorktree } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { SourceControlPanel } from '../source-control/panel/panel'
import {
  SourceControlScopeProvider,
  type SourceControlScope
} from '../source-control/panel/worktree-scope'
import { useWorktreeGitStatusObservation } from '../source-control/sync/use-worktree-git-status-observation'
import { FolderWorkspaceEmptyState } from './folder-workspace-empty-state'

export function FolderWorkspaceNestedReposPanel({
  folderWorkspace,
  executionHostId,
  refreshers
}: {
  folderWorkspace: FolderWorkspace | null
  executionHostId: ExecutionHostId | null
  refreshers: Set<() => void>
}) {
  const t = useTranslate()
  const owner = useMemo<SourceControlScope | null>(() => {
    if (!folderWorkspace) {
      return null
    }
    const worktree = folderWorkspaceToWorktree(folderWorkspace)
    const ownerHostId =
      executionHostId ??
      folderWorkspace.executionHostId ??
      worktree.hostId ??
      LOCAL_EXECUTION_HOST_ID
    const repo: Repo = {
      id: worktree.repoId,
      path: folderWorkspace.folderPath,
      displayName: folderWorkspace.name,
      badgeColor: '#6b7280',
      addedAt: folderWorkspace.createdAt,
      kind: 'folder',
      connectionId: folderWorkspace.connectionId,
      executionHostId: ownerHostId
    }
    return {
      worktreeId: worktree.id,
      repoId: worktree.repoId,
      attachedAt: folderWorkspace.createdAt,
      worktree,
      repo,
      executionHostId: ownerHostId,
      placementWorkspaceId: worktree.id
    }
  }, [executionHostId, folderWorkspace])

  const refreshNow = useWorktreeGitStatusObservation(owner, { enabled: owner !== null })
  useEffect(() => {
    if (!owner) {
      return
    }
    refreshers.add(refreshNow)
    return () => {
      refreshers.delete(refreshNow)
    }
  }, [owner, refreshNow, refreshers])

  const worktreeId = owner?.worktreeId ?? null
  const nestedRepos = useAppStore((state) =>
    worktreeId ? state.gitStatusNestedReposByWorktree[worktreeId] : undefined
  )
  const statusKnown = useAppStore((state) =>
    worktreeId ? Object.hasOwn(state.gitStatusByWorktree, worktreeId) : false
  )
  const statusError = useAppStore((state) =>
    worktreeId ? state.gitStatusReadErrorByWorktree[worktreeId] : undefined
  )

  if (owner && !statusKnown && statusError === undefined) {
    return (
      <div className="h-24 space-y-2 p-3" aria-busy="true">
        <div className="h-2 w-3/4 rounded bg-muted" />
        <div className="h-2 w-1/2 rounded bg-muted" />
      </div>
    )
  }

  if (owner && nestedRepos && nestedRepos.length > 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <SourceControlScopeProvider owner={owner} active>
          <SourceControlPanel />
        </SourceControlScopeProvider>
      </div>
    )
  }

  return (
    <FolderWorkspaceEmptyState
      folderWorkspace={folderWorkspace}
      showRepoActions
      title={t(
        'auto.components.rightSidebar.FolderWorkspaceWorktreesPanel.emptyTitle',
        'No attached worktrees yet'
      )}
      copy={t(
        'auto.components.rightSidebar.FolderWorkspaceWorktreesPanel.emptyCopy',
        'Worktrees created from this workspace will show up here.'
      )}
    />
  )
}
