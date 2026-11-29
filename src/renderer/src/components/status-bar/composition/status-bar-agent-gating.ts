import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { CUSTOM_ENABLED_RATE_LIMIT_PROVIDERS } from '../../../../../shared/custom-build/custom-feature-profile'

// Hide missing CLI items and toggles after detection; unknown detection preserves them to avoid cold-start flicker.
const CLI_GATED_ITEMS: ReadonlySet<StatusBarItem> = new Set([
  'claude',
  'codex',
  'kimi',
  'antigravity',
  'grok',
  'zcode',
  'muse'
])

const USAGE_STATUS_BAR_ITEMS: ReadonlySet<StatusBarItem> = new Set([
  'claude',
  'codex',
  'antigravity',
  'opencode-go',
  'kimi',
  'minimax',
  'grok',
  'cursor',
  'zcode',
  'muse'
])

const ENABLED_USAGE_ITEM_SET = new Set<string>(CUSTOM_ENABLED_RATE_LIMIT_PROVIDERS)

export function isCustomEnabledStatusBarItem(id: StatusBarItem): boolean {
  if (!USAGE_STATUS_BAR_ITEMS.has(id)) {
    return true
  }
  return ENABLED_USAGE_ITEM_SET.has(id)
}

export function isStatusBarItemAvailable(
  id: StatusBarItem,
  detectedAgentIds: TuiAgent[] | null
): boolean {
  if (!isCustomEnabledStatusBarItem(id)) {
    return false
  }
  if (!CLI_GATED_ITEMS.has(id)) {
    return true
  }
  if (detectedAgentIds === null) {
    return true
  }
  return detectedAgentIds.includes(id as TuiAgent)
}
