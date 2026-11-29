import type Database from '../../sqlite/sync-database'
import type { AgentSessionLatestTurn } from '../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { readAgentJournalTurn } from '../../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { readJournalDomainClientItems } from './journal-domain-item-presentation'

const MAX_REFERENCED_TURNS_PER_PAGE = 16

/** Read turn rows referenced by loaded page items whose own turn record sits before the page head. */
export function readJournalDomainReferencedTurns(
  db: Database.Database,
  head: { sessionId: string; epoch: string },
  items: readonly AgentJournalRenderItem[],
  latestTurn: AgentJournalRenderItem | null
): AgentSessionLatestTurn[] | undefined {
  const present = new Set(items.map((item) => item.itemId))
  if (latestTurn) {
    present.add(latestTurn.itemId)
  }
  const missing: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (item.turnScope?.kind !== 'turn') {
      continue
    }
    const turnItemId = item.turnScope.turnItemId
    if (!present.has(turnItemId) && !seen.has(turnItemId)) {
      seen.add(turnItemId)
      missing.push(turnItemId)
      if (missing.length >= MAX_REFERENCED_TURNS_PER_PAGE) {
        break
      }
    }
  }
  if (missing.length === 0) {
    return undefined
  }
  const resolved = readJournalDomainClientItems(db, head, missing).flatMap((row) => {
    const turn = readAgentJournalTurn(row.body)
    return turn ? [{ itemId: row.itemId, observedAt: row.observedAt, turn }] : []
  })
  return resolved.length > 0 ? resolved : undefined
}
