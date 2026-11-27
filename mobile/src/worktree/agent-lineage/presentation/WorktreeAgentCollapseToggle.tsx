import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { colors, feedback, radii, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../theme/themed-styles'
import { useMobileColorScheme } from '../../../theme/use-mobile-color-scheme'

const TOGGLE_HIT_SLOP = { top: 10, bottom: 10, left: 8, right: 8 } as const

type Props = {
  rootCount: number
  unreadCount: number
  collapsed: boolean
  onToggle: () => void
}

/** Per-workspace collapse toggle pill keeping agent count and unread count visible while collapsed. */
export function WorktreeAgentCollapseToggle({
  rootCount,
  unreadCount,
  collapsed,
  onToggle
}: Props) {
  useMobileColorScheme()
  const t = useMobileTranslation()

  if (rootCount <= 0) {
    return null
  }

  const hasUnread = unreadCount > 0
  const unreadLabel = `${unreadCount} ${t('agents.list.unread', 'Unread')}`
  const pillText = collapsed
    ? hasUnread
      ? `${unreadLabel} · ${rootCount}`
      : String(rootCount)
    : hasUnread
      ? unreadLabel
      : String(rootCount)
  const chevronColor = hasUnread ? colors.agentUnreadText : colors.textMuted

  return (
    <Pressable
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      hitSlop={TOGGLE_HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={[
        `${collapsed ? 'Expand' : 'Collapse'} ${rootCount} agents`,
        hasUnread ? unreadLabel : null
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={(event) => {
        event.stopPropagation()
        onToggle()
      }}
    >
      <View style={[styles.pill, hasUnread ? styles.pillUnread : styles.pillNeutral]}>
        <Text
          style={[styles.pillText, hasUnread ? styles.pillTextUnread : styles.pillTextNeutral]}
          numberOfLines={1}
        >
          {pillText}
        </Text>
      </View>
      {collapsed ? (
        <ChevronRight size={12} color={chevronColor} />
      ) : (
        <ChevronDown size={12} color={chevronColor} />
      )}
    </Pressable>
  )
}

const styles = themedStyleSheet(() => ({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 2,
    paddingVertical: 1,
    borderRadius: radii.mark
  },
  buttonPressed: {
    opacity: feedback.pressedOpacity
  },
  pill: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2
  },
  pillNeutral: {
    backgroundColor: colors.bgRaised
  },
  pillUnread: {
    backgroundColor: colors.agentUnreadPillSurface
  },
  pillText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  pillTextNeutral: {
    color: colors.textMuted
  },
  pillTextUnread: {
    color: colors.agentUnreadText
  }
}))
