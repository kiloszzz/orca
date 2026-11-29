import { join } from 'node:path'
import { app } from 'electron'
import { pluginHostVersion } from '../../../shared/plugins/installation/plugin-host-version'
import type { DesktopCore } from '../../core-desktop/desktop-core'
import type { Store } from '../../persistence/loading-store/store'
import { PluginService } from '../../plugins/plugin-service'
import { PluginKillListService } from '../../plugins/catalog/plugin-kill-list-service'
import { PluginInstallStatsService } from '../../plugins/catalog/plugin-install-stats-service'
import { PluginMarketplaceService } from '../../plugins/catalog/plugin-marketplace-service'
import { PluginMarketplaceInstaller } from '../../plugins/catalog/plugin-marketplace-installer'
import { PluginImageCache } from '../../plugins/media/plugin-image-cache'
import { getPluginsDataDir } from '../../plugins/discovery/plugin-discovery'
import { bundledPluginRootForApp } from '../../plugins/bootstrap/plugin-bundled-bootstrap'
import { getPluginDesktopFrameServices } from '../../plugins/panels/desktop-actions/plugin-frame-desktop-services'
import { PluginStatusBarState } from '../../plugins/status-bar/plugin-status-bar-state'
import { createDesktopPluginAppearance } from '../../plugins/appearance/desktop-plugin-appearance'
import { bindPluginEditorTypography } from '../../plugins/appearance/plugin-editor-typography'
import { setPluginServiceForRpc } from '../../runtime/rpc/methods/plugins/plugins'
import { setPluginInstallServicesForRpc } from '../../runtime/rpc/methods/plugins/plugin-install-methods'

/** Registers inert plugin services when the plugin system is disabled in a custom build. */
export function initializeDisabledMainProcessPlugins(core: DesktopCore, store: Store): void {
  const pluginsDataDir = getPluginsDataDir(app.getPath('userData'))
  const imageCache = new PluginImageCache(join(pluginsDataDir, 'image-cache'))
  const hostVersion = pluginHostVersion(app.getVersion())
  core.pluginKillListService = new PluginKillListService({ pluginsDataDir })
  core.pluginInstallStatsService = new PluginInstallStatsService({
    pluginsDataDir,
    isFetchAllowed: () => false
  })
  core.pluginMarketplaceService = new PluginMarketplaceService({
    imageCache,
    pluginsDataDir,
    getKillListEntry: () => null,
    hostVersion,
    getTeamCapabilities: () => undefined
  })
  core.pluginMarketplaceInstaller = new PluginMarketplaceInstaller({
    marketplace: core.pluginMarketplaceService,
    userDataPath: app.getPath('userData'),
    hostVersion,
    blockedPluginReason: () => null,
    imageCache,
    revokeConsent: () => Promise.resolve()
  })
  core.pluginService = new PluginService({
    userDataPath: app.getPath('userData'),
    hostVersion,
    isPluginSystemEnabled: () => false,
    getDisabledPlugins: () => [],
    getRequiredPlugins: () => [],
    getCatalogManagingTeams: () => [],
    getPluginConsents: () => ({}),
    getDevPluginPaths: () => [],
    getKeybindings: () => ({}),
    getPluginKillListEntry: () => null,
    hostEntryPath: '',
    getDesktopFrameServices: getPluginDesktopFrameServices,
    statusBar: new PluginStatusBarState(),
    appearance: createDesktopPluginAppearance(store, () => core.pluginService),
    editorTypography: bindPluginEditorTypography(store, () => core.pluginService),
    bundledPluginRoot: bundledPluginRootForApp(app)
  })
  setPluginServiceForRpc(core.pluginService)
  setPluginInstallServicesForRpc({
    pluginService: core.pluginService,
    catalogs: {
      marketplace: core.pluginMarketplaceService,
      installer: core.pluginMarketplaceInstaller
    },
    applyConsent: () => Promise.resolve(),
    store
  })
}
