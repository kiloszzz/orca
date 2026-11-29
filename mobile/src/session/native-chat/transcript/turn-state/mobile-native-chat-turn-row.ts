import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { nativeChatReasoningDisclosureKey } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import type { NativeChatTurnStatus } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-status'
import { NATIVE_CHAT_STREAMING_ID } from '../../../../../../src/shared/native-chat/transcript/streaming/native-chat-streaming'
import type { NativeChatTurnDiff } from '../../../../../../src/shared/native-chat/tools/native-chat-turn-diffs'
import type { MobileNativeChatTurnRow } from '../projection/use-mobile-native-chat-row-props'
import type { useMobileNativeChatTranscriptRows } from './use-mobile-native-chat-transcript-rows'

type TranscriptProjection = ReturnType<typeof useMobileNativeChatTranscriptRows>

export function buildMobileNativeChatTurnRow(args: {
  index: number
  message: NativeChatMessage
  rows: readonly NativeChatMessage[]
  turnKeys: readonly (string | undefined)[]
  bars: ReadonlyMap<string, { index: number; above?: boolean }>
  quietTurns: ReadonlySet<string> | undefined
  enabled: boolean
  isWorking: boolean
  activeTurnKey: string | undefined
  active: NativeChatTurnStatus | null
  completedByTurn: Readonly<Record<string, NativeChatTurnStatus>>
  expandedTurnIds: ReadonlySet<string>
  automationTurns: ReadonlySet<string>
  actingTurns: ReadonlySet<string>
  summaries: ReadonlyMap<string, NativeChatTurnDiff | undefined>
  inLiveWorkingTurn: (index: number) => boolean
  transcript: TranscriptProjection
  latestAssistantId: string | null
  lineYields: boolean
  liveReasoningId: string | undefined
  expandedReasoning: ReadonlySet<string>
  toggleReasoning: (key: string) => void
  openUserMessages: ReadonlySet<string>
  toggleUserMessage: (messageId: string) => void
}): MobileNativeChatTurnRow {
  const {
    index,
    message,
    rows,
    turnKeys,
    bars,
    quietTurns,
    enabled,
    isWorking,
    activeTurnKey,
    active,
    completedByTurn,
    expandedTurnIds,
    automationTurns,
    actingTurns,
    summaries,
    inLiveWorkingTurn,
    transcript,
    latestAssistantId,
    lineYields,
    liveReasoningId,
    expandedReasoning,
    toggleReasoning,
    openUserMessages,
    toggleUserMessage
  } = args
  const turnKey = turnKeys[index]
  const bar = turnKey === undefined ? undefined : bars.get(turnKey)
  const turnStatus =
    enabled && turnKey !== undefined && bar?.index === index && !quietTurns?.has(turnKey)
      ? turnKey === activeTurnKey
        ? active
        : (completedByTurn[turnKey] ?? null)
      : null
  const {
    fold,
    trailingRunIndex,
    workRuns,
    activityJoins,
    turnUsageByRowId,
    interruptedEditableIds
  } = transcript
  const activeTurnIsWorking = enabled
    ? inLiveWorkingTurn(index)
    : isWorking && message.id === NATIVE_CHAT_STREAMING_ID
  return {
    turnDiff: summaries.get(message.id),
    turnUsage: turnUsageByRowId.get(message.id),
    turnStatus,
    ...(bar?.above === true && turnStatus !== null && { turnStatusAbove: true }),
    turnExpanded: turnKey ? expandedTurnIds.has(turnKey) : false,
    turnKey: turnKey && fold.foldableTurnKeys.has(turnKey) ? turnKey : undefined,
    ...(turnKey === message.id && { opensTurn: true as const }),
    ...(interruptedEditableIds?.has(message.id) &&
      !activeTurnIsWorking && { interruptedEditable: true as const }),
    ...(turnKey !== undefined &&
      automationTurns.has(turnKey) && { inAutomationTurn: true as const }),
    ...(turnKey !== undefined && actingTurns.has(turnKey) && { inActingTurn: true as const }),
    ...(fold.foldedRows.has(index) && { foldedAway: true }),
    activeTurnIsWorking,
    trailingRun:
      index === trailingRunIndex ||
      (workRuns.heads.get(index)?.includes(rows[trailingRunIndex]!) ?? false),
    ...(workRuns.heads.has(index) && {
      workRun: workRuns.heads.get(index),
      openReasoning: expandedReasoning
    }),
    ...(workRuns.joined.has(index) && { joinsWorkRun: true }),
    ...(activityJoins.has(index) && { activityJoin: activityJoins.get(index) }),
    mayStillGrow: !lineYields && message.id === latestAssistantId,
    reasoningIsLive: message.id === liveReasoningId,
    reasoningExpanded:
      message.role === 'reasoning' &&
      expandedReasoning.has(nativeChatReasoningDisclosureKey(message.id)),
    onToggleReasoning: toggleReasoning,
    userMessageOpen: message.role === 'user' && openUserMessages.has(message.id),
    onToggleUserMessage: toggleUserMessage
  }
}
