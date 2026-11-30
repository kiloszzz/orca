import { useEffect, useRef } from 'react'
import { Animated, Easing, View } from 'react-native'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

const DOT_DELAYS_MS = [0, 180, 360] as const

function BreathingDot({
  delayMs,
  animated,
  color
}: {
  delayMs: number
  animated: boolean
  color: string
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const progress = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!animated) {
      progress.setValue(0.4)
      return undefined
    }
    let loop: Animated.CompositeAnimation | null = null
    const startTimer = setTimeout(() => {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: 1,
            duration: 540,
            easing: Easing.inOut(Easing.ease),
            isInteraction: false,
            useNativeDriver: true
          }),
          Animated.timing(progress, {
            toValue: 0,
            duration: 660,
            easing: Easing.inOut(Easing.ease),
            isInteraction: false,
            useNativeDriver: true
          })
        ])
      )
      loop.start()
    }, delayMs)
    return () => {
      clearTimeout(startTimer)
      loop?.stop()
    }
  }, [animated, delayMs, progress])

  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0.32, 1] })
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.76, 1.18] })

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.dot, { backgroundColor: color, opacity, transform: [{ scale }] }]}
    />
  )
}

/** Three subtle staggered breathing dots matching desktop's working indicator. */
export function MobileThinkingDots({
  animated = true,
  color
}: {
  animated?: boolean
  color?: string
}): React.JSX.Element {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const dotColor = color ?? colors.textMuted
  return (
    <View style={styles.row} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      {DOT_DELAYS_MS.map((delayMs) => (
        <BreathingDot key={delayMs} delayMs={delayMs} animated={animated} color={dotColor} />
      ))}
    </View>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5
  },
  dot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2
  }
}))
