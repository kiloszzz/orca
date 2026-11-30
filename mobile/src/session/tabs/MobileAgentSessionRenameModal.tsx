import { BottomDrawer } from '../../components/bottom-drawer/BottomDrawer'
import { TextInputSheetContent } from '../../components/sheets/TextInputModal'
import { useDraftRenameSheet } from '../../components/rename/use-draft-rename-sheet'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useHostDisplay } from '../../host-descriptors/use-host-display'
import { useHostProfile } from '../../host-catalog/use-host-profile'
import {
  defineHostMutation,
  useHostMutation,
  type HostMutationPhase
} from '../../query/host-mutation'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { normalizeAgentSessionConversationName } from '../../../../src/shared/agent-session/conversation-naming/agent-session-conversation-name'
import { callAgentSession } from '../native-chat/agent-session/mobile-structured-agent-session-rpc'
import type { MobileSessionController } from '../use-mobile-session-controller'

type RenameResult = { name: string | null; applied: boolean }

async function sendAgentSessionRename(
  client: RpcClient,
  vars: { sessionId: string; name: string }
): Promise<void> {
  await callAgentSession<RenameResult>(client, 'agentSession.rename', vars)
}

const agentSessionRename = defineHostMutation({
  offline: 'draft',
  send: sendAgentSessionRename,
  // Renaming is idempotent, so a lost reply settles by sending the same title again.
  confirm: sendAgentSessionRename
})

export function MobileAgentSessionRenameModal({
  controller
}: {
  controller: Pick<
    MobileSessionController,
    | 'hostId'
    | 'client'
    | 'agentSessionRenameTarget'
    | 'setAgentSessionRenameTarget'
    | 'setSessionTabs'
    | 'sessionTabsRef'
  >
}) {
  const t = useMobileTranslation()
  const {
    hostId,
    client,
    agentSessionRenameTarget: target,
    setAgentSessionRenameTarget,
    setSessionTabs,
    sessionTabsRef
  } = controller
  const renameWrite = useHostMutation(agentSessionRename, { hostId, client })

  async function handleRename(
    value: string,
    onPhase?: (phase: HostMutationPhase) => void
  ): Promise<void> {
    if (!target) {
      return
    }
    const name = normalizeAgentSessionConversationName(value)
    if (name === null) {
      throw new Error(t('session.sheets.chatNameEmpty', "A chat name can't be empty"))
    }
    await renameWrite.mutate({ sessionId: target.sessionId, name }, { onPhase })
    setSessionTabs((prev) => {
      const next = prev.map((entry) =>
        entry.type === 'agent-session' && entry.sessionId === target.sessionId
          ? { ...entry, title: name }
          : entry
      )
      sessionTabsRef.current = next
      return next
    })
    setAgentSessionRenameTarget((current) => (current === target ? null : current))
  }

  const sheet = useDraftRenameSheet({
    draftKey: target ? `chat-rename:${hostId}:${target.sessionId}` : null,
    currentName: target?.title ?? '',
    blockedOffline: renameWrite.blockedOffline,
    hostName: useHostDisplay(useHostProfile(hostId)).title,
    failureMessage: (reason) =>
      t('session.sheets.renameChatFailed', "Couldn't rename the chat. {{reason}}", { reason }),
    rename: handleRename
  })

  return (
    <BottomDrawer visible={target != null} onClose={() => setAgentSessionRenameTarget(null)}>
      <TextInputSheetContent
        title={t('session.sheets.renameChat', 'Rename chat')}
        placeholder={t('session.sheets.chatName', 'Chat name')}
        {...sheet.sheetProps}
        onSubmit={(title) => void sheet.submit(title)}
        onCancel={() => setAgentSessionRenameTarget(null)}
      />
    </BottomDrawer>
  )
}
