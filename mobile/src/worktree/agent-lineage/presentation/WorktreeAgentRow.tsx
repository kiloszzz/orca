import { agentNoUpdateLabel } from '../../../../../src/shared/agent-status/presentation/agent-row-decay-state'
import { resolveAgentRowHighlightTone } from '../../../../../src/shared/agent-row-dot-state'
import { MobileForkMarkedName } from '../../../session/fork/MobileForkMarkedName'
import { mobileForkAccessibleName } from '../../../session/fork/mobile-fork-marked-name'
import { memo, type ReactNode } from 'react'
import { Bell } from 'lucide-react-native'
import { listedAgentVerdict } from '../../../agents/agent-list-rows'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { Pressable, Text, View } from 'react-native'
import type { RuntimeWorktreeAgentRow } from '../../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { withoutNativeChatVisualDirectiveLines } from '../../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import { radii, spacing, pressedStyle } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import {
  agentDisplayForkedLead,
  agentDisplayLabel,
  agentDotState,
  agentRowTimeAt,
  formatTimeAgo
} from '../agent-row-display'
import { AgentStateDot } from '../../../agents/presentation/AgentStateDot'
import { MobileAgentIcon } from '../../../components/icons/MobileAgentIcon'
import type { AgentChildRowModel } from '../../../../../src/shared/agent-status/presentation/agent-child-row-model'
import { mobileAgentChildRowText } from '../mobile-agent-child-row-text'

export const AGENT_ROW_INDENT_PER_DEPTH = 14

type Props = {
  agent: RuntimeWorktreeAgentRow
  depth: number
  now: number
  // Use workspace’s unvisited signal for agent bold/foreground too, matching desktop.
  unvisited: boolean
  childRow?: AgentChildRowModel
  isReadOnly?: boolean
  onPress?: (paneKey: string) => void
  onLongPress?: (agent: RuntimeWorktreeAgentRow) => void
  trailing?: ReactNode
}

// Match compact desktop DashboardAgentRow: state→identity→message/prompt→age.
function WorktreeAgentRowComponent({
  agent,
  depth,
  now,
  unvisited,
  childRow,
  isReadOnly,
  onPress,
  onLongPress,
  trailing
}: Props) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const dotState = childRow?.displayState ?? agentDotState(agent, now)
  // Visuals render only in transcript; row keeps surrounding prose and treats visual-only reply as empty.
  const reply = agent.lastAssistantMessage
  const label = agentDisplayLabel(
    reply
      ? { ...agent, lastAssistantMessage: withoutNativeChatVisualDirectiveLines(reply) }
      : agent,
    now,
    t
  )
  const forkedLead = agentDisplayForkedLead(agent, label)
  const childText = childRow ? mobileAgentChildRowText(childRow, now, t) : null
  const timeAt = childRow ? childRow.firstObservedAt : agentRowTimeAt(agent)
  // Like desktop, a silent row reports how long since its last update, not when its turn began.
  const ts =
    childRow && timeAt <= 0
      ? ''
      : !childRow && dotState === 'unverifiable'
        ? agentNoUpdateLabel(agent, now)
        : formatTimeAgo(timeAt, now, t)

  const agentUnread = !childRow && listedAgentVerdict(agent)?.unread === true
  const highlightTone = childRow ? null : resolveAgentRowHighlightTone(dotState, agentUnread)
  const hasHostVerdict = !childRow && agent.activity !== undefined
  const emphasizeLabel = highlightTone !== null || (!hasHostVerdict && unvisited)
  const rowHighlightStyle =
    highlightTone === 'attention'
      ? styles.rowAttention
      : highlightTone === 'failed'
        ? styles.rowFailed
        : highlightTone === 'unread'
          ? styles.rowUnread
          : undefined
  const timeHighlightStyle =
    highlightTone === 'attention'
      ? styles.timeAttention
      : highlightTone === 'failed'
        ? styles.timeFailed
        : highlightTone === 'unread'
          ? styles.timeUnread
          : undefined

  const content = (
    <View
      style={[
        styles.row,
        rowHighlightStyle,
        { paddingLeft: depth * AGENT_ROW_INDENT_PER_DEPTH + (highlightTone !== null ? 6 : 0) }
      ]}
    >
      <AgentStateDot state={dotState} unread={agentUnread} />
      {/* Use desktop-style agent identity logo instead of two-letter code. */}
      {!childRow && agent.agentType ? (
        <MobileAgentIcon agentId={agent.agentType} size={13} />
      ) : null}
      <Text
        style={[styles.label, emphasizeLabel && styles.labelUnvisited]}
        numberOfLines={1}
        accessibilityLabel={
          !childText && forkedLead
            ? `${mobileForkAccessibleName(forkedLead.name, t)}${forkedLead.rest}`
            : undefined
        }
      >
        {childText ? (
          <>
            {childText.lead}
            {childText.trail ? ` · ${childText.trail}` : ''}
          </>
        ) : forkedLead ? (
          <>
            <MobileForkMarkedName name={forkedLead.name} />
            {forkedLead.rest}
          </>
        ) : (
          label
        )}
      </Text>
      {highlightTone === 'unread' || highlightTone === 'failed' ? (
        <Bell
          size={12}
          color={highlightTone === 'failed' ? colors.statusRed : colors.agentUnread}
          fill={highlightTone === 'failed' ? colors.statusRed : colors.agentUnread}
          accessibilityLabel={t('agents.list.unread', 'Unread')}
        />
      ) : null}
      {trailing}
      <Text style={[styles.time, timeHighlightStyle]}>{ts}</Text>
    </View>
  )
  return onPress ? (
    <Pressable
      style={({ pressed }) => pressed && pressedStyle}
      disabled={isReadOnly}
      accessibilityRole="button"
      onPress={(event) => {
        event.stopPropagation()
        onPress(agent.paneKey)
      }}
      onLongPress={onLongPress ? () => onLongPress(agent) : undefined}
      delayLongPress={400}
    >
      {content}
    </Pressable>
  ) : (
    content
  )
}

export const WorktreeAgentRow = memo(WorktreeAgentRowComponent)

const stylesSheet = themedStyleSheet((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 3
  },
  rowUnread: {
    backgroundColor: colors.agentUnreadSurface,
    borderLeftWidth: 2.5,
    borderLeftColor: colors.agentUnread,
    borderRadius: radii.mark,
    paddingVertical: 3,
    paddingRight: spacing.xs
  },
  rowAttention: {
    backgroundColor: colors.agentQuestionSurface,
    borderLeftWidth: 2.5,
    borderLeftColor: colors.agentQuestion,
    borderRadius: radii.mark,
    paddingVertical: 3,
    paddingRight: spacing.xs
  },
  rowFailed: {
    backgroundColor: colors.agentFailedSurface,
    borderLeftWidth: 2.5,
    borderLeftColor: colors.statusRed,
    borderRadius: radii.mark,
    paddingVertical: 3,
    paddingRight: spacing.xs
  },
  label: {
    flex: 1,
    fontSize: 11,
    color: colors.textMuted
  },
  labelUnvisited: {
    color: colors.textPrimary,
    fontWeight: '600'
  },
  time: {
    fontSize: 10,
    color: colors.textMuted
  },
  timeUnread: {
    color: colors.agentUnreadText
  },
  timeAttention: {
    color: colors.agentQuestionText
  },
  timeFailed: {
    color: colors.statusRed
  }
}))
