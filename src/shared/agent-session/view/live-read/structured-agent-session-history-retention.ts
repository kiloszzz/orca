import type { StructuredAgentSessionState } from './structured-agent-session-reducer'
import {
  MAX_RETAINED_ITEMS,
  MAX_RETAINED_OWN_ITEMS,
  mergeSubmissions,
  trimRetainedItems
} from '../structured-agent-session-item-retention'
import { readAgentJournalTurn } from '../../lifecycle/records/agent-session-turn-record'
import { agentSessionHasOlderTranscript } from '../../conversation-context/agent-session-context-clear'
import { foldStructuredAgentRetainedTurns } from '../structured-agent-session-retained-turns'

export function trimStructuredAgentSessionHistory(
  state: StructuredAgentSessionState
): StructuredAgentSessionState {
  const items = trimRetainedItems(state.items, MAX_RETAINED_OWN_ITEMS, MAX_RETAINED_ITEMS)
  if (
    items === state.items &&
    state.retainedOwnItemLimit === MAX_RETAINED_OWN_ITEMS &&
    state.retainedItemCap === MAX_RETAINED_ITEMS
  ) {
    return state
  }
  const trimmed = state.items.slice(0, state.items.length - items.length)
  const lostTurnRow = trimmed.some((item) => readAgentJournalTurn(item.body) !== null)
  const retainedTurns = lostTurnRow
    ? foldStructuredAgentRetainedTurns(state.retainedTurns, trimmed, [], state.latestTurn)
    : state.retainedTurns
  return {
    ...state,
    items,
    ...(retainedTurns !== undefined ? { retainedTurns } : {}),
    retainedOwnItemLimit: MAX_RETAINED_OWN_ITEMS,
    retainedItemCap: MAX_RETAINED_ITEMS,
    submissions: mergeSubmissions(state.submissions, [], items),
    hasOlder: agentSessionHasOlderTranscript(items, state.hasOlder || items !== state.items),
    ...(lostTurnRow ? { unloadedTurnRevisions: (state.unloadedTurnRevisions ?? 0) + 1 } : {})
  }
}
