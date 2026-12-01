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
export const CUSTOM_ENABLED_REVIEW_PROVIDERS = [] as const satisfies readonly CustomReviewProvider[]

export type CustomTaskProvider = 'github' | 'gitlab' | 'linear' | 'jira'
export const CUSTOM_ENABLED_TASK_PROVIDERS = [] as const satisfies readonly CustomTaskProvider[]

export type CustomBotConnectorId = 'slack' | 'linear' | 'github' | 'google' | 'discord' | 'webhooks'
export const CUSTOM_ENABLED_BOT_CONNECTORS = [] as const satisfies readonly CustomBotConnectorId[]

export const CUSTOM_ENABLE_LINEAR_SDK = false
export const CUSTOM_ENABLE_CLAUDE_SDK = false
export const CUSTOM_ENABLE_POSTHOG = false
export const CUSTOM_ENABLE_STAR_NAG = false
export const CUSTOM_ENABLE_CONNECTOR_CLOUD = false
export const CUSTOM_ALLOW_SELF_UPDATE_INSTALL = false
export const CUSTOM_ENABLE_BOTS = false
export const CUSTOM_ENABLE_HOSTED_REVIEW = false
export const CUSTOM_SHOW_COMMITTED_BRANCH_DIFF = false
export const CUSTOM_ENABLE_MOBILE_EMULATOR = false
export const CUSTOM_ENABLE_MANAGED_BROWSER = false
export const CUSTOM_ENABLE_PLUGINS = false
export const CUSTOM_ENABLE_ARTIFACTS_AND_SHARING = false
export const CUSTOM_SHOW_SETUP_GUIDE = false
export const CUSTOM_SHOW_STATS_SETTINGS = false
export const CUSTOM_SHOW_AI_ACCOUNTS_SETTINGS = false
export const CUSTOM_ENABLE_QUICK_COMMANDS = false
export const CUSTOM_ENABLE_FLOATING_WORKSPACE = false
export const CUSTOM_ENABLE_WORKSPACE_CLEANUP = false
export const CUSTOM_SHOW_PRIVACY_SETTINGS = false
export const CUSTOM_SHOW_ADVANCED_SETTINGS = false
export const CUSTOM_SHOW_EXPERIMENTAL_SETTINGS = false
export const CUSTOM_LOCK_EXPERIMENTAL_WORKTREE_CARDS = true
export const CUSTOM_ENABLE_COMPUTER_USE = false
export const CUSTOM_ENABLE_UPDATE_CHECKS = false
export const CUSTOM_ENABLE_SOURCE_CONTROL_UI = false
export const CUSTOM_SHOW_EDITOR_SETTINGS = false
export const CUSTOM_SHOW_INPUT_SETTINGS = false
export const CUSTOM_SHOW_AUTOMATIONS_SETTINGS = false
export const CUSTOM_SHOW_ORCHESTRATION_SETTINGS = false
export const CUSTOM_SHOW_MACOS_PERMISSIONS_SETTINGS = false
export const CUSTOM_MERGE_SESSION_SEARCH_INTO_GENERAL = true
export const CUSTOM_FORCE_DIRECT_LINK_CLICK_OPEN = true
export const CUSTOM_SIMPLIFY_LOW_FREQ_SETTINGS = true
export const CUSTOM_SHOW_SHORTCUTS_SETTINGS = false
export const CUSTOM_MERGE_CHAT_SETTINGS = true
export const CUSTOM_MERGE_MOBILE_INTO_REMOTE = true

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
