import { memo } from 'react'
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  Pin,
  PinOff
} from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { MobileRenderableRepoIcon } from '../../host-screen/host-screen-reply-schema'
import { triggerMediumImpact } from '../../platform/haptics/haptics'
import { spacing } from '../../theme/mobile-theme'
import { useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type {
  WorkspaceListItem,
  Worktree,
  WorktreeRowView
} from '../workspace-list/workspace-list-types'
import type { WorktreeCardDetails } from '../../../../src/shared/worktree/row-display/card-properties'
import { isRemoteExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import type { AgentActivityDisplayMode } from '../../../../src/shared/ui-chrome/ui-chrome-types'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import type { WorktreeStatus } from '../../../../src/shared/worktree/row-display/worktree-status-rollup'
import type { AgentRowHighlightTone } from '../../../../src/shared/agent-row-dot-state'
import { summarizeMobileAgentHighlights } from '../agent-lineage/agent-highlight-summary'
import { areStructurallyEqual } from '../catalog/structural-equality'
import { buildAgentRowLineageTree } from '../agent-lineage/agent-row-lineage'
import { useMobileWorktreeAgentExpansionState } from '../agent-lineage/mobile-worktree-agent-expansion'
import { WorktreeAgentCollapseToggle } from '../agent-lineage/presentation/WorktreeAgentCollapseToggle'
import { projectGroupRowIndent } from '../project-sections/project-group-indent'
import { getWorktreeRowIdentity } from './worktree-host-row-identity'
import { getWorktreeMetaGlyphPresence } from './worktree-meta-glyph-presence'
import { MobileBotHomeRow } from '../../bots/MobileBotHomeRow'
import { MobileBotWorkerLine } from '../../bots/MobileBotChatRows'
import { botWorkspaceLineAgent } from '../../../../src/shared/bots/bot-sidebar-workspaces'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { BotLineAgentLogos } from './BotLineAgentLogos'
import { agentDotState } from '../agent-lineage/agent-row-display'
import { useNow } from '../../hooks/use-now'
import { BotLineAgentMore } from './BotLineAgentMore'
import { AgentSpinner } from '../../agents/presentation/AgentSpinner'
import { HostContextPill } from './HostContextPill'
import { HostKindIcon } from '../../components/icons/HostKindIcon'
import { MobileRepoIcon } from '../../components/icons/MobileRepoIcon'
import { WorktreeAgentList } from '../agent-lineage/presentation/WorktreeAgentList'
import { WorktreeMetaGlyphs, prStateColor } from './WorktreeMetaGlyphs'
import { worktreeListRowStylesSheet } from './worktree-list-row-styles'
import { PrStateIcon } from '../../source-control/review/status/PrStateIcon'
import { WorktreeUnsavedName } from './WorktreeUnsavedName'
import { SwipeRowActions } from '../../components/list/SwipeRowActions'

type Props = {
  item: Worktree
  view: WorktreeRowView
  isReadOnly: boolean
  repoColor: string
  repoIcon?: MobileRenderableRepoIcon | null
  // Grouped repo header already identifies project; omit duplicate icon/name on each row.
  hideRepo?: boolean
  /** What the desktop's shared Card layout and properties show, and where identity goes. */
  cardDetails: WorktreeCardDetails
  agentActivityDisplayMode: AgentActivityDisplayMode
  /** Null until a live read says (rows from the phone's store carry no agent state). */
  status: WorktreeStatus | null
  onPress: (item: Worktree) => void
  onAgentPress?: (item: Worktree, paneKey: string) => void
  onAgentLongPress?: (item: Worktree, agent: RuntimeWorktreeAgentRow) => void
  statusLive?: boolean
  onLongPress?: (item: Worktree) => void
  onToggleLineage?: (item: WorkspaceListItem) => void
  /** A bot row's "2 new": opens the bot's new threads. */
  /** A rename the desktop hasn't taken yet; the row keeps its real name and points to this one. */
  unsavedName?: string
  /** The paired computer, for a bot row's usage-limit stops. */
  pairedHostId?: string | null
  /** Swipe right marks it read or unread; absent where that can't be written. */
  onToggleRead?: (item: Worktree) => void
  /** Swipe left pins or unpins it. */
  pinned?: boolean
  onTogglePin?: (item: Worktree) => void
}

const TONE_STYLE_KEYS = {
  attention: ['worktreeRowAttention', 'worktreeRowActiveAttention', 'worktreeRowAttentionPressed'],
  failed: ['worktreeRowFailed', 'worktreeRowActiveFailed', 'worktreeRowFailedPressed'],
  unread: ['worktreeRowUnread', 'worktreeRowActiveUnread', 'worktreeRowUnreadPressed']
} as const

function WorktreeListRowComponent(props: Props) {
  const { item, view, isReadOnly, cardDetails } = props
  const colors = useMobileColors()
  const styles = useThemedStyles(worktreeListRowStylesSheet)
  const t = useMobileTranslation()
  const { agentsCollapsed, compactRootListExpanded, toggleAgentsCollapsed, toggleCompactRootList } =
    useMobileWorktreeAgentExpansionState(getWorktreeRowIdentity(item))
  // Only a bot's worker line reads the clock here; other rows leave ticking to their agent list.
  const now = useNow(30_000, Boolean(view.botWorkspace))
  // A bot worker line shows its own agents' state.
  const status = view.botFacts?.status ?? props.status
  const isFolderWorkspace = item.workspaceKind === 'folder-workspace'
  const folderLabel = t('components.worktreeListRow.folder', 'Folder')
  const metaText =
    view.botFacts?.statusLine ??
    (isFolderWorkspace
      ? item.comment?.trim() || item.path || folderLabel
      : item.branch.replace(/^refs\/heads\//, ''))
  const lineageDepth = Math.max(0, view.lineageDepth ?? 0)
  const indent = projectGroupRowIndent(item, view) + lineageDepth * 18
  const count = view.lineageChildCount ?? 0
  const shouldHideRepo = (props.hideRepo ?? false) && !view.showProjectName
  const showRepoChip = cardDetails.repoInTitle && !shouldHideRepo && !isFolderWorkspace
  const showRepoInMetaRow = !cardDetails.repoInTitle && !shouldHideRepo
  const hostId = view.hostContextHostId ?? item.hostId
  const prState = item.linkedPR?.state ?? ''
  const prColor = prStateColor(prState, colors)
  const hostLabel =
    [view.hostContextLabel, view.hostContextHealthLabel].filter(Boolean).join(', ') ||
    t('components.worktreeListRow.remoteHost', 'Remote host')
  // Why: the desktop's compact card keeps an icon-only glyph for remote projects after the host badge goes.
  const showHostGlyph = !cardDetails.metaRow && isRemoteExecutionHostId(hostId)
  // A bot's worker line names its computer only when it isn't the bot's (the Bots list sets that).
  const showHostBadge = view.botWorkspace
    ? Boolean(view.hostContextLabel)
    : cardDetails.host && Boolean(view.hostContextLabel || view.hostContextHealthLabel)
  // A bot's worker line has no agent list, so one logo says who works there, as on the desktop.
  const lineAgent = view.botWorkspace
    ? botWorkspaceLineAgent(
        (item.agents ?? []).map((a) => ({
          agentType: a.agentType,
          subagent: false,
          state: agentDotState(a, now)
        }))
      )
    : null
  // Why: like the desktop, skip a blank meta lane when every part of it is off.
  const showMetaRow =
    cardDetails.metaRow &&
    (lineageDepth > 0 || showHostBadge || showRepoInMetaRow || cardDetails.identity)
  // Agent rows take their own taps, so they share the card's long-press menu.
  const openActions = props.onLongPress
    ? () => (triggerMediumImpact(), props.onLongPress!(item))
    : undefined

  const inlineAgents =
    !view.botWorkspace && cardDetails.inlineAgents && item.agents?.length ? item.agents : null
  const inlineAgentRootCount = inlineAgents
    ? ((l) => (l.childrenByParentPaneKey.size > 0 ? l.rootRows.length : inlineAgents.length))(
        buildAgentRowLineageTree(inlineAgents)
      )
    : 0
  const agentHighlights = summarizeMobileAgentHighlights(inlineAgents, now)
  const hasUnread =
    Boolean(item.unread) ||
    agentHighlights.unreadDoneCount > 0 ||
    agentHighlights.unreadFailedCount > 0
  const cardHighlightTone: AgentRowHighlightTone | null =
    agentHighlights.highlightTone ?? (hasUnread ? 'unread' : null)
  const toneKeys = cardHighlightTone ? TONE_STYLE_KEYS[cardHighlightTone] : null
  const bellColor = cardHighlightTone === 'failed' ? colors.statusRed : colors.agentUnread
  const openAgentActions = props.onAgentLongPress
    ? (agent: RuntimeWorktreeAgentRow) => (
        triggerMediumImpact(),
        props.onAgentLongPress!(item, agent)
      )
    : openActions

  if (view.botChatLine) {
    return (
      <MobileBotWorkerLine
        {...{ item, view, status, isReadOnly }}
        facts={view.botChatLine}
        onPress={props.onPress}
        onLongPress={props.onLongPress}
      />
    )
  }

  if (view.botFacts) {
    const chat = view.botFacts.line.chatSessionId
    return (
      <MobileBotHomeRow
        {...{ item, view, isReadOnly }}
        pairedHostId={props.pairedHostId ?? null}
        // The bot opens on its Home Chat, which no row under it lists.
        onPress={() =>
          chat && props.onAgentPress
            ? props.onAgentPress(item, chatPaneKey(chat))
            : props.onPress(item)
        }
        onLongPress={openActions}
        onToggle={
          props.onToggleLineage ? () => props.onToggleLineage!({ row: item, view }) : undefined
        }
      />
    )
  }

  const pinned = props.pinned ?? false
  const pinLabel = pinned
    ? t('hostScreen.hostScreenOverlays.unpin', 'Unpin')
    : t('hostScreen.hostScreenOverlays.pin', 'Pin')
  const pressedRowStyle = item.isActive
    ? styles.worktreeRowActivePressed
    : toneKeys
      ? styles[toneKeys[2]]
      : styles.worktreeRowPressed
  const LineageIcon = view.lineageCollapsed ? ChevronRight : ChevronDown

  return (
    <SwipeRowActions
      enabled={!isReadOnly}
      leading={
        props.onToggleRead
          ? {
              label: item.unread
                ? t('agents.swipe.read', 'Read')
                : t('agents.swipe.unread', 'Unread'),
              accessibilityLabel: item.unread
                ? t('hostScreen.hostScreenOverlays.markRead', 'Mark as read')
                : t('hostScreen.hostScreenOverlays.markUnread', 'Mark as unread'),
              icon: item.unread ? Eye : EyeOff,
              background: colors.accentBlue,
              foreground: colors.onAccent,
              onPress: () => props.onToggleRead!(item)
            }
          : undefined
      }
      trailing={
        props.onTogglePin
          ? {
              label: pinLabel,
              accessibilityLabel: pinLabel,
              icon: pinned ? PinOff : Pin,
              background: colors.textMuted,
              foreground: colors.onAccent,
              onPress: () => props.onTogglePin!(item)
            }
          : undefined
      }
    >
      {(guardPress, guardDragRelease) => (
        <Pressable
          style={({ pressed }) => [
            styles.worktreeRow,
            indent > 0 && { paddingLeft: spacing.lg + indent },
            !item.isActive && toneKeys && styles[toneKeys[0]],
            item.isActive && styles.worktreeRowActive,
            item.isActive && toneKeys && styles[toneKeys[1]],
            view.dimmed && styles.worktreeRowDimmed,
            pressed && pressedRowStyle
          ]}
          disabled={isReadOnly}
          onPress={guardPress(() => props.onPress(item))}
          onLongPress={openActions}
          delayLongPress={400}
        >
          <View style={styles.indicatorCol}>
            <AgentSpinner status={status} workingMode={item.workingMode} unread={hasUnread} />
            {cardHighlightTone === 'unread' || cardHighlightTone === 'failed' ? (
              <Bell size={10} color={bellColor} fill={bellColor} style={styles.unreadBell} />
            ) : null}
          </View>

          <View style={styles.worktreeMain}>
            <View style={styles.worktreeNameRow}>
              {showHostGlyph && (
                <View accessibilityLabel={hostLabel}>
                  <HostKindIcon hostId={hostId} size={11} />
                </View>
              )}
              {showRepoChip && (
                <View
                  style={styles.repoChip}
                  accessibilityLabel={t('components.worktreeListRow.project', 'Project {{repo}}', {
                    repo: item.repo
                  })}
                >
                  <MobileRepoIcon repoIcon={props.repoIcon} size={11} color={props.repoColor} />
                </View>
              )}
              {lineAgent ? (
                <BotLineAgentLogos
                  agent={lineAgent}
                  ringColor={item.isActive ? colors.bgPanel : colors.bgBase}
                />
              ) : null}
              {lineAgent && lineAgent.others > 0 ? (
                <BotLineAgentMore others={lineAgent.others} needsYou={lineAgent.othersNeedYou} />
              ) : null}
              <Text
                style={[
                  styles.worktreeName,
                  cardHighlightTone !== null && styles.worktreeNameUnread,
                  isReadOnly && styles.textReadOnly
                ]}
                numberOfLines={1}
              >
                {item.displayName || item.repo}
              </Text>
              {/* A bot's worker line has no room for PR marks; the desktop drops them there too. */}
              {!view.botWorkspace && cardDetails.pr && item.linkedPR && (
                <View style={styles.prBadge}>
                  <PrStateIcon state={prState} size={10} color={prColor} />
                  <Text style={[styles.prNumber, { color: prColor }]}>#{item.linkedPR.number}</Text>
                </View>
              )}
              {isFolderWorkspace && !view.botFacts && (
                <View style={styles.folderBadge}>
                  <Text style={styles.folderBadgeText}>{folderLabel}</Text>
                </View>
              )}
              <WorktreeMetaGlyphs
                presence={{
                  ...getWorktreeMetaGlyphPresence(item, cardDetails),
                  ...(view.botWorkspace ? { gitLabMR: false } : {})
                }}
              />
              {inlineAgentRootCount > 0 || item.liveTerminalCount > 0 ? (
                <View style={styles.titleTrailing}>
                  {inlineAgentRootCount > 0 ? (
                    <WorktreeAgentCollapseToggle
                      rootCount={inlineAgentRootCount}
                      unreadCount={agentHighlights.unreadDoneCount}
                      attentionCount={agentHighlights.attentionCount}
                      failedCount={agentHighlights.unreadFailedCount}
                      collapsed={agentsCollapsed}
                      onToggle={guardDragRelease(toggleAgentsCollapsed)}
                    />
                  ) : null}
                  {item.liveTerminalCount > 0 ? (
                    <Text style={styles.terminalCount}>{item.liveTerminalCount}</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
            {showMetaRow && (
              <View style={styles.worktreeMetaRow}>
                {lineageDepth > 0 && !view.botWorkspace && (
                  <View style={styles.childBadge}>
                    <GitBranch size={10} color={colors.textMuted} />
                    <Text style={styles.childBadgeText}>
                      {t('components.worktreeListRow.child', 'Child')}
                    </Text>
                  </View>
                )}
                {showHostBadge ? (
                  <HostContextPill
                    hostId={hostId}
                    label={view.hostContextLabel}
                    healthLabel={view.hostContextHealthLabel}
                  />
                ) : null}
                {/* Show repo identity only outside grouping/title-chip cases; Folder fallback matches desktop. */}
                {showRepoInMetaRow && (
                  <>
                    <MobileRepoIcon repoIcon={props.repoIcon} size={11} color={props.repoColor} />
                    <Text style={styles.repoName} numberOfLines={1}>
                      {item.repo}
                    </Text>
                  </>
                )}
                {cardDetails.identity && (
                  <Text style={styles.branchName} numberOfLines={1}>
                    {metaText}
                  </Text>
                )}
              </View>
            )}
            {props.unsavedName ? <WorktreeUnsavedName name={props.unsavedName} /> : null}
            {/* Match desktop agent activity only; plain terminal shell-output tails stay hidden. */}
            {inlineAgents && !agentsCollapsed ? (
              <WorktreeAgentList
                {...{ isReadOnly }}
                statusLive={props.statusLive}
                agents={inlineAgents}
                unvisited={item.unread}
                onAgentPress={
                  props.onAgentPress
                    ? (paneKey) => guardPress(() => props.onAgentPress!(item, paneKey))()
                    : undefined
                }
                onAgentLongPress={openAgentActions}
                fullList={props.agentActivityDisplayMode === 'full'}
                compactExpanded={compactRootListExpanded}
                onToggleCompact={toggleCompactRootList}
              />
            ) : null}
            {count > 0 && props.onToggleLineage ? (
              <Pressable
                style={({ pressed }) => [
                  styles.lineageToggle,
                  pressed && styles.lineageTogglePressed
                ]}
                hitSlop={LINEAGE_TOGGLE_HIT_SLOP}
                onPress={(event) => {
                  event.stopPropagation()
                  guardDragRelease(() => props.onToggleLineage!({ row: item, view }))()
                }}
              >
                <LineageIcon size={12} color={colors.textSecondary} />
                <GitBranch size={12} color={colors.textSecondary} />
                <Text style={styles.lineageToggleText}>
                  {count === 1
                    ? t('components.worktreeListRow.children_one', '{{count}} child', { count })
                    : t('components.worktreeListRow.children_other', '{{count}} children', {
                        count
                      })}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Pressable>
      )}
    </SwipeRowActions>
  )
}

export const WorktreeListRow = memo(WorktreeListRowComponent, areStructurallyEqual)

// Grows the 20 pt pill to a 44 pt target without pushing the row apart.
const LINEAGE_TOGGLE_HIT_SLOP = { top: 12, bottom: 12, left: 8, right: 8 } as const
