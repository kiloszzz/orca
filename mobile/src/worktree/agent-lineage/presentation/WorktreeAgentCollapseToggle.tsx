import { useEffect, useRef } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { Animated, Easing, Pressable, Text } from 'react-native'
import type { AgentRowHighlightTone } from '../../../../../src/shared/agent-row-dot-state'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { feedback, radii, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'

const TOGGLE_HIT_SLOP = { top: 10, bottom: 10, left: 8, right: 8 } as const

type Props = {
  rootCount: number
  unreadCount: number
  attentionCount?: number
  failedCount?: number
  collapsed: boolean
  onToggle: () => void
}

/** Per-workspace collapse toggle pill keeping agent count and attention/unread status visible while collapsed. */
export function WorktreeAgentCollapseToggle({
  rootCount,
  unreadCount,
  attentionCount = 0,
  failedCount = 0,
  collapsed,
  onToggle
}: Props) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()

  const pillScale = useRef(new Animated.Value(1)).current
  const textSlide = useRef(new Animated.Value(0)).current
  const highlightTotal = attentionCount + failedCount + unreadCount
  const prevHighlightRef = useRef(highlightTotal)
  const prevPillRef = useRef<string | null>(null)

  const highlightTone: AgentRowHighlightTone | null =
    attentionCount > 0
      ? 'attention'
      : failedCount > 0
        ? 'failed'
        : unreadCount > 0
          ? 'unread'
          : null
  const hasHighlight = highlightTone !== null
  const statusLabel =
    highlightTone === 'attention'
      ? attentionCount === 1
        ? t('components.hostCard.needsYou_one', '{{count}} needs you', { count: attentionCount })
        : t('components.hostCard.needsYou_other', '{{count}} need you', { count: attentionCount })
      : highlightTone === 'failed'
        ? `${failedCount} ${t('worktree.agentRowDisplay.failed', 'Failed')}`
        : highlightTone === 'unread'
          ? `${unreadCount} ${t('agents.list.unread', 'Unread')}`
          : ''
  const pillText = collapsed
    ? hasHighlight
      ? `${statusLabel} · ${rootCount}`
      : String(rootCount)
    : hasHighlight
      ? statusLabel
      : String(rootCount)

  useEffect(() => {
    const increased = highlightTotal > prevHighlightRef.current
    prevHighlightRef.current = highlightTotal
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
  }, [highlightTotal, pillScale])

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

  const chevronColor =
    highlightTone === 'attention'
      ? colors.agentQuestionText
      : highlightTone === 'failed'
        ? colors.statusRed
        : highlightTone === 'unread'
          ? colors.agentUnreadText
          : colors.textMuted
  const pillStyle =
    highlightTone === 'attention'
      ? styles.pillAttention
      : highlightTone === 'failed'
        ? styles.pillFailed
        : highlightTone === 'unread'
          ? styles.pillUnread
          : styles.pillNeutral
  const pillTextStyle =
    highlightTone === 'attention'
      ? styles.pillTextAttention
      : highlightTone === 'failed'
        ? styles.pillTextFailed
        : highlightTone === 'unread'
          ? styles.pillTextUnread
          : styles.pillTextNeutral

  return (
    <Pressable
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      hitSlop={TOGGLE_HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={[
        `${collapsed ? 'Expand' : 'Collapse'} ${rootCount} agents`,
        hasHighlight ? statusLabel : null
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={(event) => {
        event.stopPropagation()
        onToggle()
      }}
    >
      <Animated.View style={[styles.pill, pillStyle, { transform: [{ scale: pillScale }] }]}>
        <Animated.View style={{ transform: [{ translateY: textSlide }] }}>
          <Text style={[styles.pillText, pillTextStyle]} numberOfLines={1}>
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

const stylesSheet = themedStyleSheet((colors) => ({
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
  pillAttention: {
    backgroundColor: colors.agentQuestionPillSurface
  },
  pillFailed: {
    backgroundColor: colors.agentFailedPillSurface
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
  },
  pillTextAttention: {
    color: colors.agentQuestionText
  },
  pillTextFailed: {
    color: colors.statusRed
  }
}))
