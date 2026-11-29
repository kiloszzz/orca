import { createHash } from 'node:crypto'
import {
  isCustomEnabledRateLimitProvider,
  type CustomRateLimitProvider
} from '../../../shared/custom-build/custom-feature-profile'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { SettledProviderResult } from './service-sibling-provider-result'

export const EMPTY_OPENCODE_GO_CONFIG = {
  sessionCookie: '',
  workspaceIdOverride: '',
  apiKey: '',
  apiKeyError: null,
  apiKeyReadSkipped: true
} as const

export const EMPTY_MINIMAX_CONFIG_RESULT: {
  config: {
    sessionCookie: string
    groupId: string
    models: string
    endpoint: 'cn' | 'overseas'
    apiKey: string
  }
  error: null
} = {
  config: {
    sessionCookie: '',
    groupId: '',
    models: '',
    endpoint: 'overseas',
    apiKey: ''
  },
  error: null
}

export const EMPTY_ZCODE_CONFIG_RESULT = {
  config: { apiKey: '', site: 'cn' as const },
  error: null
}

export function unavailableRateLimits(provider: CustomRateLimitProvider): ProviderRateLimits {
  return {
    provider,
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: null,
    status: 'unavailable'
  }
}

export function settleRateLimitPromise(
  promise: Promise<ProviderRateLimits>
): Promise<SettledProviderResult> {
  return promise.then(
    (value) => ({ status: 'fulfilled', value }) as const,
    (reason) => ({ status: 'rejected', reason }) as const
  )
}

export function sha256Hex(value: string): string {
  return value ? createHash('sha256').update(value).digest('hex') : ''
}

export function runGatedProviderPromise(
  provider: CustomRateLimitProvider,
  run: () => Promise<ProviderRateLimits>
): Promise<SettledProviderResult> {
  return isCustomEnabledRateLimitProvider(provider)
    ? settleRateLimitPromise(run())
    : Promise.resolve({ status: 'fulfilled', value: unavailableRateLimits(provider) } as const)
}
