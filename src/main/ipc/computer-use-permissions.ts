import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import { CUSTOM_ENABLE_COMPUTER_USE } from '../../shared/custom-build/custom-feature-profile'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionResetResult,
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../shared/computer/computer-use-permissions-types'
import { computerUsePermissionStatusGate } from '../computer/macos-permissions/macos-computer-use-permission-status-gate'
import { mainI18n } from '../i18n/main-i18n'

function disabledComputerUsePermissionStatus(): ComputerUsePermissionStatusResult {
  return {
    platform: process.platform,
    helperAppPath: null,
    helperUnavailableReason: 'Computer Use is disabled in this build.',
    permissions: [
      { id: 'accessibility', status: 'unsupported' },
      { id: 'screenshots', status: 'unsupported' }
    ]
  }
}

export function registerComputerUsePermissionHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle(
    'computerUsePermissions:openSetup',
    async (
      _event,
      args?: { id?: ComputerUsePermissionId }
    ): Promise<ComputerUsePermissionSetupResult> => {
      if (!CUSTOM_ENABLE_COMPUTER_USE) {
        return {
          platform: process.platform,
          helperAppPath: null,
          permissionId: args?.id,
          openedSettings: false,
          launchedHelper: false
        }
      }
      const { openComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return openComputerUsePermissions(args?.id, {
        locale: mainI18n.resolvedLanguage ?? mainI18n.language
      })
    }
  )
  ipc.handle(
    'computerUsePermissions:getStatus',
    async (): Promise<ComputerUsePermissionStatusResult> =>
      CUSTOM_ENABLE_COMPUTER_USE
        ? computerUsePermissionStatusGate.read()
        : disabledComputerUsePermissionStatus()
  )
  ipc.handle(
    'computerUsePermissions:reset',
    async (): Promise<ComputerUsePermissionResetResult> => {
      if (!CUSTOM_ENABLE_COMPUTER_USE) {
        return { ...disabledComputerUsePermissionStatus(), bundleId: null }
      }
      const { resetComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return resetComputerUsePermissions()
    }
  )
}
