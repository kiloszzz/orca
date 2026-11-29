import type { AgentSessionHistoryPage, AgentSessionLatestTurn } from '../agent-session-wire'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'

/** Recent turn records retained beyond the item window so settled durations and turnUsage never disappear when a turn's opening record scrolls or trims off-page. */
export type StructuredAgentRetainedTurns = ReadonlyMap<string, AgentSessionLatestTurn>

export const NO_STRUCTURED_AGENT_RETAINED_TURNS: StructuredAgentRetainedTurns = new Map()

const MAX_RETAINED_TURNS = 256

function sameTurnRecord(left: AgentSessionLatestTurn, right: AgentSessionLatestTurn): boolean {
  return (
    left === right ||
    (left.itemId === right.itemId &&
      left.observedAt === right.observedAt &&
      JSON.stringify(left.turn) === JSON.stringify(right.turn))
  )
}

function mergeTurnEntry(
  prior: AgentSessionLatestTurn | undefined,
  incoming: AgentSessionLatestTurn,
  preferPriorUsage = false
): AgentSessionLatestTurn {
  if (!prior) {
    return incoming
  }
  const mergedUsage = preferPriorUsage
    ? (prior.turn.turnUsage ?? incoming.turn.turnUsage)
    : (incoming.turn.turnUsage ?? prior.turn.turnUsage)
  const next: AgentSessionLatestTurn =
    mergedUsage && incoming.turn.turnUsage !== mergedUsage
      ? { ...incoming, turn: { ...incoming.turn, turnUsage: mergedUsage } }
      : incoming
  return sameTurnRecord(prior, next) ? prior : next
}

function turnEntryFromItem(item: AgentJournalRenderItem): AgentSessionLatestTurn | null {
  const turn = readAgentJournalTurn(item.body)
  return turn ? { itemId: item.itemId, observedAt: item.observedAt, turn } : null
}

function trimRetainedTurns(
  map: Map<string, AgentSessionLatestTurn>
): Map<string, AgentSessionLatestTurn> {
  if (map.size <= MAX_RETAINED_TURNS) {
    return map
  }
  const excess = map.size - MAX_RETAINED_TURNS
  let dropped = 0
  for (const key of map.keys()) {
    map.delete(key)
    dropped += 1
    if (dropped >= excess) {
      break
    }
  }
  return map
}

function applyTurnEntries(
  current: StructuredAgentRetainedTurns | undefined,
  entries: readonly AgentSessionLatestTurn[],
  removedIds: readonly string[],
  preferPriorUsage = false
): StructuredAgentRetainedTurns {
  const base = current ?? NO_STRUCTURED_AGENT_RETAINED_TURNS
  let next: Map<string, AgentSessionLatestTurn> | null = null
  const ensureMutable = (): Map<string, AgentSessionLatestTurn> => (next ??= new Map(base))
  for (const id of removedIds) {
    if ((next ?? base).has(id)) {
      ensureMutable().delete(id)
    }
  }
  for (const entry of entries) {
    const prior = (next ?? base).get(entry.itemId)
    const merged = mergeTurnEntry(prior, entry, preferPriorUsage)
    if (merged !== prior) {
      const target = ensureMutable()
      target.delete(entry.itemId)
      target.set(entry.itemId, merged)
    }
  }
  return next ? trimRetainedTurns(next) : base
}

export function foldStructuredAgentRetainedTurnsPage(
  current: StructuredAgentRetainedTurns | undefined,
  page: Pick<
    AgentSessionHistoryPage,
    'items' | 'referencedTurns' | 'latestTurn' | 'removedItemIds'
  >,
  preferPriorUsage = false
): StructuredAgentRetainedTurns {
  const entries: AgentSessionLatestTurn[] = []
  for (const entry of page.referencedTurns ?? []) {
    entries.push(entry)
  }
  for (const item of page.items) {
    const entry = turnEntryFromItem(item)
    if (entry) {
      entries.push(entry)
    }
  }
  if (page.latestTurn) {
    entries.push(page.latestTurn)
  }
  return applyTurnEntries(current, entries, page.removedItemIds, preferPriorUsage)
}

export function foldStructuredAgentRetainedTurns(
  current: StructuredAgentRetainedTurns | undefined,
  items: readonly AgentJournalRenderItem[],
  removedIds: readonly string[],
  latestTurn?: AgentSessionLatestTurn | null
): StructuredAgentRetainedTurns {
  const entries: AgentSessionLatestTurn[] = []
  for (const item of items) {
    const entry = turnEntryFromItem(item)
    if (entry) {
      entries.push(entry)
    }
  }
  if (latestTurn) {
    entries.push(latestTurn)
  }
  return applyTurnEntries(current, entries, removedIds)
}
