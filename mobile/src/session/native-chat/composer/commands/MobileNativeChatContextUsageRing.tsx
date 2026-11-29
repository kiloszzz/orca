import {
  StyleSheet,
  Pressable,
  Text,
  View,
  type HostInstance,
  type LayoutChangeEvent
} from 'react-native'
import { memo, useCallback, useRef, useState } from 'react'
import Svg, { Circle } from 'react-native-svg'
import {
  contextUsageRingReadout,
  formatContextTokenCount,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import { AnchoredDetailCardLayer } from '../../../../components/detail-cards/AnchoredDetailCard'
import { DetailCardFocusBoundary } from '../../../../components/detail-cards/detail-card-host'
import {
  useAnchoredDetailCard,
  type DetailCardMeasure
} from '../../../../components/detail-cards/use-anchored-detail-card'
import { useDetailCardScope } from '../../../../components/detail-cards/use-detail-card-scope'
import {
  COMPOSER_CONTROL_HIT_SLOP,
  composerInputStyles as inputStyles
} from '../../../../components/composer-input/composer-input-styles'
import { useKeyboardPersistingTaps } from '../../../../platform/keyboard/keyboard-persisting-taps'
import { useKeyboardOcclusion } from '../../../../platform/keyboard/keyboard-occlusion'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { colors, radii, spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../../theme/themed-styles'
import { useMobileColorScheme } from '../../../../theme/use-mobile-color-scheme'
import type { MobileHostHandle } from '../../../../platform/host-handle'

const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

/** The composer box's props, which the card lines its trailing and bottom edges up with, and the
 *  ring for the action row (null without usage). `obscured` is the composer's own menu, which sits
 *  where the card would and closes it. */
export function useMobileNativeChatContextRing(
  usage: NativeChatContextUsageSummary | null,
  obscured: boolean
) {
  const ref = useRef<MobileHostHandle>(null)
  const [height, setHeight] = useState(0)
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height),
    []
  )
  // Without usage there is no card to follow the bar, so its height need not re-render the composer.
  return {
    barProps: usage ? { ref, onLayout } : { ref },
    ring: usage ? (
      <MobileNativeChatContextUsageRing
        usage={usage}
        composerRef={ref}
        composerHeight={height}
        obscured={obscured}
      />
    ) : null
  }
}

/** Composer ring for context-window usage; a tap shows the provider's breakdown above the composer.
 *  Memoized so typing in the draft does not redraw it. */
