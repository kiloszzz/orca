import { createRequire } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'

const require = createRequire(import.meta.url)
const {
  CUSTOM_ENABLED_REVIEW_PROVIDERS,
  CUSTOM_ENABLED_TASK_PROVIDERS,
  CUSTOM_ENABLE_BOTS,
  CUSTOM_ENABLE_CONNECTOR_CLOUD,
  CUSTOM_ENABLE_MANAGED_BROWSER,
  CUSTOM_ENABLE_MOBILE_EMULATOR,
  CUSTOM_ENABLE_PLUGINS
} = require('../../../../src/shared/custom-build/custom-feature-profile.ts')

const ROOT = join(import.meta.dirname, '../../..', '..')
const RPC_METHODS_PREFIX = 'src/main/runtime/rpc/methods/'
const STUB_NAMESPACE = 'orca-custom-disabled-orcad'

function emptyMethodArray(exportName) {
  return `export const ${exportName} = []\n`
}

function addMethodStubs(target, enabled, entries) {
  if (enabled) {
    return
  }
  for (const [subpath, exportName] of Object.entries(entries)) {
    target.set(`${RPC_METHODS_PREFIX}${subpath}`, emptyMethodArray(exportName))
  }
}

function buildDisabledOrcadStubs() {
  const stubs = new Map()

  if (!CUSTOM_ENABLE_CONNECTOR_CLOUD) {
    stubs.set(
      'src/main/orcad/orcad-connector.ts',
      'export function installOrcadConnector() { return { connect() {} } }\n'
    )
  }

  // Keep BOT_METHODS (bots.list) and MCP_SERVER_* intact for paired clients; prune leaf handlers only.
  addMethodStubs(stubs, CUSTOM_ENABLE_BOTS, {
    'google.ts': 'GOOGLE_METHODS',
    'google-read.ts': 'GOOGLE_READ_METHODS',
    'google-files.ts': 'GOOGLE_FILES_METHODS',
    'google-write.ts': 'GOOGLE_WRITE_METHODS',
    'bots-google-setup-saved-key.ts': 'GOOGLE_SETUP_SAVED_KEY_METHODS',
    'bots-composio-events.ts': 'BOT_COMPOSIO_EVENTS_METHODS',
    'bots-share-receive.ts': 'BOT_SHARE_RECEIVE_METHODS',
    'bots-share.ts': 'BOT_SHARE_METHODS',
    'bots-templates.ts': 'BOT_TEMPLATE_METHODS',
    'bots-import.ts': 'BOT_IMPORT_METHODS',
    'bots-linear.ts': 'BOT_LINEAR_METHODS',
    'bots-github.ts': 'BOT_GITHUB_METHODS',
    'bots-connect.ts': 'BOT_CONNECT_METHODS',
    'bots-slack.ts': 'BOT_SLACK_METHODS',
    'bots-items.ts': 'BOT_ITEMS_METHODS',
    'bots-work.ts': 'BOT_WORK_METHODS',
    'bots-tools-host-mcp.ts': 'BOT_TOOLS_HOST_MCP_METHODS',
    'bot-groups.ts': 'BOT_GROUP_METHODS',
    'bots-look-around.ts': 'BOT_LOOK_AROUND_METHODS',
    'bots-tidy-up.ts': 'BOT_TIDY_UP_METHODS',
    'bots-access.ts': 'BOT_ACCESS_METHODS',
    'webhooks.ts': 'WEBHOOK_METHODS'
  })

  addMethodStubs(stubs, CUSTOM_ENABLE_MANAGED_BROWSER, {
    'browser/browser-core.ts': 'BROWSER_CORE_METHODS',
    'browser/browser-identity-rpc.ts': 'BROWSER_IDENTITY_METHODS',
    'browser/browser-screencast.ts': 'BROWSER_SCREENCAST_METHODS',
    'browser/browser-grab.ts': 'BROWSER_GRAB_METHODS',
    'browser/browser-extras.ts': 'BROWSER_EXTRA_METHODS',
    'browser/browser-client-host.ts': 'BROWSER_CLIENT_HOST_METHODS',
    'browser/desktop-browser-bridge.ts': 'DESKTOP_BROWSER_BRIDGE_RPC_METHODS',
    'browser/browser-client-file-channel.ts': 'BROWSER_CLIENT_FILE_CHANNEL_METHODS',
    'browser/browser-network-tunnel.ts': 'BROWSER_NETWORK_TUNNEL_METHODS'
  })

  addMethodStubs(stubs, CUSTOM_ENABLE_MOBILE_EMULATOR, {
    'emulator/emulator.ts': 'EMULATOR_METHODS'
  })

  addMethodStubs(stubs, CUSTOM_ENABLED_TASK_PROVIDERS.length > 0, {
    'integrations/linear/linear.ts': 'LINEAR_METHODS',
    'integrations/linear/linear-agent-access.ts': 'LINEAR_AGENT_ACCESS_METHODS',
    'integrations/jira/jira.ts': 'JIRA_METHODS'
  })

  addMethodStubs(stubs, CUSTOM_ENABLED_REVIEW_PROVIDERS.length > 0, {
    'source-control/gitlab/gitlab.ts': 'GITLAB_METHODS',
    'source-control/bitbucket/bitbucket.ts': 'BITBUCKET_METHODS'
  })

  // Keep PLUGIN_METHODS (plugins.list) intact for paired clients; prune disabled dev/view handlers only.
  addMethodStubs(stubs, CUSTOM_ENABLE_PLUGINS, {
    'plugins/plugin-view.ts': 'PLUGIN_VIEW_METHODS',
    'plugins/plugin-dev-emit.ts': 'PLUGIN_DEV_EMIT_METHODS',
    'plugins/plugin-dev-request.ts': 'PLUGIN_DEV_REQUEST_METHODS'
  })

  return stubs
}

const DISABLED_ORCAD_STUBS = buildDisabledOrcadStubs()

/** Replaces verified leaf disabled feature modules with empty stubs in orcad esbuild bundles. */
export const customDisabledOrcadModules = {
  name: 'custom-disabled-orcad-modules',
  setup(pluginBuild) {
    if (DISABLED_ORCAD_STUBS.size === 0) {
      return
    }
    pluginBuild.onResolve({ filter: /^\./ }, (args) => {
      if (!args.resolveDir) {
        return null
      }
      const candidate = resolve(args.resolveDir, args.path)
      const withExtension = candidate.endsWith('.ts') ? candidate : `${candidate}.ts`
      const relativePath = relative(ROOT, withExtension).split(sep).join('/')
      if (!DISABLED_ORCAD_STUBS.has(relativePath)) {
        return null
      }
      return { path: relativePath, namespace: STUB_NAMESPACE }
    })
    pluginBuild.onLoad({ filter: /.*/, namespace: STUB_NAMESPACE }, (args) => {
      const contents = DISABLED_ORCAD_STUBS.get(args.path)
      if (!contents) {
        return null
      }
      return { contents, loader: 'js' }
    })
  }
}
