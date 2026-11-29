import { useCallback, type RefObject } from 'react'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { nativeChatMessageToComposerBlocks } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-interrupted-message-edit'
import { returnMobileNativeChatMessageToComposer } from './mobile-native-chat-message-hand-back'

export type MobileNativeChatFocusableInput = { focus: () => void }

/** Build a callback that returns an interrupted user message back to the composer and focuses it. */
export function useMobileNativeChatEditMessage(
  composerScopeKey: string | null | undefined,
  composerInputRef: RefObject<MobileNativeChatFocusableInput | null> | undefined
): ((message: NativeChatMessage) => void) | undefined {
  const editMessage = useCallback(
    (message: NativeChatMessage) => {
      if (!composerScopeKey) {
        return
      }
      returnMobileNativeChatMessageToComposer(
        composerScopeKey,
        `edit-${message.id}`,
        nativeChatMessageToComposerBlocks(message)
      )
      composerInputRef?.current?.focus()
    },
    [composerInputRef, composerScopeKey]
  )
  return composerScopeKey ? editMessage : undefined
}
