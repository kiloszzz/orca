import { ZCODE_PLAN_SITE_BASE_URLS } from '../../../shared/agent-accounts/usage-credentials/zcode-plan-sites'
import { isCustomEnabledRateLimitProvider } from '../../../shared/custom-build/custom-feature-profile'
import { prepareAntigravityUsageFetch } from './service-antigravity-usage-fetch'
import { RateLimitServiceFetchPolicy } from './service-fetch-policy'
import {
  EMPTY_MINIMAX_CONFIG_RESULT,
  EMPTY_OPENCODE_GO_CONFIG,
  EMPTY_ZCODE_CONFIG_RESULT,
  runGatedProviderPromise,
  sha256Hex,
  unavailableRateLimits
} from './rate-limit-provider-gating'
import type { FetchAllCyclePrepared } from './full-cycle-prepared'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServiceFullCyclePreparation extends RateLimitServiceFetchPolicy {
  protected async prepareFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<FetchAllCyclePrepared | null> {
    if (signal.aborted) {
      return null
    }
    const enabled = isCustomEnabledRateLimitProvider
    const credentialGenerations = [
      this.opencodeFetchGeneration,
      this.minimaxFetchGeneration,
      this.zcodeFetchGeneration
    ]
    const claudeTarget = this.claudeFetchTarget
    const claudeGeneration = this.claudeFetchGeneration
    const claudeAuthPreparation = enabled('claude')
      ? await this.claudeAuthPreparationResolver?.(claudeTarget)
      : undefined
    if (signal.aborted) {
      return null
    }
    if (enabled('claude')) {
      this.rememberClaudeAuthSnapshot(claudeAuthPreparation, claudeGeneration, claudeTarget)
    }
    const claudeProvenance = claudeAuthPreparation?.provenance ?? 'system'
    const codexTarget = this.codexFetchTarget
    const codexGeneration = this.codexFetchGeneration
    // Gate only Codex, never siblings, when its runtime is skipped (#STA-4422).
    const codexHome = enabled('codex')
      ? await this.resolveCodexHome(codexTarget)
      : { skip: true, homePath: null, readingAccount: undefined }
    const codexFetchGated = !enabled('codex') || codexHome.skip
    const codexHomePath = codexHome.homePath
    const codexProvenance = codexFetchGated
      ? null
      : this.getCodexProvenance(codexTarget, codexHomePath)
    const openCodeGoConfig = enabled('opencode-go')
      ? await this.resolveOpenCodeGoConfig()
      : EMPTY_OPENCODE_GO_CONFIG
    const miniMaxConfigResult = enabled('minimax')
      ? await this.resolveMiniMaxConfig()
      : EMPTY_MINIMAX_CONFIG_RESULT
    const zcodePlanConfigResult = enabled('zcode')
      ? await this.resolveZcodePlanConfig()
      : EMPTY_ZCODE_CONFIG_RESULT
    const grokAuthReadResult = enabled('grok')
      ? (await import('../providers/grok/grok-auth')).readGrokAuthSession()
      : null
    if (signal.aborted) {
      return null
    }
    if (
      claudeGeneration !== this.claudeFetchGeneration ||
      codexGeneration !== this.codexFetchGeneration ||
      credentialGenerations.some(
        (generation, index) =>
          generation !==
          [this.opencodeFetchGeneration, this.minimaxFetchGeneration, this.zcodeFetchGeneration][
            index
          ]
      )
    ) {
      this.fullFetchQueued ??= { force: options?.force ?? false }
      return null
    }
    const previousState = this.state
    const codexStateBeforeFetch =
      previousState.codex?.status === 'fetching' ? null : previousState.codex
    this.grokAuthConfigured = grokAuthReadResult?.status === 'ok'
    const currentConfigHash = `${openCodeGoConfig.sessionCookie}|${openCodeGoConfig.workspaceIdOverride}|${sha256Hex(openCodeGoConfig.apiKey)}|${openCodeGoConfig.apiKeyError ?? ''}`
    const opencodeConfigChanged =
      enabled('opencode-go') && currentConfigHash !== this.lastOpencodeConfigHash
    if (opencodeConfigChanged) {
      this.lastOpencodeConfigHash = currentConfigHash
      this.opencodeFetchGeneration += 1
    }
    const opencodeGeneration = this.opencodeFetchGeneration
    const mm = miniMaxConfigResult.config
    const currentMiniMaxConfigHash = `${mm.sessionCookie}|${mm.groupId}|${mm.models}|${mm.endpoint}|${mm.apiKey}|${miniMaxConfigResult.error ?? ''}`
    const miniMaxConfigChanged =
      enabled('minimax') && currentMiniMaxConfigHash !== this.lastMiniMaxConfigHash
    if (miniMaxConfigChanged) {
      this.lastMiniMaxConfigHash = currentMiniMaxConfigHash
      this.minimaxFetchGeneration += 1
    }
    const miniMaxGeneration = this.minimaxFetchGeneration
    const zcodePlanApiKey = zcodePlanConfigResult.config.apiKey
    const currentZcodeConfigHash = zcodePlanApiKey
      ? `${zcodePlanConfigResult.config.site}|${sha256Hex(zcodePlanApiKey)}`
      : (zcodePlanConfigResult.error ?? '')
    const zcodeConfigChanged =
      enabled('zcode') && currentZcodeConfigHash !== this.lastZcodeConfigHash
    if (zcodeConfigChanged) {
      this.lastZcodeConfigHash = currentZcodeConfigHash
      this.zcodeFetchGeneration += 1
    }
    const zcodeGeneration = this.zcodeFetchGeneration
    const antigravityGeneration = this.antigravityFetchGeneration
    const zcodePlanCredential = zcodePlanApiKey
      ? {
          apiKey: zcodePlanApiKey,
          baseUrl: ZCODE_PLAN_SITE_BASE_URLS[zcodePlanConfigResult.config.site]
        }
      : null
    const fetching = (
      provider: ProviderRateLimits['provider'],
      current: ProviderRateLimits | null,
      reset = false
    ) => (enabled(provider) ? this.withFetchingStatus(reset ? null : current, provider) : current)
    const antigravityFetch = prepareAntigravityUsageFetch({
      signal,
      enabledByMeter: this.antigravityUsageEnabledResolver?.() ?? true,
      force: options?.force,
      shouldSkipAutomated: this.shouldSkipAutomatedFetch('antigravity', previousState.antigravity),
      previous: previousState.antigravity,
      target: this.antigravityFetchTarget,
      networkProxySettings: this.networkProxySettingsResolver?.(),
      withFetching: (current) => this.withFetchingStatus(current, 'antigravity')
    })
    this.updateState({
      ...previousState,
      claude: enabled('claude')
        ? this.claudeStateAtCycleStart(previousState.claude)
        : previousState.claude,
      codex: codexFetchGated
        ? codexStateBeforeFetch
        : this.withFetchingStatus(previousState.codex, 'codex'),
      opencodeGo: fetching('opencode-go', previousState.opencodeGo, opencodeConfigChanged),
      kimi: fetching('kimi', previousState.kimi),
      antigravity: antigravityFetch.stateAtStart,
      minimax: fetching('minimax', previousState.minimax, miniMaxConfigChanged),
      grok: fetching('grok', previousState.grok),
      cursor: fetching('cursor', previousState.cursor),
      zcode: fetching('zcode', previousState.zcode, zcodeConfigChanged)
    })
    // Async Keychain/worker DB reads must not delay other providers.
    const cursorResultPromise = runGatedProviderPromise('cursor', () =>
      Promise.all([
        import('../providers/cursor/cursor-auth'),
        import('../providers/cursor/cursor-fetcher')
      ]).then(async ([{ readCursorAuthSession }, { fetchCursorRateLimits }]) => {
        const authReadResult = await readCursorAuthSession({
          retryLinuxKeyringError: options?.force === true
        })
        this.cursorAuthConfigured = authReadResult.status === 'ok'
        return fetchCursorRateLimits({ signal, authReadResult })
      })
    )
    const zcodeResultPromise = runGatedProviderPromise('zcode', () =>
      zcodePlanConfigResult.error
        ? Promise.resolve(this.getZcodePlanCredentialError(zcodePlanConfigResult.error))
        : import('../providers/zcode/zcode-usage-fetcher').then(({ fetchZcodeRateLimits }) =>
            fetchZcodeRateLimits({ signal, planCredential: zcodePlanCredential })
          )
    )
    const missingWslCodexHome =
      codexFetchGated || codexHomePath ? null : this.getMissingWslCodexHomeResult(codexTarget)
    const grokResultPromise = runGatedProviderPromise('grok', () =>
      grokAuthReadResult
        ? import('../providers/grok/grok-fetcher').then(({ fetchGrokRateLimits }) =>
            fetchGrokRateLimits({ signal, authReadResult: grokAuthReadResult })
          )
        : Promise.resolve(unavailableRateLimits('grok'))
    )
    // Live display does not waive automated Retry-After gates.
    const claudeFetchGated =
      !enabled('claude') ||
      !this.isClaudeOAuthUsageEnabled() ||
      claudeGeneration !== this.claudeFetchGeneration ||
      (!options?.force && this.shouldSkipAutomatedFetch('claude', previousState.claude))
    // A Retry-After hold can expire during preparation, so pace the read from here.
    if (
      !claudeFetchGated &&
      !options?.force &&
      previousState.claude?.usageMetadata?.retryAtMs !== undefined
    ) {
      this.lastActiveFailureRetryAtByProvider.claude = Date.now()
    }
    const [claudeResult, codexResult, opencodeGoResult, kimiResult, miniMaxResult] =
      await Promise.allSettled([
        !enabled('claude')
          ? Promise.resolve(unavailableRateLimits('claude'))
          : claudeFetchGated
            ? Promise.resolve(previousState.claude as ProviderRateLimits)
            : import('../providers/claude/claude-active-usage-fetch').then(
                ({ fetchActiveClaudeRateLimits }) =>
                  fetchActiveClaudeRateLimits({
                    authPreparation: claudeAuthPreparation,
                    allowPtyFallback: this.shouldAllowClaudePtyFallback(claudeAuthPreparation),
                    allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
                    networkProxySettings: this.networkProxySettingsResolver?.(),
                    signal: this.claudeUsageFetchSignal(signal)
                  })
              ),
        codexFetchGated
          ? Promise.resolve(previousState.codex as ProviderRateLimits)
          : (missingWslCodexHome ??
            import('../providers/codex/codex-fetcher').then(({ fetchCodexRateLimits }) =>
              fetchCodexRateLimits({
                codexHomePath,
                readingAccount: codexHome.readingAccount,
                networkProxySettings: this.networkProxySettingsResolver?.(),
                signal
              })
            )),
        enabled('opencode-go')
          ? import('../providers/opencode-go/opencode-go-usage-source-selection').then(
              ({ fetchOpenCodeGoUsage }) =>
                fetchOpenCodeGoUsage({
                  settingsApiKey: openCodeGoConfig.apiKey,
                  // Store/env keys become known only when the fetch resolves them.
                  onApiKeyResolved: (resolution) => {
                    // A credential change invalidates stale in-flight presence results.
                    if (opencodeGeneration !== this.opencodeFetchGeneration) {
                      return
                    }
                    // An undecryptable or briefly unreadable saved key still counts, so the bar stays up.
                    this.openCodeGoApiKeyConfigured =
                      resolution.status === 'found' ||
                      openCodeGoConfig.apiKeyError !== null ||
                      openCodeGoConfig.apiKeyReadSkipped
                  },
                  cookie: openCodeGoConfig.sessionCookie,
                  force: options?.force,
                  workspaceIdOverride: openCodeGoConfig.workspaceIdOverride || undefined,
                  networkProxySettings: this.networkProxySettingsResolver?.(),
                  signal
                })
            )
          : Promise.resolve(unavailableRateLimits('opencode-go')),
        enabled('kimi')
          ? this.fetchKimiWithResolvedHome()
          : Promise.resolve(unavailableRateLimits('kimi')),
        !enabled('minimax')
          ? Promise.resolve(unavailableRateLimits('minimax'))
          : miniMaxConfigResult.error
            ? Promise.resolve(this.getMiniMaxCredentialError(miniMaxConfigResult.error))
            : import('../providers/minimax/minimax-fetcher').then(({ fetchMiniMaxRateLimits }) =>
                fetchMiniMaxRateLimits({
                  cookie: mm.sessionCookie,
                  groupId: mm.groupId,
                  models: mm.models,
                  endpointMode: mm.endpoint,
                  apiKey: mm.apiKey
                })
              )
      ])
    if (signal.aborted) {
      return null
    }
    if (
      openCodeGoConfig.apiKeyError &&
      opencodeGoResult.status === 'fulfilled' &&
      opencodeGoResult.value.status === 'unavailable'
    ) {
      opencodeGoResult.value = {
        ...opencodeGoResult.value,
        error: openCodeGoConfig.apiKeyError,
        status: 'error'
      }
    }
    return {
      claudeTarget,
      claudeGeneration,
      claudeAuthPreparation,
      claudeProvenance,
      codexTarget,
      previousState,
      codexFetchGated,
      codexStateBeforeFetch,
      codexProvenance,
      codexHomePath,
      codexGeneration,
      opencodeConfigChanged,
      opencodeGeneration,
      miniMaxConfigChanged,
      miniMaxGeneration,
      zcodeConfigChanged,
      zcodeGeneration,
      antigravityGeneration,
      antigravityFetchGated: antigravityFetch.gated,
      claudeFetchGated,
      results: [claudeResult, codexResult, opencodeGoResult, kimiResult, miniMaxResult],
      grokResultPromise,
      cursorResultPromise,
      zcodeResultPromise,
      antigravityResultPromise: antigravityFetch.promise
    }
  }
}
