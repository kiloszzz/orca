import { useEffect, useRef } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { Animated, Easing, Pressable, Text } from 'react-native'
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

  const pillScale = useRef(new Animated.Value(1)).current
  const textSlide = useRef(new Animated.Value(0)).current
  const prevUnreadRef = useRef(unreadCount)
  const prevPillRef = useRef<string | null>(null)

  const hasUnread = unreadCount > 0
  const unreadLabel = `${unreadCount} ${t('agents.list.unread', 'Unread')}`
  const pillText = collapsed
    ? hasUnread
      ? `${unreadLabel} · ${rootCount}`
      : String(rootCount)
    : hasUnread
      ? unreadLabel
      : String(rootCount)

  useEffect(() => {
    const increased = unreadCount > prevUnreadRef.current
    prevUnreadRef.current = unreadCount
    if (!increased) {
      return
    }
    Animated.sequence([
      Animated.timing(pillScale, {
        toValue: 1.12,
        duration: 140,
        easing: Easing.out(Easing.back(1.5)),
        useNativeDriver: true
      }),
      Animated.timing(pillScale, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true
      })
    ]).start()
  }, [pillScale, unreadCount])

  useEffect(() => {
    if (prevPillRef.current === null) {
      prevPillRef.current = pillText
      return
    }
    if (prevPillRef.current === pillText) {
      return
    }
    prevPillRef.current = pillText
    textSlide.setValue(6)
    Animated.timing(textSlide, {
      toValue: 0,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    }).start()
  }, [pillText, textSlide])

  if (rootCount <= 0) {
    return null
  }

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
      <Animated.View
        style={[
          styles.pill,
          hasUnread ? styles.pillUnread : styles.pillNeutral,
          { transform: [{ scale: pillScale }] }
        ]}
      >
        <Animated.View style={{ transform: [{ translateY: textSlide }] }}>
          <Text
            style={[styles.pillText, hasUnread ? styles.pillTextUnread : styles.pillTextNeutral]}
            numberOfLines={1}
          >
            {pillText}
          </Text>
        </Animated.View>
      </Animated.View>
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
    overflow: 'hidden',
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
