import { describe, expect, it } from 'vitest'
import { buildSourceControlTree } from './source-control-tree'
import {
  flattenExpandedSourceControlTree,
  toggleExpandedSourceControlTreeDirectory
} from './source-control-tree-disclosure'

describe('source control tree disclosure invariants', () => {
  const roots = buildSourceControlTree('unstaged', [
    { path: 'a/b/c/file.ts' },
    { path: 'ab/other.ts' },
    { path: 'root.ts' }
  ])

  it('collapses all directories by default and reveals strictly one level per expansion', () => {
    const initial = flattenExpandedSourceControlTree(roots, new Set())
    expect(initial.map((node) => `${node.type}:${node.path}`)).toEqual([
      'directory:a',
      'directory:ab',
      'file:root.ts'
    ])

    const expandedA = toggleExpandedSourceControlTreeDirectory(new Set(), 'dir::unstaged::a')
    expect(
      flattenExpandedSourceControlTree(roots, expandedA).map((node) => `${node.type}:${node.path}`)
    ).toEqual(['directory:a', 'directory:a/b', 'directory:ab', 'file:root.ts'])

    const expandedAB = toggleExpandedSourceControlTreeDirectory(expandedA, 'dir::unstaged::a/b')
    expect(
      flattenExpandedSourceControlTree(roots, expandedAB).map((node) => `${node.type}:${node.path}`)
    ).toEqual(['directory:a', 'directory:a/b', 'directory:a/b/c', 'directory:ab', 'file:root.ts'])
  })

  it('resets descendant expansions when collapsing an ancestor without affecting siblings', () => {
    let expanded = toggleExpandedSourceControlTreeDirectory(new Set(), 'dir::unstaged::a')
    expanded = toggleExpandedSourceControlTreeDirectory(expanded, 'dir::unstaged::a/b')
    expanded = toggleExpandedSourceControlTreeDirectory(expanded, 'dir::unstaged::a/b/c')
    expanded = toggleExpandedSourceControlTreeDirectory(expanded, 'dir::unstaged::ab')

    const afterCollapseA = toggleExpandedSourceControlTreeDirectory(expanded, 'dir::unstaged::a')
    expect(Array.from(afterCollapseA)).toEqual(['dir::unstaged::ab'])

    const afterReexpandA = toggleExpandedSourceControlTreeDirectory(
      afterCollapseA,
      'dir::unstaged::a'
    )
    expect(
      flattenExpandedSourceControlTree(roots, afterReexpandA).map(
        (node) => `${node.type}:${node.path}`
      )
    ).toEqual(['directory:a', 'directory:a/b', 'directory:ab', 'file:ab/other.ts', 'file:root.ts'])
  })

  it('expands all directories during active filtering without mutating disclosure state', () => {
    const expanded = new Set<string>()
    const filtered = flattenExpandedSourceControlTree(roots, expanded, true)
    expect(filtered.map((node) => `${node.type}:${node.path}`)).toEqual([
      'directory:a',
      'directory:a/b',
      'directory:a/b/c',
      'file:a/b/c/file.ts',
      'directory:ab',
      'file:ab/other.ts',
      'file:root.ts'
    ])
    expect(expanded.size).toBe(0)
  })
})
