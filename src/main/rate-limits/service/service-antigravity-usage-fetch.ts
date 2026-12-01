import type { LocalAccountRuntimeTarget } from '../../../shared/agent-accounts/local-account-runtime'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isCustomEnabledRateLimitProvider } from '../../../shared/custom-build/custom-feature-profile'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import { disabledUsageSnapshot } from './disabled-usage-snapshot'
import { runGatedProviderPromise } from './rate-limit-provider-gating'

export function prepareAntigravityUsageFetch(input: {
  signal: AbortSignal
  enabledByMeter: boolean
  force?: boolean
  shouldSkipAutomated: boolean
  previous: ProviderRateLimits | null
  target: LocalAccountRuntimeTarget
  networkProxySettings?: NetworkProxySettings
  withFetching: (current: ProviderRateLimits | null) => ProviderRateLimits
}) {
  const active = isCustomEnabledRateLimitProvider('antigravity') && input.enabledByMeter
  const gated = !active || (!input.force && input.shouldSkipAutomated)
  const stateAtStart = gated
    ? (input.previous ?? disabledUsageSnapshot('antigravity'))
    : input.withFetching(input.previous)
  const promise = runGatedProviderPromise('antigravity', () =>
    gated
      ? Promise.resolve(input.previous ?? disabledUsageSnapshot('antigravity'))
      : import('../providers/antigravity/antigravity-usage-fetcher').then(
          ({ fetchAntigravityRateLimits }) =>
            fetchAntigravityRateLimits({
              signal: input.signal,
              target: input.target,
              networkProxySettings: input.networkProxySettings
            })
        )
  )
  return { gated, stateAtStart, promise }
}
