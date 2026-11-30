import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { CUSTOM_FORCE_DIRECT_LINK_CLICK_OPEN } from '../../../../../../shared/custom-build/custom-feature-profile'
import {
  terminalLinkClickBehaviorFor,
  type TerminalLinkClickBehavior
} from '@/components/terminal-pane/links/gestures/terminal-link-click-behavior'

/** Preserve direct link opens for profiles that disabled terminal popovers before click actions existed. */
export function nativeChatPlainLinkClickBehavior(
  settings:
    | Pick<GlobalSettings, 'terminalLinkClickBehavior' | 'terminalLinkActionPopoverEnabled'>
    | null
    | undefined
): TerminalLinkClickBehavior {
  if (CUSTOM_FORCE_DIRECT_LINK_CLICK_OPEN) {
    return 'open'
  }
  if (settings?.terminalLinkClickBehavior === undefined) {
    return settings?.terminalLinkActionPopoverEnabled === false ? 'open' : 'actions'
  }
  return terminalLinkClickBehaviorFor(settings)
}