const MobileNativeChatContextUsageRing = memo(function MobileNativeChatContextUsageRing({
  usage,
  composerRef,
  composerHeight,
  obscured
}: {
  usage: NativeChatContextUsageSummary
  composerRef: React.RefObject<HostInstance | null>
  composerHeight: number
  obscured: boolean
}): React.JSX.Element {
  useMobileColorScheme()
  const t = useMobileTranslation()
  const keyboard = useKeyboardOcclusion()
  const measure = useCallback<DetailCardMeasure>(
    (place) => {
      const composer = composerRef.current
      if (!composer) {
        place(null)
        return
      }
      // A prompt card hides the composer; a zero box means there is nothing to sit above.
      composer.measureInWindow((x, y, width, height) => {
        place(
          width > 0 && height > 0
            ? { side: 'above', right: x + width, bottom: y - spacing.sm }
            : null
        )
      })
    },
    [composerRef]
  )
  // The composer rides the keyboard and grows with the draft; the open card moves with it.
  const card = useAnchoredDetailCard({
    follow: `${keyboard}:${composerHeight}`,
    obscured,
    measure
  })
  useDetailCardScope({ ...card, obscured })
  // Why: the card is a readout; opening or touching it must keep the draft's keyboard up.
  const openerKeepsKeyboard = useKeyboardPersistingTaps('always')
  const cardKeepsKeyboard = useKeyboardPersistingTaps('always')
  const { openerRef, layerRef } = card
  const attachOpener = useCallback(
    (view: HostInstance | null) => {
      openerRef.current = view
      openerKeepsKeyboard(view)
    },
    [openerRef, openerKeepsKeyboard]
  )
  const attachLayer = useCallback(
    (view: HostInstance | null) => {
      layerRef.current = view
      cardKeepsKeyboard(view)
    },
    [layerRef, cardKeepsKeyboard]
  )
  const { filled, warning, critical, used, window } = contextUsageRingReadout(usage)
  const rows = keyContextUsageRows(usage.rows)
  const counted = rows.filter(({ row }) => !row.deferred)
  const deferred = rows.filter(({ row }) => row.deferred)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const segmentColors = [
    colors.accentBlue,
    colors.chatDiffAdded,
    colors.agentQuestion,
    colors.statusPurple,
    colors.statusAmber,
    colors.textMuted
  ]
  const totalCountedPct = counted.reduce((sum, { row }) => sum + Math.max(0, row.percentage), 0)
  const segments = counted
    .map((entry, idx) => ({
      ...entry,
      color: segmentColors[idx % segmentColors.length]!,
      widthPct:
        totalCountedPct > 0
          ? (Math.max(0, entry.row.percentage) / Math.max(100, totalCountedPct)) * 100
          : 0
    }))
    .filter((seg) => seg.widthPct > 0)
  const tint = critical ? colors.statusRed : warning ? colors.statusAmber : colors.textMuted
  const label = t(
    'chat.contextUsage.label',
    'Context {{used}} of {{window}} tokens, {{percent}}% used',
    { used, window, percent: String(usage.percentage) }
  )
  return (
    <>
      <DetailCardFocusBoundary refs={card.boundaryRefs} index={0} active={card.active} />
      <Pressable
        ref={attachOpener}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={card.requestedOpen}
        testID="native-chat-context-usage"
        style={({ pressed }) => [inputStyles.ghostButton, pressed && inputStyles.pressed]}
        onLayout={card.onAnchorLayout}
        onPress={card.toggle}
        hitSlop={COMPOSER_CONTROL_HIT_SLOP}
      >
        <Svg
          width={RING_SIZE}
          height={RING_SIZE}
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          style={ringStyles.ring}
          pointerEvents="none"
        >
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={tint}
            strokeWidth={RING_STROKE}
            opacity={0.25}
          />
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={tint}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - filled / 100)}
          />
        </Svg>
      </Pressable>
      <DetailCardFocusBoundary refs={card.boundaryRefs} index={1} active={card.active} />
      <AnchoredDetailCardLayer
        card={card}
        obscured={obscured}
        layerRef={attachLayer}
        title={t('chat.contextUsage.title', 'Context')}
        titleTrailing={`${used}/${window}`}
      >
        <View style={styles.track}>
          {segments.length > 0 ? (
            <View style={styles.segmentedTrack}>
              {segments.map((seg) => (
                <View
                  key={seg.key}
                  style={[
                    styles.segment,
                    {
                      width: `${seg.widthPct}%`,
                      backgroundColor: seg.color,
                      opacity: selectedKey && selectedKey !== seg.key ? 0.35 : 1
                    }
                  ]}
                />
              ))}
            </View>
          ) : (
            <View
              style={[
                styles.fill,
                warning && styles.fillWarning,
                critical && styles.fillCritical,
                { width: `${filled}%` }
              ]}
            />
          )}
        </View>
        {counted.length > 0 ? (
          <View style={styles.rows}>
            {counted.map((entry, idx) =>
              renderContextUsageRow(
                entry,
                segmentColors[idx % segmentColors.length],
                selectedKey,
                setSelectedKey
              )
            )}
          </View>
        ) : null}
        {deferred.length > 0 ? (
          <View style={[styles.rows, styles.deferred]}>
            <Text style={styles.note}>
              {t(
                'chat.contextUsage.deferredNote',
                'Loaded on demand. Not counted in the used total.'
              )}
            </Text>
            {deferred.map((entry) => renderContextUsageRow(entry))}
          </View>
        ) : null}
        {usage.estimated ? (
          <Text style={styles.estimated}>
            {t('chat.contextUsage.estimated', 'Estimated from the last response.')}
          </Text>
        ) : null}
      </AnchoredDetailCardLayer>
    </>
  )
})

/** Deferred rows sit outside the window, so they show tokens rather than a share of it. */
function renderContextUsageRow(
  { key, row }: ReturnType<typeof keyContextUsageRows>[number],
  swatchColor?: string,
  selectedKey?: string | null,
  onSelectKey?: (next: string | null) => void
): React.JSX.Element {
  const dimmed = Boolean(selectedKey && selectedKey !== key)
  const content = (
    <View style={[styles.row, dimmed && styles.rowDimmed]}>
      <View style={styles.rowLeft}>
        {swatchColor ? <View style={[styles.swatch, { backgroundColor: swatchColor }]} /> : null}
        <Text style={styles.rowName} numberOfLines={1}>
          {row.name}
        </Text>
      </View>
      <Text style={styles.rowValue}>
        {row.deferred ? formatContextTokenCount(row.tokens) : `${row.percentage}%`}
      </Text>
    </View>
  )
  if (!swatchColor || !onSelectKey) {
    return <View key={key}>{content}</View>
  }
  return (
    <Pressable key={key} onPress={() => onSelectKey(selectedKey === key ? null : key)}>
      {content}
    </Pressable>
  )
}

const ringStyles = StyleSheet.create({
  ring: { transform: [{ rotate: '-90deg' }] }
})

const styles = themedStyleSheet(() => ({
  track: {
    height: 7,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    overflow: 'hidden'
  },
  segmentedTrack: {
    flexDirection: 'row',
    height: '100%',
    width: '100%',
    gap: 1.5
  },
  segment: {
    height: '100%',
    borderRadius: 2
  },
  fill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.textPrimary },
  fillWarning: { backgroundColor: colors.statusAmber },
  fillCritical: { backgroundColor: colors.statusRed },
  rows: {
    marginTop: spacing.md,
    gap: spacing.xs
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md
  },
  rowDimmed: {
    opacity: 0.45
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1
  },
  swatch: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0
  },
  rowName: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: typography.metaSize
  },
  rowValue: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    fontVariant: ['tabular-nums']
  },
  deferred: {
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  note: {
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  estimated: {
    marginTop: spacing.md,
    color: colors.textMuted,
    fontSize: typography.metaSize
  }
}))
