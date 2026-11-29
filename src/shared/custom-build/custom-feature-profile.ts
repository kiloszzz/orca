import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'

export type CustomRateLimitProvider = ProviderRateLimits['provider']

// Central feature allowlist for this custom build; add an entry back here to re-enable it.
export const CUSTOM_ENABLED_TUI_AGENTS = [
  'codex',
  'antigravity',
  'dsh-acp'
] as const satisfies readonly TuiAgent[]

export const CUSTOM_ENABLED_RATE_LIMIT_PROVIDERS = [
  'codex',
  'antigravity'
] as const satisfies readonly CustomRateLimitProvider[]

export type CustomReviewProvider = 'github' | 'gitlab' | 'bitbucket' | 'azuredevops' | 'gitea'
export const CUSTOM_ENABLED_REVIEW_PROVIDERS = [
  'github'
] as const satisfies readonly CustomReviewProvider[]

export type CustomTaskProvider = 'github' | 'gitlab' | 'linear' | 'jira'
export const CUSTOM_ENABLED_TASK_PROVIDERS = [
  'github'
] as const satisfies readonly CustomTaskProvider[]

export type CustomBotConnectorId = 'slack' | 'linear' | 'github' | 'google' | 'discord' | 'webhooks'
export const CUSTOM_ENABLED_BOT_CONNECTORS = [
  'github'
] as const satisfies readonly CustomBotConnectorId[]

export const CUSTOM_ENABLE_LINEAR_SDK = false
export const CUSTOM_ENABLE_CLAUDE_SDK = false
export const CUSTOM_ENABLE_POSTHOG = false
export const CUSTOM_ENABLE_STAR_NAG = false
export const CUSTOM_ENABLE_CONNECTOR_CLOUD = false
export const CUSTOM_ALLOW_SELF_UPDATE_INSTALL = false

const ENABLED_TUI_AGENT_SET = new Set<string>(CUSTOM_ENABLED_TUI_AGENTS)
const ENABLED_RATE_LIMIT_PROVIDER_SET = new Set<string>(CUSTOM_ENABLED_RATE_LIMIT_PROVIDERS)
const ENABLED_REVIEW_PROVIDER_SET = new Set<string>(CUSTOM_ENABLED_REVIEW_PROVIDERS)
const ENABLED_TASK_PROVIDER_SET = new Set<string>(CUSTOM_ENABLED_TASK_PROVIDERS)
const ENABLED_BOT_CONNECTOR_SET = new Set<string>(CUSTOM_ENABLED_BOT_CONNECTORS)

export function isCustomEnabledTuiAgent(agent: string): boolean {
  return ENABLED_TUI_AGENT_SET.has(agent)
}

export function isCustomEnabledRateLimitProvider(provider: CustomRateLimitProvider): boolean {
  return ENABLED_RATE_LIMIT_PROVIDER_SET.has(provider)
}

export function isCustomEnabledReviewProvider(provider: CustomReviewProvider): boolean {
  return ENABLED_REVIEW_PROVIDER_SET.has(provider)
}

export function isCustomEnabledTaskProvider(provider: CustomTaskProvider): boolean {
  return ENABLED_TASK_PROVIDER_SET.has(provider)
}

export function isCustomEnabledBotConnector(connector: CustomBotConnectorId): boolean {
  return ENABLED_BOT_CONNECTOR_SET.has(connector)
}
