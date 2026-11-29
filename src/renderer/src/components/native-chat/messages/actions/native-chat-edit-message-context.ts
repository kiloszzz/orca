import { createContext } from 'react'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'

export type NativeChatEditMessageAction = (message: NativeChatMessage) => void

export const NativeChatEditMessageContext = createContext<NativeChatEditMessageAction | undefined>(
  undefined
)
