import type {
  GitStatusEntry,
  GitStatusResult
} from '../../../../shared/git/status/git-status-types'
import { resolveGitStatusLimit } from '../../../../shared/git/status/git-status-limit'
import { resolveWorktreeHostPath } from '../../../../shared/git/metadata/git-metadata-path'
import type { GetStatusOptions } from '../status/get-status-options'
import { discoverNestedGitRepos, joinNestedRepoPath } from './nested-git-repo-discovery'

const NESTED_REPO_STATUS_CONCURRENCY = 4

function prefixNestedStatusEntry(repoRelPath: string, entry: GitStatusEntry): GitStatusEntry {
  const prefix = `${repoRelPath}/`
  return {
    ...entry,
    path: `${prefix}${entry.path}`,
    ...(entry.oldPath ? { oldPath: `${prefix}${entry.oldPath}` } : {}),
    ...(entry.submoduleRoot ? { submoduleRoot: `${prefix}${entry.submoduleRoot}` } : {})
  }
}

export async function readNestedGitReposStatus(
  worktreePath: string,
  options: GetStatusOptions,
  readSingleRepoStatus: (
    repoPath: string,
    repoOptions: GetStatusOptions
  ) => Promise<GitStatusResult>
): Promise<GitStatusResult | null> {
  const hostRootPath = resolveWorktreeHostPath(worktreePath, options) ?? worktreePath
  const nestedRepos = await discoverNestedGitRepos(hostRootPath, { signal: options.signal })
  if (nestedRepos.length === 0) {
    return null
  }

  const limit = resolveGitStatusLimit(options.limit)
  const subResults: (GitStatusResult | null)[] = Array.from(
    { length: nestedRepos.length },
    () => null
  )
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (true) {
      if (options.signal?.aborted) {
        return
      }
      const index = nextIndex
      nextIndex += 1
      if (index >= nestedRepos.length) {
        return
      }
      const repoRelPath = nestedRepos[index]
      const repoPath = joinNestedRepoPath(worktreePath, hostRootPath, repoRelPath)
      const subOptions: GetStatusOptions = {
        ...options,
        skipNestedRepoDiscovery: true,
        branchLineTotalMergeBase: undefined,
        sharedLinkPaths: undefined,
        limit
      }
      try {
        subResults[index] = await readSingleRepoStatus(repoPath, subOptions)
      } catch (error) {
        if (options.signal?.aborted) {
          throw error
        }
        subResults[index] = null
      }
    }
  }

  const workerCount = Math.min(NESTED_REPO_STATUS_CONCURRENCY, nestedRepos.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  if (options.signal?.aborted) {
    const error = new Error('The operation was aborted.')
    error.name = 'AbortError'
    throw error
  }

  const entries: GitStatusEntry[] = []
  let didHitLimit = false
  let statusLength = 0

  for (let index = 0; index < nestedRepos.length; index += 1) {
    const result = subResults[index]
    if (!result || result.readError !== undefined) {
      continue
    }
    const repoRelPath = nestedRepos[index]
    const repoStatusLength = result.statusLength ?? result.entries.length
    statusLength += repoStatusLength
    if (result.didHitLimit) {
      didHitLimit = true
    }
    for (const entry of result.entries) {
      if (limit > 0 && entries.length >= limit) {
        didHitLimit = true
        break
      }
      entries.push(prefixNestedStatusEntry(repoRelPath, entry))
    }
  }

  return {
    entries,
    conflictOperation: 'unknown',
    nestedRepos,
    ...(didHitLimit ? { didHitLimit: true, statusLength } : {})
  }
}
