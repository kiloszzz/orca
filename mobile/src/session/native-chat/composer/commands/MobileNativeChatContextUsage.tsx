import { memo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import {
  contextUsageRingReadout,
  formatContextTokenCount,
  keyContextUsageRows,
  type NativeChatContextUsageSummary
} from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import { ListGroup, ListRow, SectionHeader } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import {
  pressedStyle,
  radii,
  spacing,
  typography,
  type MobilePalette
} from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

/** Below this share used, context is not worth a line in the composer. */
const NEAR_LIMIT_PERCENTAGE = 80
const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export type MobileNativeChatContext = {
  usage: NativeChatContextUsageSummary | null
  /** Sends the agent's /compact; absent where the agent has none. */
  onCompact?: () => void
}

/** The context line is showing, which keeps the composer whole so its warning and Compact stay in view. */
export function mobileNativeChatContextNearLimit(
  usage: NativeChatContextUsageSummary | null
): boolean {
  return usage !== null && usage.percentage >= NEAR_LIMIT_PERCENTAGE
}

function contextTint(
  usage: Pick<ReturnType<typeof contextUsageRingReadout>, 'warning' | 'critical'>,
  colors: MobilePalette
): string {
  return usage.critical
    ? colors.statusRed
    : usage.warning
      ? colors.statusAmber
      : colors.textSecondary
}

/** The composer's one context line, shown only near the window's end; the options sheet has the rest. */
export const MobileNativeChatContextLimitLine = memo(function MobileNativeChatContextLimitLine({
  usage,
  onCompact
}: MobileNativeChatContext): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  if (!usage || !mobileNativeChatContextNearLimit(usage)) {
    return null
  }
  const readout = contextUsageRingReadout(usage)
  const { filled } = readout
  const tint = contextTint(readout, colors)
  const left = String(Math.max(0, 100 - Math.round(filled)))
  return (
    <View style={styles.line} testID="native-chat-context-usage">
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
      <Text style={[styles.lineText, { color: tint }]} numberOfLines={1}>
        {t('chat.contextUsage.left', '{{percent}}% context left', { percent: left })}
      </Text>
      {onCompact ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={HIT_SLOP}
          onPress={onCompact}
          style={({ pressed }) => pressed && pressedStyle}
        >
          <Text style={styles.compact}>{t('chat.contextUsage.compact', 'Compact')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
})

// The line is 22 pt tall; the slop grows Compact to a 44 pt target.
const HIT_SLOP = { top: 11, bottom: 11, left: spacing.sm, right: spacing.sm }

/** The options sheet's Context section: the share used with its segmented bar & breakdown, then Compact. */
export function MobileNativeChatContextSection({
  usage,
  onCompact
}: MobileNativeChatContext): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  if (!usage) {
    return null
  }
  const readout = contextUsageRingReadout(usage)
  const { filled, used, window } = readout
  const rows = keyContextUsageRows(usage.rows)
  const counted = rows.filter(({ row }) => !row.deferred)
  const deferred = rows.filter(({ row }) => row.deferred)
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
  return (
    <>
      <SectionHeader title={t('chat.contextUsage.title', 'Context')} />
      <ListGroup>
        <ListRow
          key="usage"
          title={t('chat.contextUsage.used', '{{percent}}% used', {
            percent: String(Math.round(filled))
          })}
          value={`${used}/${window}`}
          detail={
            <>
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
                      { width: `${filled}%`, backgroundColor: contextTint(readout, colors) }
                    ]}
                  />
                )}
              </View>
              {counted.length > 0 ? (
                <View style={styles.rows}>
                  {counted.map((entry, idx) => (
                    <ContextBreakdownRow
                      key={entry.key}
                      entry={entry}
                      swatchColor={segmentColors[idx % segmentColors.length]}
                      selectedKey={selectedKey}
                      onSelectKey={setSelectedKey}
                    />
                  ))}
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
                  {deferred.map((entry) => (
                    <ContextBreakdownRow key={entry.key} entry={entry} />
                  ))}
                </View>
              ) : null}
              {usage.estimated ? (
                <Text style={styles.note}>
                  {t(
                    'chat.contextUsage.estimated',
                    'Estimated from the last turn; the agent does not report a breakdown.'
                  )}
                </Text>
              ) : null}
            </>
          }
        />
        {onCompact ? (
          <ListRow
            key="compact"
            title={t('chat.contextUsage.compact', 'Compact')}
            accent
            onPress={onCompact}
          />
        ) : null}
      </ListGroup>
    </>
  )
}

function ContextBreakdownRow({
  entry: { key, row },
  swatchColor,
  selectedKey,
  onSelectKey
}: {
  entry: ReturnType<typeof keyContextUsageRows>[number]
  swatchColor?: string
  selectedKey?: string | null
  onSelectKey?: (next: string | null) => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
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
    return content
  }
  return (
    <Pressable onPress={() => onSelectKey(selectedKey === key ? null : key)}>{content}</Pressable>
  )
}

const ringStyles = StyleSheet.create({
  ring: { transform: [{ rotate: '-90deg' }] }
})

const stylesSheet = themedStyleSheet((colors) => ({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 22,
    paddingHorizontal: 6,
    marginBottom: spacing.sm
  },
  lineText: {
    flex: 1,
    minWidth: 0,
    fontSize: typography.bodySize,
    fontWeight: '500'
  },
  compact: {
    color: colors.accentBlue,
    fontSize: typography.bodySize,
    fontWeight: '500'
  },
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
  fill: {
    height: '100%',
    borderRadius: radii.pill
  },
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
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  note: {
    marginTop: spacing.sm,
    color: colors.textMuted,
    fontSize: typography.metaSize
  }
}))
