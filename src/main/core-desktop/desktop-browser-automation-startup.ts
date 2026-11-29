import { randomUUID } from 'node:crypto'
import type { DesktopCore } from './desktop-core'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentBrowserBridge } from '../browser/agent-browser/agent-browser-bridge'
import type { BrowserClientPageAutomationRpc } from '../browser/client-pages/execution/browser-client-page-automation-runtime'
import { EmulatorBridge } from '../emulator/emulator-bridge'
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
import { ALL_RPC_METHODS } from '../runtime/rpc/methods/rpc-method-registry'

export type BrowserAutomationStartupNative = {
  createAgentBrowserBridge(onSessionTabsChanged: (worktreeId?: string) => void): AgentBrowserBridge
  configureBrowserAutomation(executeRpc: BrowserClientPageAutomationRpc): void
}

export function startBrowserAutomation(
  core: DesktopCore,
  runtime: OrcaRuntimeService,
  native: BrowserAutomationStartupNative
): void {
  if (CUSTOM_ENABLE_MANAGED_BROWSER) {
    const agentBrowserBridge = native.createAgentBrowserBridge((worktreeId) =>
      runtime.notifyMobileSessionTabsChanged(worktreeId)
    )
    runtime.setAgentBrowserBridge(agentBrowserBridge)
    // Reclaim browser daemons orphaned by prior crashes/SIGKILL.
    void agentBrowserBridge.sweepOrphanedSessions()
    const dispatcher = new RpcDispatcher({ runtime, methods: ALL_RPC_METHODS })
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
    core.emulatorBridge = new EmulatorBridge()
    runtime.setEmulatorBridge(core.emulatorBridge)
  }
}
