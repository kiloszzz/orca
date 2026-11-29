import type { SourceControlTreeEntry, SourceControlTreeNode } from './source-control-tree'

/** Flatten a directory tree that defaults to collapsed; only directories in `expandedDirectoryKeys` reveal children. */
export function flattenExpandedSourceControlTree<
  Entry extends SourceControlTreeEntry,
  Area extends string
>(
  nodes: readonly SourceControlTreeNode<Entry, Area>[],
  expandedDirectoryKeys: ReadonlySet<string>,
  expandAll = false
): SourceControlTreeNode<Entry, Area>[] {
  const result: SourceControlTreeNode<Entry, Area>[] = []

  const visit = (node: SourceControlTreeNode<Entry, Area>): void => {
    result.push(node)
    if (node.type === 'directory' && (expandAll || expandedDirectoryKeys.has(node.key))) {
      for (const child of node.children) {
        visit(child)
      }
    }
  }

  for (const node of nodes) {
    visit(node)
  }

  return result
}

/** Toggle one directory: expanding opens only its immediate children; collapsing resets all descendant expansions. */
export function toggleExpandedSourceControlTreeDirectory(
  expandedDirectoryKeys: ReadonlySet<string>,
  key: string
): Set<string> {
  const next = new Set(expandedDirectoryKeys)
  if (!next.has(key)) {
    next.add(key)
    return next
  }
  next.delete(key)
  const descendantPrefix = `${key}/`
  for (const expandedKey of next) {
    if (expandedKey.startsWith(descendantPrefix)) {
      next.delete(expandedKey)
    }
  }
  return next
}
