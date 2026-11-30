import { Pencil } from 'lucide-react-native'
import { STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY } from '../../../../src/shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import { ActionSheetModal } from '../../components/sheets/ActionSheetModal'
import { MobileForkMarkedName } from '../fork/MobileForkMarkedName'
import { mobileForkAccessibleName } from '../fork/mobile-fork-marked-name'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { mobileSessionTabMenuHeader } from './MobileSessionTabMark'
import { getMobileNativeChatCliForkActions } from '../native-chat/history/mobile-native-chat-cli-fork'
import { useMobileAllowAutoCloseActions, workerSubjectOf } from './mobile-worker-auto-close'
import type { MobileSessionController } from '../use-mobile-session-controller'

/** The long-pressed chat tab's actions: continue in a CLI, Allow Auto-Close on a kept worker, close. */
export function MobileAgentSessionTabActionSheet({
  controller,
  workspaceOnPairedHost
}: {
  controller: MobileSessionController
  workspaceOnPairedHost: boolean
}) {
  const t = useMobileTranslation()
  const {
    agentSessionActionTarget: tab,
    setAgentSessionActionTarget,
    setAgentSessionRenameTarget,
    closeWithBulkActions
  } = controller
  const dismiss = () => setAgentSessionActionTarget(null)
  const title = tab?.title || t('session.sheets.chat', 'Chat')
  // A fork's sheet names it with its mark, so its actions are not mistaken for the original's.
  const forked = tab?.forked === true
  const canRename =
    tab != null &&
    controller.client != null &&
    controller.hostCapabilities?.includes(STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY) ===
      true
  const workerActions = useMobileAllowAutoCloseActions(
    controller.client,
    workerSubjectOf(tab ?? undefined)
  )
  return (
    <ActionSheetModal
      visible={tab != null}
      {...mobileSessionTabMenuHeader(tab, controller.terminals, t)}
      groupDestructive
      title={forked ? <MobileForkMarkedName name={title} /> : title}
      titleAccessibilityLabel={forked ? mobileForkAccessibleName(title, t) : undefined}
      actions={[
        ...getMobileNativeChatCliForkActions({
          controller,
          tab,
          workspaceOnPairedHost,
          onDismiss: dismiss,
          t
        }),
        ...(canRename
          ? [
              {
                id: 'rename',
                label: t('session.terminalActionSheetActions.rename', 'Rename'),
                icon: Pencil,
                // Wait for this sheet's native Modal to unmount before presenting the rename drawer (#10331).
                closeBeforePress: true,
                onPress: () => {
                  setAgentSessionRenameTarget(tab)
                }
              }
            ]
          : []),
        ...workerActions,
        ...closeWithBulkActions(tab, dismiss)
      ]}
      onClose={dismiss}
    />
  )
}
