import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { getOwnedAgentBrowserSocketDirectory } from '../browser/agent-browser/helper-process/agent-browser-process-environment'
import type { DesktopCore } from './desktop-core'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentBrowserBridge } from '../browser/agent-browser/agent-browser-bridge'
import type { BrowserClientPageAutomationRpc } from '../browser/client-pages/execution/browser-client-page-automation-runtime'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import {
  DESKTOP_RPC_CALLER,
  LOCAL_CLI_RPC_CALLER
} from '../runtime/rpc/callers/rpc-caller-identity'
import { BrowserExpectedUrlMismatch } from '../../shared/browser/client-hosting/browser-expected-url'
import { BrowserClientPageCommandError } from '../browser/client-pages/execution/browser-client-page-command-failure'
import {
  CUSTOM_ENABLE_MANAGED_BROWSER,
  CUSTOM_ENABLE_MOBILE_EMULATOR
} from '../../shared/custom-build/custom-feature-profile'
import { DEFAULT_RPC_DISPATCH_CONFIG } from '../runtime/rpc/methods/eager-rpc-method-registry'

export type BrowserAutomationStartupNative = {
  createAgentBrowserBridge(
    onSessionTabsChanged: (worktreeId?: string) => void
  ): Promise<AgentBrowserBridge>
  configureBrowserAutomation(executeRpc: BrowserClientPageAutomationRpc): void
}

async function sweepOrphanedAgentBrowserSessionsIfPresent(
  userDataPath: string,
  ensureBridge: () => Promise<AgentBrowserBridge | null>
): Promise<void> {
  if (process.env.ORCA_DISABLE_AGENT_BROWSER_SWEEP === '1') {
    return
  }
  const socketDir = getOwnedAgentBrowserSocketDirectory({
    inheritedEnv: process.env,
    platform: process.platform,
    userDataPath
  })
  if (!socketDir) {
    return
  }
  try {
    if ((await readdir(socketDir)).length === 0) {
      return
    }
    await (await ensureBridge())?.sweepOrphanedSessions()
  } catch {
    // Missing socket directory or transient sweep failure: nothing to reclaim on startup.
  }
}

export function startBrowserAutomation(
  core: DesktopCore,
  runtime: OrcaRuntimeService,
  native: BrowserAutomationStartupNative,
  userDataPath: string
): void {
  if (CUSTOM_ENABLE_MANAGED_BROWSER) {
    runtime.setAgentBrowserBridgeLoader(() =>
      native.createAgentBrowserBridge((worktreeId) =>
        runtime.notifyMobileSessionTabsChanged(worktreeId)
      )
    )
    // Reclaim browser daemons orphaned by prior crashes/SIGKILL without loading the bridge when empty.
    void sweepOrphanedAgentBrowserSessionsIfPresent(userDataPath, () =>
      runtime.ensureAgentBrowserBridge()
    )
    const dispatcher = new RpcDispatcher({ runtime, ...DEFAULT_RPC_DISPATCH_CONFIG })
    native.configureBrowserAutomation(async (method, params, agent, signal) => {
      const response = await dispatcher.dispatch(
        { id: randomUUID(), authToken: 'local-browser-client-automation', method, params },
        // Why: the cursor, glow and tab badge key off an agent caller; relayed people are not one.
        { signal, caller: agent ? LOCAL_CLI_RPC_CALLER : DESKTOP_RPC_CALLER }
      )
      if (!response.ok) {
        const mismatch = BrowserExpectedUrlMismatch.safeParse(response.error.data)
        throw new BrowserClientPageCommandError(response.error.code, {
          expectedUrlMismatch: mismatch.success ? mismatch.data : undefined,
          detail: response.error.message
        })
      }
      return response.result
    })
  }
  if (CUSTOM_ENABLE_MOBILE_EMULATOR) {
    // Only Orca-managed emulator helpers belong to workspaces; external serve-sim stays independent. macOS capability gates live in CLI/runtime.
    runtime.setEmulatorBridgeLoader(async () => {
      const { EmulatorBridge } = await import('../emulator/emulator-bridge')
      const bridge = new EmulatorBridge()
      core.emulatorBridge = bridge
      return bridge
    })
  }
}
