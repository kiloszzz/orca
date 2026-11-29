import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { tuiAgentDisplayName } from '../../../../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import type { MobileNativeChatController } from '../../mobile-native-chat-controller-contract'
import type { MobileNativeChatNoticeView } from './mobile-native-chat-notice-context'

export function useMobileNativeChatNoticeView(args: {
  hostName: string | null
  agent: string
  controller: Pick<
    MobileNativeChatController,
    'nativeChatInterruptedContinue' | 'nativeChatUsageLimit' | 'nativeChatUnresolvedFailureRows'
  >
  onRunInTerminal: (command: string) => void
  onClearSendError: () => void
  onOpenAccounts?: () => void
}): {
  noticeView: MobileNativeChatNoticeView
  continuation: MobileNativeChatController['nativeChatInterruptedContinue']
} {
  const { hostName, agent, controller, onRunInTerminal, onClearSendError, onOpenAccounts } = args
  // Why a ref: rows read this through context, and the route's callback changes every render.
  const runInTerminalRef = useRef(onRunInTerminal)
  useLayoutEffect(() => {
    runInTerminalRef.current = onRunInTerminal
  }, [onRunInTerminal])
  const runInTerminal = useCallback((command: string) => runInTerminalRef.current(command), [])
  const continuation = controller.nativeChatInterruptedContinue
  const noticeView = useMemo<MobileNativeChatNoticeView>(
    () => ({
      hostName,
      ...(agent ? { agentName: tuiAgentDisplayName(agent) ?? agent } : {}),
      onRunInTerminal: runInTerminal,
      usageLimit: controller.nativeChatUsageLimit,
      unresolvedFailureRows: controller.nativeChatUnresolvedFailureRows,
      ...(onOpenAccounts ? { openAccounts: onOpenAccounts } : {}),
      ...(continuation
        ? {
            continuation: {
              ...continuation,
              // A Continue tap is the person's newer action, so it clears the composer's error.
              continueNow: () => {
                onClearSendError()
                continuation.continueNow()
              }
            }
          }
        : {})
    }),
    [
      hostName,
      agent,
      continuation,
      onClearSendError,
      runInTerminal,
      controller.nativeChatUsageLimit,
      controller.nativeChatUnresolvedFailureRows,
      onOpenAccounts
    ]
  )
  return { noticeView, continuation }
}
