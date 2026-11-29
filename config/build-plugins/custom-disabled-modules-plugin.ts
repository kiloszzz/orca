import { relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import {
  CUSTOM_ENABLED_REVIEW_PROVIDERS,
  CUSTOM_ENABLED_TASK_PROVIDERS,
  CUSTOM_ENABLE_ARTIFACTS_AND_SHARING,
  CUSTOM_ENABLE_BOTS,
  CUSTOM_ENABLE_FLOATING_WORKSPACE,
  CUSTOM_ENABLE_HOSTED_REVIEW,
  CUSTOM_ENABLE_MANAGED_BROWSER,
  CUSTOM_ENABLE_MOBILE_EMULATOR,
  CUSTOM_ENABLE_PLUGINS,
  CUSTOM_ENABLE_QUICK_COMMANDS,
  CUSTOM_ENABLE_STAR_NAG,
  CUSTOM_ENABLE_WORKSPACE_CLEANUP,
  CUSTOM_SHOW_ADVANCED_SETTINGS,
  CUSTOM_SHOW_AI_ACCOUNTS_SETTINGS,
  CUSTOM_SHOW_EXPERIMENTAL_SETTINGS,
  CUSTOM_SHOW_PRIVACY_SETTINGS,
  CUSTOM_SHOW_SETUP_GUIDE,
  CUSTOM_SHOW_STATS_SETTINGS,
  isCustomEnabledTuiAgent
} from '../../src/shared/custom-build/custom-feature-profile'

const REPO_ROOT = resolve('.')
const RENDERER_COMPONENTS_PREFIX = 'src/renderer/src/components/'
const STUB_PREFIX = '\0orca-custom-disabled-module:'
const STUB_SUFFIX = '.js'
const DEFAULT_NULL_COMPONENT = 'export default function DisabledModule() { return null }\n'

function namedNullComponent(...names: string[]): string {
  return `${names.map((name) => `export function ${name}() { return null }`).join('\n')}\n`
}

function addStubs(
  target: Map<string, string>,
  enabled: boolean,
  prefix: string,
  entries: Record<string, string>
): void {
  if (enabled) {
    return
  }
  for (const [subpath, code] of Object.entries(entries)) {
    target.set(`${prefix}${subpath}`, code)
  }
}

function buildDisabledRendererModuleStubs(): Map<string, string> {
  const stubs = new Map<string, string>()
  const add = (enabled: boolean, entries: Record<string, string>): void => {
    addStubs(stubs, enabled, RENDERER_COMPONENTS_PREFIX, entries)
  }

  add(CUSTOM_ENABLED_TASK_PROVIDERS.length > 0, {
    'task-page/TaskPage.tsx': DEFAULT_NULL_COMPONENT,
    'settings/tasks/TasksPane.tsx': namedNullComponent('TasksPane'),
    'settings/skills/linear/LinearAgentSkillPane.tsx': namedNullComponent('LinearAgentSkillPane')
  })

  add(CUSTOM_ENABLED_REVIEW_PROVIDERS.length > 0 || CUSTOM_ENABLED_TASK_PROVIDERS.length > 0, {
    'settings/integrations/IntegrationsPane.tsx': namedNullComponent('IntegrationsPane')
  })

  add(CUSTOM_ENABLE_HOSTED_REVIEW, {
    'right-sidebar/hosted-review/folder-checks/FolderWorkspacePrChecksPanel.tsx':
      DEFAULT_NULL_COMPONENT
  })

  // Cuts bot mascot Lottie bundles (~4 MB JSON) and bot panels when bots are disabled.
  add(CUSTOM_ENABLE_BOTS, {
    'bots/bot-outfit-art.ts': [
      'export function allowOutfitReadsAgain() {}',
      'export function outfitFiles() { return {} }',
      'export async function readBotOutfitArt() { return null }',
      'export function useBotOutfitLayers() { return {} }',
      'export function useBotOutfitLargeArt() { return {} }'
    ].join('\n'),
    'bots/avatar-generation-capability-store.ts': [
      'export function avatarGenerationApi() { return null }',
      'export function refreshAvatarCapability() {}',
      'export function setAvatarAgentStatus() {}',
      'export function readAvatarCapability() { return null }',
      'export function useAvatarCapability() { return null }',
      'export function usePrefetchAvatarCapability() {}'
    ].join('\n'),
    'bots/use-bot-slack-icons.ts': [
      'export function publishBotSlackIcon() {}',
      'export function withSlackIconPublish(save) { return save }',
      'export function useBotSlackIcons() {}'
    ].join('\n'),
    'bots/BotActivityPanel.tsx': DEFAULT_NULL_COMPONENT,
    'bots/BotConnectorsPanel.tsx': DEFAULT_NULL_COMPONENT,
    'bots/BotChatsPanel.tsx': DEFAULT_NULL_COMPONENT,
    'bots/hand-to-bot/HandToBotFlow.tsx': namedNullComponent('HandToBotFlow'),
    'bots/templates/BotTemplatesDialog.tsx': DEFAULT_NULL_COMPONENT,
    'bots/sharing/BotShareReceiveFlow.tsx': namedNullComponent('BotShareReceiveFlow'),
    'bots/github/GitHubInstallMount.tsx': namedNullComponent('GitHubInstallMount'),
    'settings/bots/settings-bots-section-renderer.tsx': namedNullComponent(
      'renderBotsSettingsSections'
    ),
    'settings/bots/SharedLinksSettingsPane.tsx': namedNullComponent('SharedLinksSettingsPane')
  })

  add(CUSTOM_ENABLE_PLUGINS, {
    'right-sidebar/plugin-panels/PluginPanel.tsx': DEFAULT_NULL_COMPONENT,
    'plugins/view/PluginShotReplayMount.tsx': namedNullComponent('PluginShotReplayMount'),
    'plugins/dialogs/PluginUpdateReviewHost.tsx': namedNullComponent('PluginUpdateReviewHost'),
    'plugins/dialogs/PluginInstallTrustDialog.tsx': namedNullComponent(
      'PluginInstallTrustDialog',
      'PluginInstallTrustDialogHost'
    ),
    'plugins/list/PluginsSettingsSection.tsx': namedNullComponent('PluginsSettingsSection')
  })

  add(CUSTOM_ENABLE_MANAGED_BROWSER, {
    'browser-pane/assemble-chrome/BrowserPaneOverlayLayer.tsx': `${namedNullComponent('RetainedBrowserPaneOverlayLayer')}${DEFAULT_NULL_COMPONENT}`,
    'browser-pane/page-prompts/browser-webauthn-account-dialog.tsx': namedNullComponent(
      'BrowserWebAuthnAccountDialog'
    ),
    'browser-pane/page-prompts/browser-extension-install-dialog.tsx': namedNullComponent(
      'BrowserExtensionInstallDialog'
    ),
    'browser-pane/page-prompts/browser-page-prompts.tsx': [
      'export async function askBrowserPagePrompt() { return null }',
      'export function reportBrowserPagePromptFailed() {}',
      'export function BrowserPagePrompts() { return null }'
    ].join('\n'),
    'browser-pane/remote-host-control/RemoteHostBrowserControlNoticeHost.tsx': namedNullComponent(
      'RemoteHostBrowserControlNoticeHost'
    ),
    'settings/browser/BrowserPane.tsx': namedNullComponent('BrowserPane'),
    'settings/browser/use/BrowserUsePane.tsx': namedNullComponent('BrowserUseSetup')
  })

  add(CUSTOM_ENABLE_MOBILE_EMULATOR, {
    'emulator-pane/EmulatorPaneOverlayLayer.tsx': DEFAULT_NULL_COMPONENT,
    'settings/mobile/emulator/MobileEmulatorSettingsPane.tsx': namedNullComponent(
      'MobileEmulatorSettingsPane'
    )
  })

  add(CUSTOM_ENABLE_ARTIFACTS_AND_SHARING, {
    'artifacts/ArtifactsPage.tsx': DEFAULT_NULL_COMPONENT,
    'settings/artifacts/ArtifactsSettingsPane.tsx': namedNullComponent('ArtifactsSettingsPane')
  })

  add(isCustomEnabledTuiAgent('claude'), {
    'provider-accounts/claude/ClaudeAccountSwitchDialog.tsx': DEFAULT_NULL_COMPONENT
  })

  add(CUSTOM_SHOW_SETUP_GUIDE, {
    'setup-guide/SetupGuideModal.tsx': DEFAULT_NULL_COMPONENT,
    'setup-guide/SetupGuideTelemetryObserver.tsx': namedNullComponent(
      'SetupGuideTelemetryObserver'
    ),
    'settings/setup-guide/SettingsSetupGuidePane.tsx': namedNullComponent('SettingsSetupGuidePane')
  })

  add(CUSTOM_ENABLE_STAR_NAG, {
    'star-nag/StarNagToastHost.tsx': namedNullComponent('StarNagToastHost'),
    'star-nag/StarNagAgentValueMomentObserver.tsx': namedNullComponent(
      'StarNagAgentValueMomentObserver'
    )
  })

  add(CUSTOM_ENABLE_WORKSPACE_CLEANUP, {
    'workspace-cleanup/WorkspaceCleanupDialog.tsx': DEFAULT_NULL_COMPONENT,
    'settings/workspace-cleanup/WorkspaceCleanupSettingsPane.tsx': namedNullComponent(
      'WorkspaceCleanupSettingsPane'
    )
  })

  add(CUSTOM_ENABLE_FLOATING_WORKSPACE, {
    'floating-terminal/FloatingTerminalPanel.tsx': namedNullComponent('FloatingTerminalPanel'),
    'settings/floating-workspaces/FloatingWorkspacePane.tsx': [
      "export function getFloatingWorkspaceDirectoryInputValue() { return '' }",
      'export function FloatingWorkspacePane() { return null }'
    ].join('\n')
  })

  add(CUSTOM_ENABLE_QUICK_COMMANDS, {
    'settings/quick-commands/QuickCommandsPane.tsx': [
      'export function shouldOpenQuickCommandAddIntent() { return false }',
      "export function getAvailableQuickCommandHostId() { return '' }",
      'export function isQuickCommandEditorHostCurrent() { return false }',
      'export function shouldShowQuickCommandsRefreshError() { return false }',
      'export function QuickCommandsPane() { return null }'
    ].join('\n')
  })

  add(CUSTOM_SHOW_STATS_SETTINGS, {
    'stats/StatsPane.tsx': [
      'export function getStatsPaneSearchEntries() { return [] }',
      'export function StatsPane() { return null }'
    ].join('\n')
  })

  add(CUSTOM_SHOW_AI_ACCOUNTS_SETTINGS, {
    'settings/accounts/AccountsPane.tsx': namedNullComponent('AccountsPane')
  })

  add(CUSTOM_SHOW_PRIVACY_SETTINGS, {
    'settings/privacy/PrivacyPane.tsx': [
      'export function isEnvBlocked() { return false }',
      "export function envVarNameForReason() { return '' }",
      'export function computeBlockedReason() { return null }',
      'export function PrivacyPane() { return null }'
    ].join('\n')
  })

  add(CUSTOM_SHOW_ADVANCED_SETTINGS, {
    'settings/advanced/AdvancedPane.tsx': namedNullComponent('AdvancedPane')
  })

  add(CUSTOM_SHOW_EXPERIMENTAL_SETTINGS, {
    'settings/advanced/ExperimentalPane.tsx': namedNullComponent('ExperimentalPane')
  })

  return stubs
}

function buildDisabledMainModuleStubs(): Map<string, string> {
  const stubs = new Map<string, string>()

  addStubs(stubs, CUSTOM_ENABLE_PLUGINS, 'src/main/', {
    'startup/plugin-startup/main-process-plugins.ts':
      'export async function initializeMainProcessPlugins() {}\n'
  })

  return stubs
}

function isLocalImportSpecifier(source: string): boolean {
  return (
    source.startsWith('.') ||
    source.startsWith('/') ||
    source.startsWith('@/') ||
    source.startsWith('@renderer/')
  )
}

function createDisabledModulesPlugin(name: string, stubs: Map<string, string>): Plugin {
  return {
    name,
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (
        stubs.size === 0 ||
        !importer ||
        source.startsWith('\0') ||
        !isLocalImportSpecifier(source)
      ) {
        return null
      }
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!resolved || resolved.external || resolved.id.startsWith('\0')) {
        return null
      }
      const filePath = resolved.id.split('?')[0] ?? resolved.id
      const relativePath = relative(REPO_ROOT, filePath).split(sep).join('/')
      if (!stubs.has(relativePath)) {
        return null
      }
      return `${STUB_PREFIX}${relativePath}${STUB_SUFFIX}`
    },
    load(id) {
      if (!id.startsWith(STUB_PREFIX) || !id.endsWith(STUB_SUFFIX)) {
        return null
      }
      const relativePath = id.slice(STUB_PREFIX.length, -STUB_SUFFIX.length)
      return stubs.get(relativePath) ?? null
    }
  }
}

/** Replaces disabled feature modules with minimal stubs during bundling without deleting upstream source. */
export function createCustomDisabledRendererModulesPlugin(): Plugin {
  return createDisabledModulesPlugin(
    'orca-custom-disabled-renderer-modules',
    buildDisabledRendererModuleStubs()
  )
}

/** Replaces disabled desktop-main entry modules with no-op stubs during bundling. */
export function createCustomDisabledMainModulesPlugin(): Plugin {
  return createDisabledModulesPlugin(
    'orca-custom-disabled-main-modules',
    buildDisabledMainModuleStubs()
  )
}
