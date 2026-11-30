// Rename chat across open tabs, parked sidebar rows, and Session History on its owning host.
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { normalizeAgentSessionConversationName } from '../../../../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import {
  getRuntimeEnvironmentRevision,
  resolveContinuedRuntimeEnvironmentRevision
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { supportsStructuredAgentSessionRename } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-support'
import { dropLegacyStructuredChatAlias } from '@/runtime/native-chat/naming/structured-chat-rename'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionTabs } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { useAppStore } from '@/store'

type RenameResult = { name: string | null; applied: boolean }

export type OrcaChatRenameTarget =
  | {
      kind: 'chat'
      hostId: ExecutionHostId
      sessionId: string
      currentName: string
      pairingRevision?: number
    }
  | {
      kind: 'terminal'
      tabId: string
      currentName: string
    }

function runtimeEnvironmentOf(hostId: ExecutionHostId): string | null {
  const host = parseRoutableExecutionHostId(hostId)
  return host?.kind === 'runtime' ? host.environmentId : null
}

function findOpenChatTab(hostId: ExecutionHostId, sessionId: string) {
  const state = useAppStore.getState()
  for (const tab of getStructuredAgentSessionTabs(state.unifiedTabsByWorktree)) {
    if (tab.entityId !== sessionId) {
      continue
    }
    const owner = structuredAgentSessionOwnerForTab(state, tab) ?? LOCAL_EXECUTION_HOST_ID
    if (owner === hostId) {
      return tab
    }
  }
  return undefined
}

/** Saves the user's new title on the chat's owning host (or local terminal tab). True on success. */
export async function renameOrcaChat(
  target: OrcaChatRenameTarget,
  rawName: string
): Promise<boolean> {
  const name = normalizeAgentSessionConversationName(rawName)
  if (name === null) {
    toast.error(translate('components.tab.bar.chatRename.empty', "A chat name can't be empty"))
    return false
  }
  if (target.kind === 'terminal') {
    useAppStore.getState().setTabCustomTitle(target.tabId, name)
    return true
  }
  const state = useAppStore.getState()
  const environmentId = runtimeEnvironmentOf(target.hostId)
  const hostLabel = environmentId ? selectExecutionHostDisplayLabel(state, target.hostId) : null
  const callTarget = ipcOrRuntimeTargetForHostId(target.hostId)
  if (!callTarget) {
    toast.error(translate('components.tab.bar.chatRename.failed', "Couldn't rename this chat"))
    return false
  }
  const pairingRevision = environmentId
    ? target.pairingRevision !== undefined
      ? resolveContinuedRuntimeEnvironmentRevision(environmentId, target.pairingRevision)
      : getRuntimeEnvironmentRevision(environmentId)
    : undefined
  if (environmentId && pairingRevision === undefined) {
    toast.error(translate('components.tab.bar.chatRename.failed', "Couldn't rename this chat"))
    return false
  }
  if (!(await supportsStructuredAgentSessionRename(callTarget))) {
    const openTab = findOpenChatTab(target.hostId, target.sessionId)
    if (openTab) {
      useAppStore.getState().setTabCustomLabel(openTab.id, name, { recordInteraction: false })
      return true
    }
    toast.error(
      hostLabel
        ? translate('chats.rename.updateHost', 'Update {{host}} to rename chats', {
            host: hostLabel
          })
        : translate('components.tab.bar.chatRename.failed', "Couldn't rename this chat")
    )
    return false
  }
  try {
    await callStructuredAgentSession<RenameResult>(
      callTarget,
      'agentSession.rename',
      { sessionId: target.sessionId, name },
      pairingRevision !== undefined ? { expectedEnvironmentPairingRevision: pairingRevision } : {}
    )
  } catch (error) {
    console.warn('[orca-chat-rename] rename failed', error)
    toast.error(translate('components.tab.bar.chatRename.failed', "Couldn't rename this chat"))
    return false
  }
  // Drop any legacy tab-level alias so an open tab displays the host-saved conversation name.
  const openTab = findOpenChatTab(target.hostId, target.sessionId)
  if (openTab?.customLabel) {
    await dropLegacyStructuredChatAlias(
      useAppStore.getState,
      openTab,
      openTab.customLabel,
      target.hostId,
      structuredAgentSessionOwnerForTab
    )
  }
  return true
}
