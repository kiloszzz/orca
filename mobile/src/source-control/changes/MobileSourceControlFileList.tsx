import { useMemo, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, SectionList, Text, View } from 'react-native'
import { ChevronDown, Folder } from 'lucide-react-native'
import {
  buildSourceControlTree,
  type SourceControlTreeDirectoryNode,
  type SourceControlTreeNode
} from '../../../../src/shared/source-control/listing/source-control-tree'
import {
  flattenExpandedSourceControlTree,
  toggleExpandedSourceControlTreeDirectory
} from '../../../../src/shared/source-control/listing/source-control-tree-disclosure'
import { DisclosureChevron } from '../../components/list/DisclosureChevron'
import { SectionHeader } from '../../components/list/ListGroup'
import { spacing } from '../../theme/mobile-theme'
import { BranchFileRow, ChangeFileRow, type FileRowState } from './MobileSourceControlFileRows'
import type {
  MobileBranchEntryView,
  MobileGitStatusEntryView
} from './mobile-source-control-screen-state'
import type { MobileSourceControlState } from '../use-mobile-source-control-state'
import { useMobileColorScheme, useMobileColors } from '../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { stylesSheet } from '../mobile-source-control-styles'
import { hubStylesSheet } from '../panel/mobile-source-control-hub-styles'
import { useThemedStyles } from '../../theme/themed-styles'

type FileEntry = MobileGitStatusEntryView | MobileBranchEntryView
type TreeRow = SourceControlTreeNode<FileEntry, string>

function isWorkingTreeEntry(entry: FileEntry): entry is MobileGitStatusEntryView {
  return typeof entry.stageActionId === 'string'
}

type FileSection = {
  key: string
  title: string
  trailing?: ReactNode
  data: readonly TreeRow[]
}

const TREE_INDENT_PX = spacing.lg

export type FileListState = FileRowState &
  Pick<
    MobileSourceControlState,
    | 'sections'
    | 'status'
    | 'shouldShowBranchCompareSection'
    | 'branchEntries'
    | 'branchCompareState'
    | 'branchCompareResult'
    | 'stageablePaths'
    | 'unstageablePaths'
    | 'stageAll'
    | 'unstageAll'
  >

