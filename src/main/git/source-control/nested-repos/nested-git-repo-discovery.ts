import { lstat, readdir, realpath } from 'node:fs/promises'
import * as path from 'node:path'
import { compareFileNames } from '../../../../shared/file-listing/file-name-sort'
import { readGitCommandFailureStderr } from '../../../../shared/git/commands/git-command-failure-text'
import { resolveWorktreeHostPath } from '../../../../shared/git/metadata/git-metadata-path'
import type { GitRuntimeOptions } from '../../command-runner/git-runtime-options'

export const NESTED_GIT_REPO_MAX_DEPTH = 2

const IGNORED_NESTED_SCAN_DIRS = new Set([
  '.git',
  '.cache',
  '.gradle',
  '.idea',
  '.next',
  '.nuxt',
  '.orca',
  '.parcel-cache',
  '.turbo',
  '.venv',
  '.vscode',
  'DerivedData',
  'Pods',
  '__pycache__',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'target',
  'vendor',
  'venv'
])

export type NestedGitRepoTarget = {
  repoRelPath: string
  repoPath: string
  hostRepoPath: string
  innerPath: string
}

export type NestedGitRepoBatchTarget = {
  repoRelPath: string
  repoPath: string
  innerPaths: string[]
}

export function isNotGitRepositoryError(error: unknown): boolean {
  const stderr = readGitCommandFailureStderr(error) ?? ''
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /not a git repository/i.test(`${stderr}\n${message}`)
}

async function hasGitEntry(dirPath: string): Promise<boolean> {
  try {
    await lstat(path.join(dirPath, '.git'))
    return true
  } catch {
    return false
  }
}

/** True when `hostPath` or any ancestor contains a `.git` entry (no git subprocess needed). */
export async function isInsideGitRepository(hostPath: string): Promise<boolean> {
  let current = path.resolve(hostPath)
  while (true) {
    if (await hasGitEntry(current)) {
      return true
    }
    const parent = path.dirname(current)
    if (parent === current) {
      return false
    }
    current = parent
  }
}

function isContainedPath(canonicalRoot: string, candidateCanonical: string): boolean {
  const rel = path.relative(canonicalRoot, candidateCanonical)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

async function resolveContainedDirectory(
  canonicalRoot: string,
  candidateHostPath: string
): Promise<string | null> {
  try {
    const canonical = await realpath(candidateHostPath)
    if (!isContainedPath(canonicalRoot, canonical)) {
      return null
    }
    return canonical
  } catch {
    return null
  }
}

export function joinNestedRepoPath(
  worktreePath: string,
  hostRootPath: string,
  repoRelPath: string
): string {
  if (worktreePath === hostRootPath) {
    return path.join(worktreePath, ...repoRelPath.split('/'))
  }
  return `${worktreePath.replace(/\/+$/, '')}/${repoRelPath}`
}

/** Discover Git repositories nested 1..maxDepth levels under a non-Git workspace directory. */
export async function discoverNestedGitRepos(
  hostRootPath: string,
  options: { maxDepth?: number; signal?: AbortSignal } = {}
): Promise<string[]> {
  const maxDepth = options.maxDepth ?? NESTED_GIT_REPO_MAX_DEPTH
  if (maxDepth < 1 || options.signal?.aborted) {
    return []
  }
  let canonicalRoot: string
  try {
    canonicalRoot = await realpath(hostRootPath)
  } catch {
    return []
  }

  const found: string[] = []
  const visitedCanonical = new Set<string>([canonicalRoot])

  const scanDir = async (dirPath: string, relPrefix: string, depth: number): Promise<void> => {
    if (options.signal?.aborted) {
      return
    }
    let entries
    try {
      entries = await readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (options.signal?.aborted) {
        return
      }
      if (IGNORED_NESTED_SCAN_DIRS.has(entry.name)) {
        continue
      }
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue
      }
      const childHostPath = path.join(dirPath, entry.name)
      const canonicalChild = await resolveContainedDirectory(canonicalRoot, childHostPath)
      if (!canonicalChild || visitedCanonical.has(canonicalChild)) {
        continue
      }
      visitedCanonical.add(canonicalChild)
      const childRelPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (await hasGitEntry(childHostPath)) {
        found.push(childRelPath)
        continue
      }
      if (depth < maxDepth) {
        await scanDir(childHostPath, childRelPath, depth + 1)
      }
    }
  }

  await scanDir(hostRootPath, '', 1)
  found.sort(compareFileNames)
  return found
}

