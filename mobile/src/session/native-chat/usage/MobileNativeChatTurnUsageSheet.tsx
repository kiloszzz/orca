import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import {
  computeTurnCacheHitRate,
  turnUsageTotalInputTokens,
  type AgentSessionTurnUsage
} from '../../../../../src/shared/agent-session/conversation-context/agent-session-turn-usage'
import { formatContextTokenCount } from '../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import { BottomDrawer } from '../../../components/bottom-drawer/BottomDrawer'
import { SheetHeader } from '../../../components/nav-bar/SheetHeader'
import { intlLocaleFor } from '../../../i18n/ui-intl-locale'
import { useMobileTranslation, useMobileUiLocale } from '../../../i18n/use-mobile-translation'
import { radii, spacing, typography } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import {
  formatTurnUsageCachePercent,
  HIGH_CACHE_HIT_PERCENT,
  LOW_CACHE_HIT_PERCENT
} from './MobileNativeChatTurnUsageBadge'

function formatSharePercent(tokens: number, total: number): string {
  if (total <= 0 || tokens <= 0) {
    return '0%'
  }
  const pct = (tokens / total) * 100
  if (pct < 0.1) {
    return '<0.1%'
  }
  const fixed = pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`
}

function BreakdownRow({
  label,
  tokens,
  shareLabel,
  color,
  locale,
  accent,
  divided
}: {
  label: string
  tokens: number
  shareLabel: string
  color: string
  locale: string
  accent?: boolean
  divided: boolean
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={[styles.row, divided && styles.rowDivided]}>
      <View style={styles.rowLeft}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text style={styles.rowLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <View style={styles.rowRight}>
        <Text style={styles.rowShare}>{shareLabel}</Text>
        <Text style={[styles.rowValue, accent && styles.rowValueAccent]} selectable>
          {tokens.toLocaleString(locale)}
        </Text>
      </View>
    </View>
  )
}

/** Bottom sheet showing a turn's token breakdown and prompt-cache hit rate. */
export function MobileNativeChatTurnUsageSheet({
  usage,
  onClose
}: {
  usage: AgentSessionTurnUsage
  onClose: () => void
}): React.JSX.Element {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const locale = intlLocaleFor(useMobileUiLocale())
  const [visible, setVisible] = useState(true)
  const close = () => setVisible(false)
  const cacheHitRate = computeTurnCacheHitRate(usage)
  const totalCompact = formatContextTokenCount(usage.totalTokens)
  const totalInput = turnUsageTotalInputTokens(usage)
  const highCacheHit = cacheHitRate !== null && cacheHitRate >= HIGH_CACHE_HIT_PERCENT
  const lowCacheHit =
    cacheHitRate !== null && cacheHitRate > 0 && cacheHitRate < LOW_CACHE_HIT_PERCENT
  const cachePercentLabel = cacheHitRate !== null ? formatTurnUsageCachePercent(cacheHitRate) : null
  const filledPercent = cacheHitRate !== null ? Math.min(Math.max(cacheHitRate, 0), 100) : 0

  const rows: { key: string; label: string; tokens: number; color: string; accent?: boolean }[] = []
  if (usage.cachedReadTokens !== undefined) {
    rows.push({
      key: 'cachedInput',
      label: t('components.native-chat.turnUsage.cachedInput', 'Cached input'),
      tokens: usage.cachedReadTokens,
      color: colors.chatDiffAdded,
      accent: highCacheHit
    })
  }
  if (usage.cachedWriteTokens !== undefined && usage.cachedWriteTokens > 0) {
    rows.push({
      key: 'cacheWrite',
      label: t('components.native-chat.turnUsage.cacheWrite', 'Cache write'),
      tokens: usage.cachedWriteTokens,
      color: colors.agentQuestion
    })
  }
  rows.push({
    key: 'input',
    label:
      usage.cachedReadTokens !== undefined
        ? t('components.native-chat.turnUsage.uncachedInput', 'Uncached input')
        : t('components.native-chat.turnUsage.input', 'Input'),
    tokens: usage.inputTokens,
    color: colors.accentBlue
  })
  rows.push({
    key: 'output',
    label: t('components.native-chat.turnUsage.output', 'Output'),
    tokens: usage.outputTokens,
    color: colors.statusPurple
  })
  if (usage.reasoningTokens !== undefined && usage.reasoningTokens > 0) {
    rows.push({
      key: 'reasoning',
      label: t('components.native-chat.turnUsage.reasoning', 'Reasoning'),
      tokens: usage.reasoningTokens,
      color: colors.skillToken
    })
  }
  const meterTotal = Math.max(
    usage.totalTokens,
    rows.reduce((sum, row) => sum + row.tokens, 0)
  )
  const visibleSegments = rows.filter((row) => row.tokens > 0)

  return (
    <BottomDrawer visible={visible} onClose={close} onAfterClose={onClose} dragContentToDismiss>
      <SheetHeader
        title={t('components.native-chat.turnUsage.title', 'Turn usage')}
        subtitle={t('components.native-chat.turnUsage.totalTokens', '{{total}} tokens', {
          total: totalCompact
        })}
        onClose={close}
      />
      <View style={styles.body}>
        <View style={styles.cacheCard}>
          {cacheHitRate !== null && cachePercentLabel !== null ? (
            <View style={styles.cacheHeader}>
              <Text style={styles.cacheTitle}>
                {t('components.native-chat.turnUsage.cacheHitRate', 'Cache hit rate')}
              </Text>
              <Text
                style={[
                  styles.cacheRate,
                  highCacheHit && styles.cacheRateHigh,
                  lowCacheHit && styles.cacheRateLow
                ]}
              >
                {cachePercentLabel}
              </Text>
            </View>
          ) : null}
          {visibleSegments.length > 0 ? (
            <View
              style={styles.segmentedTrack}
              accessibilityRole="progressbar"
              accessibilityLabel={
                cachePercentLabel !== null
                  ? t(
                      'components.native-chat.turnUsage.cacheHitProgress',
                      'Cache hit rate {{rate}}',
                      { rate: cachePercentLabel }
                    )
                  : t('components.native-chat.turnUsage.title', 'Turn usage')
              }
              accessibilityValue={{ min: 0, max: 100, now: Math.round(filledPercent) }}
            >
              {visibleSegments.map((segment) => (
                <View
                  key={segment.key}
                  style={[
                    styles.segment,
                    { flexGrow: segment.tokens, backgroundColor: segment.color }
                  ]}
                />
              ))}
            </View>
          ) : null}
          {cacheHitRate !== null && cachePercentLabel !== null ? (
            <Text style={styles.cacheSummary}>
              {t(
                'components.native-chat.turnUsage.cacheSummary',
                '{{cached}} / {{input}} input tokens cached',
                {
                  cached: formatContextTokenCount(usage.cachedReadTokens ?? 0),
                  input: formatContextTokenCount(totalInput)
                }
              )}
            </Text>
          ) : null}
        </View>
        <View style={styles.group}>
          {rows.map((row, index) => (
            <BreakdownRow
              key={row.key}
              label={row.label}
              tokens={row.tokens}
              shareLabel={formatSharePercent(row.tokens, meterTotal)}
              color={row.color}
              locale={locale}
              accent={row.accent}
              divided={index > 0}
            />
          ))}
        </View>
      </View>
    </BottomDrawer>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.md
  },
  cacheCard: {
    backgroundColor: colors.sheetGroup,
    borderRadius: radii.surface,
    padding: spacing.md,
    gap: spacing.sm
  },
  cacheHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm
  },
  cacheTitle: {
    fontSize: typography.metaSize,
    color: colors.textMuted
  },
  cacheRate: {
    fontSize: typography.bodySize,
    fontWeight: '600',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums']
  },
  cacheRateHigh: {
    color: colors.chatDiffAdded
  },
  cacheRateLow: {
    color: colors.statusAmber
  },
  segmentedTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 2,
    height: 8,
    padding: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    overflow: 'hidden'
  },
  segment: {
    minWidth: 4,
    height: '100%',
    borderRadius: radii.pill
  },
  cacheSummary: {
    fontSize: typography.metaSize,
    color: colors.textMuted,
    fontVariant: ['tabular-nums']
  },
  group: {
    backgroundColor: colors.sheetGroup,
    borderRadius: radii.surface,
    paddingHorizontal: spacing.md
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.sm
  },
  rowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1
  },
  swatch: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    flexShrink: 0
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: typography.bodySize,
    color: colors.textMuted
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    flexShrink: 0
  },
  rowShare: {
    fontSize: typography.metaSize,
    color: colors.textMuted,
    fontVariant: ['tabular-nums']
  },
  rowValue: {
    fontSize: typography.bodySize,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums']
  },
  rowValueAccent: {
    fontWeight: '600',
    color: colors.chatDiffAdded
  }
}))
