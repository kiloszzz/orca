import { Bell, ChevronDown, ChevronRight } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { AgentRowHighlightTone } from '../../../../../src/shared/agent-row-dot-state'
import type { RuntimeWorktreeAgentRow } from '../../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { radii, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { agentDotState } from '../agent-row-display'
import { listedAgentVerdict } from '../../../agents/agent-list-rows'
import { AgentStateDot } from '../../../agents/presentation/AgentStateDot'
import { MobileAgentIcon } from '../../../components/icons/MobileAgentIcon'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'

const MAX_VISIBLE_AGENTS = 3

type Props = {
  agents: RuntimeWorktreeAgentRow[]
  expanded: boolean
  unread: boolean
  unreadCount?: number
  attentionCount?: number
  failedCount?: number
  now: number
  onToggle: () => void
}

export function WorktreeAgentSummary({
  agents,
  expanded,
  unread,
  unreadCount = 0,
  attentionCount = 0,
  failedCount = 0,
  now,
  onToggle
}: Props) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const visibleAgents = agents.slice(0, MAX_VISIBLE_AGENTS)
  const hiddenCount = agents.length - visibleAgents.length
  const subject = `${agents.length} agents`
  const highlightTone: AgentRowHighlightTone | null =
    attentionCount > 0
      ? 'attention'
      : failedCount > 0
        ? 'failed'
        : unread || unreadCount > 0
          ? 'unread'
          : null
  const badgeLabel =
    highlightTone === 'attention'
      ? attentionCount === 1
        ? t('components.hostCard.needsYou_one', '{{count}} needs you', { count: attentionCount })
        : t('components.hostCard.needsYou_other', '{{count}} need you', { count: attentionCount })
      : highlightTone === 'failed'
        ? `${failedCount} ${t('worktree.agentRowDisplay.failed', 'Failed')}`
        : unreadCount > 0
          ? `${unreadCount} ${t('agents.list.unread', 'Unread')}`
          : t('agents.list.unread', 'Unread')
  const summaryToneStyle =
    highlightTone === 'attention'
      ? styles.summaryAttention
      : highlightTone === 'failed'
        ? styles.summaryFailed
        : highlightTone === 'unread'
          ? styles.summaryUnread
          : undefined
  const pillStyle =
    highlightTone === 'attention'
      ? styles.attentionPill
      : highlightTone === 'failed'
        ? styles.failedPill
        : styles.unreadPill
  const pillTextStyle =
    highlightTone === 'attention'
      ? styles.attentionPillText
      : highlightTone === 'failed'
        ? styles.failedPillText
        : styles.unreadPillText
  const showPill =
    highlightTone === 'attention' ||
    highlightTone === 'failed' ||
    (highlightTone === 'unread' && unreadCount > 0)

  return (
    <Pressable
      style={({ pressed }) => [
        styles.summary,
        !expanded && styles.summaryCollapsed,
        !expanded && summaryToneStyle,
        pressed && styles.summaryPressed
      ]}
      accessibilityRole="button"
      accessibilityLabel={[
        `${expanded ? 'Collapse' : 'Expand'} ${subject}`,
        highlightTone ? badgeLabel : null
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityState={{ expanded }}
      onPress={(event) => {
        event.stopPropagation()
        onToggle()
      }}
    >
      {expanded ? (
        <Text style={styles.expandedLabel}>{subject}</Text>
      ) : (
        <View style={styles.agentIcons}>
          {visibleAgents.map((agent) => (
            <View key={agent.paneKey} style={styles.agentStatus}>
              <AgentStateDot
                state={agentDotState(agent, now)}
                unread={listedAgentVerdict(agent)?.unread === true}
              />
              {agent.agentType ? <MobileAgentIcon agentId={agent.agentType} size={13} /> : null}
            </View>
          ))}
          {hiddenCount > 0 ? <Text style={styles.hiddenCount}>+{hiddenCount}</Text> : null}
        </View>
      )}
      {highlightTone ? (
        <View style={styles.unreadIndicator}>
          {showPill ? (
            <View style={pillStyle}>
              <Text style={pillTextStyle}>{badgeLabel}</Text>
            </View>
          ) : null}
          {highlightTone !== 'attention' ? (
            <Bell
              size={12}
              color={highlightTone === 'failed' ? colors.statusRed : colors.agentUnread}
              fill={highlightTone === 'failed' ? colors.statusRed : colors.agentUnread}
              accessibilityLabel={badgeLabel}
            />
          ) : null}
        </View>
      ) : null}
      {expanded ? (
        <ChevronDown size={12} color={colors.textMuted} />
      ) : (
        <ChevronRight size={12} color={colors.textMuted} />
      )}
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  summary: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.control
  },
  summaryCollapsed: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  summaryUnread: {
    borderColor: colors.agentUnreadRing,
    backgroundColor: colors.agentUnreadCardSurface
  },
  summaryAttention: {
    borderColor: colors.agentQuestionRing,
    backgroundColor: colors.agentQuestionCardSurface
  },
  summaryFailed: {
    borderColor: colors.agentFailedRing,
    backgroundColor: colors.agentFailedCardSurface
  },
  summaryPressed: {
    opacity: 0.72
  },
  expandedLabel: {
    flex: 1,
    paddingLeft: spacing.xs,
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted
  },
  agentIcons: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs
  },
  agentStatus: {
    height: 19,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.bgPanel
  },
  hiddenCount: {
    fontSize: 10,
    color: colors.textMuted
  },
  unreadIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs
  },
  unreadPill: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
    backgroundColor: colors.agentUnreadPillSurface
  },
  attentionPill: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
    backgroundColor: colors.agentQuestionPillSurface
  },
  failedPill: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
    backgroundColor: colors.agentFailedPillSurface
  },
  unreadPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.agentUnreadText,
    fontVariant: ['tabular-nums']
  },
  attentionPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.agentQuestionText,
    fontVariant: ['tabular-nums']
  },
  failedPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.statusRed,
    fontVariant: ['tabular-nums']
  }
}))
