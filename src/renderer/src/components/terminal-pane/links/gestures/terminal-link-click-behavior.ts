import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { CUSTOM_FORCE_DIRECT_LINK_CLICK_OPEN } from '../../../../../../shared/custom-build/custom-feature-profile'

export type TerminalLinkClickBehavior = 'actions' | 'open' | 'none'

/** Resolves the new preference while keeping older profiles behaviorally identical. */
export function terminalLinkClickBehaviorFor(
  settings:
    | Pick<GlobalSettings, 'terminalLinkClickBehavior' | 'terminalLinkActionPopoverEnabled'>
    | null
    | undefined
): TerminalLinkClickBehavior {
  if (CUSTOM_FORCE_DIRECT_LINK_CLICK_OPEN) {
    return 'open'
  }
  if (settings?.terminalLinkClickBehavior === 'open') {
    return 'open'
  }
  if (settings?.terminalLinkClickBehavior === 'none') {
    return 'none'
  }
  return settings?.terminalLinkActionPopoverEnabled === false ? 'none' : 'actions'
}
