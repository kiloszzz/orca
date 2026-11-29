import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { discoverNestedGitRepos, resolveNestedGitRepoTarget } from './nested-git-repo-discovery'
import { getStatus } from '../status/status-read'
import { getDiff } from '../diffs/file-diff'
import { stageFile, unstageFile } from '../mutations/staging'
import { discardChanges } from '../mutations/discard-changes'

const tempDirs: string[] = []

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function initCommittedRepo(repoDir: string, initialFiles: Record<string, string>): void {
  mkdirSync(repoDir, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir })
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir })
  for (const [relPath, content] of Object.entries(initialFiles)) {
    const abs = path.join(repoDir, relPath)
    mkdirSync(path.dirname(abs), { recursive: true })
    writeFileSync(abs, content, 'utf-8')
  }
  execFileSync('git', ['add', '-A'], { cwd: repoDir })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir })
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('nested Git repository discovery and routing', () => {
  it('discovers repos up to depth 2 while skipping deeper repos, ignored dirs, and escaping symlinks', async () => {
    const sandbox = createTempDir('orca-nested-git-')
    const workspace = path.join(sandbox, 'workspace')
    const outsideRepo = path.join(sandbox, 'outside-repo')
    mkdirSync(workspace, { recursive: true })

    initCommittedRepo(path.join(workspace, 'repo-a'), { 'hello.txt': 'v1\n' })
    initCommittedRepo(path.join(workspace, 'group', 'repo-b'), { 'src/app.go': 'package main\n' })
    initCommittedRepo(path.join(workspace, 'a', 'b', 'repo-too-deep'), { 'deep.txt': 'deep\n' })
    initCommittedRepo(path.join(workspace, 'node_modules', 'ignored-repo'), { 'x.js': 'x\n' })
    initCommittedRepo(outsideRepo, { 'secret.txt': 'secret\n' })
    symlinkSync(outsideRepo, path.join(workspace, 'escaped-link'), 'dir')

    const discovered = await discoverNestedGitRepos(workspace)
    expect(discovered).toEqual(['group/repo-b', 'repo-a'])

    // Security boundaries: reject traversal, ignored prefixes, and symlinks resolving outside root.
    await expect(
      resolveNestedGitRepoTarget(workspace, '../outside-repo/secret.txt')
    ).resolves.toBeNull()
    await expect(
      resolveNestedGitRepoTarget(workspace, 'repo-a/../../outside-repo/secret.txt')
    ).resolves.toBeNull()
    await expect(
      resolveNestedGitRepoTarget(workspace, 'escaped-link/secret.txt')
    ).resolves.toBeNull()
    await expect(
      resolveNestedGitRepoTarget(workspace, 'node_modules/ignored-repo/x.js')
    ).resolves.toBeNull()
    await expect(
      resolveNestedGitRepoTarget(workspace, 'a/b/repo-too-deep/deep.txt')
    ).resolves.toBeNull()

    const resolved = await resolveNestedGitRepoTarget(workspace, 'group/repo-b/src/app.go')
    expect(resolved?.repoRelPath).toBe('group/repo-b')
    expect(resolved?.innerPath).toBe('src/app.go')
  })

  it('aggregates status and delegates diff, stage, unstage, and discard to nested repos', async () => {
    const workspace = createTempDir('orca-nested-status-')
    const repoA = path.join(workspace, 'repo-a')
    const repoB = path.join(workspace, 'group', 'repo-b')

    initCommittedRepo(repoA, { 'hello.txt': 'before-a\n' })
    initCommittedRepo(repoB, { 'pkg/lib.go': 'before-b\n' })

    writeFileSync(path.join(repoA, 'hello.txt'), 'after-a\n', 'utf-8')
    writeFileSync(path.join(repoB, 'pkg', 'lib.go'), 'after-b\n', 'utf-8')
    writeFileSync(path.join(repoB, 'new.txt'), 'untracked\n', 'utf-8')

    const status = await getStatus(workspace)
    expect(status.readError).toBeUndefined()
    expect(status.nestedRepos).toEqual(['group/repo-b', 'repo-a'])
    expect(status.entries.map((entry) => entry.path).sort()).toEqual([
      'group/repo-b/new.txt',
      'group/repo-b/pkg/lib.go',
      'repo-a/hello.txt'
    ])

    const diffA = await getDiff(workspace, 'repo-a/hello.txt', false)
    expect(diffA.kind).toBe('text')
    if (diffA.kind === 'text') {
      expect(diffA.originalContent).toBe('before-a\n')
      expect(diffA.modifiedContent).toBe('after-a\n')
    }

    const diffB = await getDiff(workspace, 'group/repo-b/pkg/lib.go', false)
    expect(diffB.kind).toBe('text')
    if (diffB.kind === 'text') {
      expect(diffB.originalContent).toBe('before-b\n')
      expect(diffB.modifiedContent).toBe('after-b\n')
    }

    await stageFile(workspace, 'repo-a/hello.txt')
    const afterStage = await getStatus(workspace)
    expect(afterStage.entries.find((entry) => entry.path === 'repo-a/hello.txt')?.area).toBe(
      'staged'
    )

    await unstageFile(workspace, 'repo-a/hello.txt')
    const afterUnstage = await getStatus(workspace)
    expect(afterUnstage.entries.find((entry) => entry.path === 'repo-a/hello.txt')?.area).toBe(
      'unstaged'
    )

    await discardChanges(workspace, 'repo-a/hello.txt')
    const afterDiscard = await getStatus(workspace)
    expect(afterDiscard.entries.some((entry) => entry.path === 'repo-a/hello.txt')).toBe(false)
  })
})