export function MobileSourceControlFileList({
  state,
  header,
  bottomInset,
  stageAllInBar = false
}: {
  state: FileListState
  /** The status line, Commits row and conflict banner above the sections. */
  header: ReactNode
  /** Clears the next-step bar the panel floats over the list. */
  bottomInset: number
  stageAllInBar?: boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  const hubStyles = useThemedStyles(hubStylesSheet)
  const colorScheme = useMobileColorScheme()
  const t = useMobileTranslation()
  const [expandedDirs, setExpandedDirs] = useState<ReadonlySet<string>>(() => new Set())
  const toggleDir = (key: string) =>
    setExpandedDirs((prev) => toggleExpandedSourceControlTreeDirectory(prev, key))
  const busy = state.busyAction !== null
  const merging = state.status?.conflictOperation === 'merge'
  // A capped all-staged prefix can hide unstaged rows.
  const canStageAll = state.stageablePaths.length > 0 || state.status?.didHitLimit === true
  const sectionAction = (label: string, onPress: () => void, enabled: boolean) => (
    <Pressable
      onPress={onPress}
      disabled={busy || !enabled}
      hitSlop={8}
      accessibilityRole="button"
      style={({ pressed }) => [
        (busy || !enabled) && styles.iconButtonDisabled,
        pressed && styles.sectionActionPressed
      ]}
    >
      <Text style={styles.sectionAction}>{label}</Text>
    </Pressable>
  )
  // A capped listing can hide every unstaged file behind a staged prefix; keep Stage all reachable.
  const cappedWithoutUnstaged =
    state.status?.didHitLimit === true &&
    !state.sections.some((section) => section.id === 'unstaged')
  const stageAllOnStaged =
    cappedWithoutUnstaged && state.sections.some((section) => section.id === 'staged')
  const stageAllOnConflicts = cappedWithoutUnstaged && !stageAllOnStaged
  const stageAllAction = stageAllInBar
    ? null
    : sectionAction(
        t('sourceControl.fileList.stageAll', 'Stage all'),
        () => void state.stageAll(),
        canStageAll
      )
  const treeRootsBySection = useMemo(() => {
    const roots = new Map<string, TreeRow[]>()
    for (const section of state.sections) {
      const order = new Map<FileEntry, number>(section.data.map((entry, index) => [entry, index]))
      roots.set(
        section.id,
        buildSourceControlTree<FileEntry, string>(
          section.id,
          [...section.data],
          (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)
        )
      )
    }
    return roots
  }, [state.sections])
  const branchTreeRoots = useMemo(
    () =>
      state.shouldShowBranchCompareSection
        ? buildSourceControlTree<FileEntry, string>('committed', [...state.branchEntries])
        : [],
    [state.branchEntries, state.shouldShowBranchCompareSection]
  )

  const sections: FileSection[] = state.sections.map((section) => {
    const title =
      merging && section.id === 'staged'
        ? t('sourceControl.fileList.mergedCleanly', 'Merged cleanly')
        : section.title
    return {
      key: section.id,
      title: `${title} ${section.data.length}`,
      trailing:
        section.id === 'unstaged' || (section.id === 'conflicts' && stageAllOnConflicts) ? (
          stageAllAction
        ) : section.id === 'staged' ? (
          <View style={styles.sectionActions}>
            {stageAllOnStaged ? stageAllAction : null}
            {merging
              ? null
              : sectionAction(
                  t('sourceControl.fileList.unstageAll', 'Unstage all'),
                  () => void state.unstageAll(),
                  state.unstageablePaths.length > 0
                )}
          </View>
        ) : undefined,
      data: flattenExpandedSourceControlTree(treeRootsBySection.get(section.id) ?? [], expandedDirs)
    }
  })
  const compare = state.branchCompareResult
  if (state.shouldShowBranchCompareSection) {
    const ready = state.branchCompareState.kind === 'ready' && compare?.summary.status === 'ready'
    sections.push({
      key: 'committed',
      title: t('sourceControl.fileList.onThisBranch', 'On this branch {{count}}', {
        count: state.branchEntries.length
      }),
      trailing: compare?.summary.baseRef ? (
        <Text style={styles.sectionMeta}>
          {t('sourceControl.fileList.versusBase', 'vs {{base}}', {
            base: compare.summary.baseRef.replace(/^origin\//, '')
          })}
        </Text>
      ) : undefined,
      data: ready ? flattenExpandedSourceControlTree(branchTreeRoots, expandedDirs) : []
    })
  }
  return (
    <SectionList<TreeRow, FileSection>
      style={hubStyles.tabBody}
      sections={sections}
      extraData={{ colorScheme, expandedDirs }}
      ListHeaderComponent={<>{header}</>}
      renderItem={({ item }) =>
        item.type === 'directory' ? (
          <DirectoryRow
            node={item}
            expanded={expandedDirs.has(item.key)}
            onPress={() => toggleDir(item.key)}
          />
        ) : isWorkingTreeEntry(item.entry) ? (
          <ChangeFileRow
            item={item.entry}
            state={state}
            depth={item.depth}
            hideFolderPath={item.depth > 0}
          />
        ) : (
          <BranchFileRow
            entry={item.entry}
            state={state}
            depth={item.depth}
            hideFolderPath={item.depth > 0}
          />
        )
      }
      keyExtractor={(item) =>
        item.type === 'directory'
          ? item.key
          : `${isWorkingTreeEntry(item.entry) ? item.entry.area : 'committed'}:${item.entry.path}:${item.entry.oldPath ?? ''}`
      }
      renderSectionHeader={({ section }) => (
        <View>
          <View style={styles.sectionHeaderBleed}>
            <SectionHeader title={section.title} trailing={section.trailing} />
          </View>
          {section.key === 'committed' ? <BranchCompareState state={state} /> : null}
        </View>
      )}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset }]}
    />
  )
}

function DirectoryRow({
  node,
  expanded,
  onPress
}: {
  node: SourceControlTreeDirectoryNode<FileEntry, string>
  expanded: boolean
  onPress: () => void
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={[styles.directoryRow, { paddingLeft: node.depth * TREE_INDENT_PX }]}
    >
      {({ pressed }) => (
        <>
          {pressed ? <View pointerEvents="none" style={styles.fileRowPressed} /> : null}
          <DisclosureChevron expanded={expanded} collapsedDeg={-90} expandedDeg={0}>
            <ChevronDown size={14} color={colors.textMuted} strokeWidth={2.2} />
          </DisclosureChevron>
          <Folder size={15} color={colors.textSecondary} strokeWidth={2} />
          <Text style={styles.directoryName} numberOfLines={1}>
            {node.name}
          </Text>
          <Text style={styles.directoryCount}>{node.fileCount}</Text>
        </>
      )}
    </Pressable>
  )
}

// Loading or failure under "On this branch", where its rows would be.
function BranchCompareState({ state }: { state: FileListState }) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const { branchCompareState, branchCompareResult } = state
  const message =
    branchCompareState.kind === 'error'
      ? branchCompareState.message
      : branchCompareResult && branchCompareResult.summary.status !== 'ready'
        ? (branchCompareResult.summary.errorMessage ??
          t('sourceControl.fileRows.committedUnavailable', 'Committed changes unavailable.'))
        : null
  if (branchCompareState.kind !== 'loading' && message === null) {
    return null
  }
  return (
    <View style={styles.branchStateRow}>
      {branchCompareState.kind === 'loading' ? (
        <ActivityIndicator size="small" color={colors.textSecondary} />
      ) : null}
      <Text style={styles.branchStateText}>
        {message ?? t('sourceControl.fileRows.loadingCommitted', 'Loading committed changes...')}
      </Text>
    </View>
  )
}
