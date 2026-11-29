import { Easing } from 'react-native-reanimated'
import { CUSTOM_ENABLE_BOTS } from '../../../../src/shared/custom-build/custom-feature-profile'

export type HomeTabId = 'feed' | 'bots' | 'agents' | 'usage' | 'automations'

const ALL_HOME_TABS: readonly HomeTabId[] = ['feed', 'bots', 'agents', 'usage', 'automations']

export const HOME_TABS: readonly HomeTabId[] = CUSTOM_ENABLE_BOTS
  ? ALL_HOME_TABS
  : ALL_HOME_TABS.filter((tab) => tab !== 'bots')

/** Strong ease-out for things entering or reacting to a touch. */
export const HOME_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)
