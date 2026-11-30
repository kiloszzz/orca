import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle
} from 'react-native'
import { triggerSelection } from '../../../../platform/haptics/haptics'
import { feedback } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

const HOLD_DURATION_MS = 900

/** Press-and-hold guard for high-risk shell approval actions, preventing accidental single taps. */
export function MobileDestructiveHoldButton({
  label,
  pending,
  disabled,
  onConfirm,
  style,
  labelStyle
}: {
  label: string
  pending: boolean
  disabled: boolean
  onConfirm: () => void
  style?: StyleProp<ViewStyle>
  labelStyle?: StyleProp<TextStyle>
}): React.JSX.Element {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const progress = useRef(new Animated.Value(0)).current
  const animRef = useRef<Animated.CompositeAnimation | null>(null)
  const completedRef = useRef(false)
  const [holding, setHolding] = useState(false)
  const off = disabled || pending

  useEffect(
    () => () => {
      animRef.current?.stop()
    },
    []
  )

  const cancelHold = (): void => {
    animRef.current?.stop()
    animRef.current = null
    setHolding(false)
    if (!completedRef.current) {
      Animated.timing(progress, {
        toValue: 0,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false
      }).start()
    }
  }

  const startHold = (): void => {
    if (off) {
      return
    }
    completedRef.current = false
    setHolding(true)
    animRef.current?.stop()
    progress.setValue(0)
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: false
    })
    animRef.current = anim
    anim.start(({ finished }) => {
      if (finished) {
        completedRef.current = true
        setHolding(false)
        triggerSelection()
        onConfirm()
      }
    })
  }

  const fillWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%']
  })

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: pending }}
      aria-busy={pending}
      disabled={off}
      onPressIn={startHold}
      onPressOut={cancelHold}
      style={[
        style,
        styles.button,
        holding && styles.holding,
        disabled && !pending && styles.disabled
      ]}
    >
      <Animated.View pointerEvents="none" style={[styles.fill, { width: fillWidth }]} />
      <View style={styles.content}>
        <Text style={[labelStyle, styles.label, pending && styles.hidden]} numberOfLines={0}>
          {label}
        </Text>
      </View>
      {pending ? (
        <ActivityIndicator size="small" color={colors.statusRed} style={StyleSheet.absoluteFill} />
      ) : null}
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  button: {
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.diffDeletedBg,
    borderWidth: 1,
    borderColor: colors.statusRed
  },
  holding: {
    opacity: 0.96
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: colors.statusRed,
    opacity: 0.28
  },
  content: {
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  label: {
    color: colors.statusRed
  },
  disabled: {
    opacity: feedback.disabledOpacity
  },
  hidden: {
    opacity: 0
  }
}))
