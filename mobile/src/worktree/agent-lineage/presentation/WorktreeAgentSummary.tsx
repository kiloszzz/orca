import { Bell, ChevronDown, ChevronRight } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import type { RuntimeWorktreeAgentRow } from '../../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { colors, radii, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../theme/themed-styles'
import { useMobileColorScheme } from '../../../theme/use-mobile-color-scheme'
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
  now: number
  onToggle: () => void
}

export function WorktreeAgentSummary({
  agents,
  expanded,
  unread,
  unreadCount = 0,
  now,
  onToggle
}: Props) {
  useMobileColorScheme()
  const t = useMobileTranslation()
  const visibleAgents = agents.slice(0, MAX_VISIBLE_AGENTS)
  const hiddenCount = agents.length - visibleAgents.length
  const subject = `${agents.length} agents`
  const unreadLabel =
    unreadCount > 0
      ? `${unreadCount} ${t('agents.list.unread', 'Unread')}`
      : t('agents.list.unread', 'Unread')

  return (
    <Pressable
      style={({ pressed }) => [
        styles.summary,
        !expanded && styles.summaryCollapsed,
        !expanded && unread && styles.summaryUnread,
        pressed && styles.summaryPressed
      ]}
      accessibilityRole="button"
      accessibilityLabel={[
        `${expanded ? 'Collapse' : 'Expand'} ${subject}`,
        unread ? unreadLabel : null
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
      {unread ? (
        <View style={styles.unreadIndicator}>
          {unreadCount > 0 ? (
            <View style={styles.unreadPill}>
              <Text style={styles.unreadPillText}>{unreadLabel}</Text>
            </View>
          ) : null}
          <Bell
            size={12}
            color={colors.agentUnread}
            fill={colors.agentUnread}
            accessibilityLabel={unreadLabel}
          />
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

const styles = themedStyleSheet(() => ({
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
  unreadPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.agentUnreadText,
    fontVariant: ['tabular-nums']
  }
}))
