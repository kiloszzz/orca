import { powerMonitor } from 'electron'
import { join } from 'node:path'
import { CUSTOM_ENABLE_CONNECTOR_CLOUD } from '../../../shared/custom-build/custom-feature-profile'
import type { ConnectorCloud } from '../../connector-cloud/connector-cloud'
import { installConnectorHost } from '../../connector-cloud/connector-host-install'
import { registerGoogleSetupHandlers } from '../../ipc/google-setup'
import { registerSlackHandOffHandlers } from '../../ipc/slack-hand-off'
import { registerAvatarGenerationHandlers } from '../../avatar-generation/avatar-generation-ipc'
import { browserManager } from '../../browser/guest-lifecycle/manager/browser-manager'
import { installGoogleSetupHostWatch } from '../../google/google-setup-host-watch'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { mainProcessState as state } from '../main-process-state'

/**
 * The desktop's or Electron `orca serve`'s connector, as this process's own Orca account.
 * Created before the window exists, so its sign-in and sign-out hooks always find it.
 */
export function installMainProcessConnectorCloud(serve: boolean): void {
  if (!state.core.runtime || !state.store) {
    return
  }
  const runtime = state.core.runtime
  const userDataPath = getProfileUserDataPath()
  const host = CUSTOM_ENABLE_CONNECTOR_CLOUD
    ? installConnectorHost({
        runtime,
        store: state.store,
        userDataPath,
        kind: serve ? 'serve' : 'desktop',
        isFenced: () => state.isQuitting
      })
    : null
  // `orca serve` runs agents too, with its own offscreen browser or a paired desktop's.
  installGoogleSetupHostWatch(runtime, {
    setStandingDownloadClaim: (resolver) => browserManager.setStandingDownloadClaim(resolver),
    getWorktreeIdForTab: (id) => browserManager.getWorktreeIdForTab(id),
    keyStagingDir: join(userDataPath, 'google-setup-keys')
  })
  if (serve) {
    return
  }
  if (host) {
    powerMonitor.on('resume', host.refreshLinearLogins)
    registerSlackHandOffHandlers(() => runtime.getConnectorCloud())
  }
  registerGoogleSetupHandlers()
  registerAvatarGenerationHandlers(() => runtime.getCommitMessageAgentEnvironmentResolvers())
}

/** This process's connector, for the startup, auth and quit hooks. */
export function mainProcessConnectorCloud(): ConnectorCloud | null {
  return state.core.runtime?.getConnectorCloud() ?? null
}

/** Quit and relaunch: the relay host and the connector stop taking cloud work before teardown. */
export function fenceMainProcessCloudOnQuit(): void {
  state.core.relayHost?.fence()
  mainProcessConnectorCloud()?.fence()
}

// Registered with the relay; like it, the first request waits for the persisted proxy.
export function connectMainProcessConnectorCloud(): void {
  if (!CUSTOM_ENABLE_CONNECTOR_CLOUD) {
    return
  }
  void state.initialProxyApplicationReady.then(() => mainProcessConnectorCloud()?.connect())
}