function parseSafeRelativeSegments(filePath: string): string[] | null {
  if (!filePath || filePath.includes('\0')) {
    return null
  }
  const normalized = filePath.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    return null
  }
  const segments = normalized.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return null
  }
  return segments
}

/** Resolve a nested-repo-prefixed path (e.g. `group/repo/src/main.go`) safely inside `worktreePath`. */
export async function resolveNestedGitRepoTarget(
  worktreePath: string,
  filePath: string,
  options: Pick<GitRuntimeOptions, 'wslDistro'> & { maxDepth?: number } = {}
): Promise<NestedGitRepoTarget | null> {
  const maxDepth = options.maxDepth ?? NESTED_GIT_REPO_MAX_DEPTH
  const segments = parseSafeRelativeSegments(filePath)
  if (!segments || segments.length < 2) {
    return null
  }
  const hostRootPath = resolveWorktreeHostPath(worktreePath, options) ?? worktreePath
  let canonicalRoot: string
  try {
    canonicalRoot = await realpath(hostRootPath)
  } catch {
    return null
  }

  const maxPrefixDepth = Math.min(maxDepth, segments.length - 1)
  for (let depth = 1; depth <= maxPrefixDepth; depth += 1) {
    const prefixSegments = segments.slice(0, depth)
    if (prefixSegments.some((segment) => IGNORED_NESTED_SCAN_DIRS.has(segment))) {
      return null
    }
    const hostRepoPath = path.join(hostRootPath, ...prefixSegments)
    const canonicalRepo = await resolveContainedDirectory(canonicalRoot, hostRepoPath)
    if (!canonicalRepo) {
      return null
    }
    if (await hasGitEntry(hostRepoPath)) {
      const repoRelPath = prefixSegments.join('/')
      return {
        repoRelPath,
        repoPath: joinNestedRepoPath(worktreePath, hostRootPath, repoRelPath),
        hostRepoPath,
        innerPath: segments.slice(depth).join('/')
      }
    }
  }

  return null
}

export function resolveNestedGitOldPath(
  repoRelPath: string,
  oldPath: string | undefined
): string | undefined {
  if (!oldPath) {
    return undefined
  }
  const normalized = oldPath.replace(/\\/g, '/')
  const prefix = `${repoRelPath}/`
  if (!normalized.startsWith(prefix)) {
    return undefined
  }
  const inner = normalized.slice(prefix.length)
  return parseSafeRelativeSegments(inner) ? inner : undefined
}

export async function groupPathsByNestedGitRepo(
  worktreePath: string,
  filePaths: readonly string[],
  options: Pick<GitRuntimeOptions, 'wslDistro'> & { maxDepth?: number } = {}
): Promise<Map<string, NestedGitRepoBatchTarget>> {
  const grouped = new Map<string, NestedGitRepoBatchTarget>()
  for (const filePath of filePaths) {
    const target = await resolveNestedGitRepoTarget(worktreePath, filePath, options)
    if (!target) {
      throw new Error(`Path "${filePath}" does not belong to a nested Git repository`)
    }
    const existing = grouped.get(target.repoRelPath)
    if (existing) {
      existing.innerPaths.push(target.innerPath)
    } else {
      grouped.set(target.repoRelPath, {
        repoRelPath: target.repoRelPath,
        repoPath: target.repoPath,
        innerPaths: [target.innerPath]
      })
    }
  }
  return grouped
}
