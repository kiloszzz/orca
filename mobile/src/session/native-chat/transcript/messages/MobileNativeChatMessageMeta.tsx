import { Text, View } from 'react-native'
import type { AgentSessionTurnUsage } from '../../../../../../src/shared/agent-session/conversation-context/agent-session-turn-usage'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { nativeChatMessageCopyText } from '../../../../../../src/shared/native-chat/transcript/messages/native-chat-message-copy-text'
import { deriveNativeChatRowContent } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-row-content'
import { MobileNativeChatRewindButton } from '../message-actions/MobileNativeChatRewindButton'
import { MobileNativeChatEditMessageButton } from '../message-actions/MobileNativeChatEditMessageButton'
import { MobileNativeChatResponseActions } from '../message-actions/MobileNativeChatResponseActions'
import { MobileNativeChatTurnUsageBadge } from '../../usage/MobileNativeChatTurnUsageBadge'
import { stylesSheet } from './mobile-native-chat-message-styles'
import { useThemedStyles } from '../../../../theme/themed-styles'

/** A reply's copy, ⋯, and settled per-turn token usage; your own message shows edit/rewind when available. */
export function MobileNativeChatMessageMeta({
  message,
  fontScale,
  rewindable,
  interruptedEditable,
  turnUsage
}: {
  message: NativeChatMessage
  fontScale: number
  rewindable?: true
  interruptedEditable?: true
  turnUsage?: AgentSessionTurnUsage
}): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  if (message.role === 'user') {
    return rewindable || interruptedEditable ? (
      <View style={styles.meta}>
        <View style={styles.metaActions}>
          {interruptedEditable ? <MobileNativeChatEditMessageButton message={message} /> : null}
          {rewindable ? <MobileNativeChatRewindButton itemId={message.id} /> : null}
        </View>
      </View>
    ) : null
  }
  // A row of tool work alone says nothing to act on unless it carries settled per-turn usage.
  const content = deriveNativeChatRowContent(message.blocks)
  const hasContent = content.hasText || content.hasImages
  const showTurnUsage = message.role === 'assistant' && turnUsage !== undefined
  if (!hasContent && !showTurnUsage) {
    return null
  }
  return (
    <View style={[styles.meta, styles.metaReply]}>
      {hasContent ? (
        <View style={styles.metaActions}>
          <MobileNativeChatResponseActions
            message={message}
            copyText={nativeChatMessageCopyText(message)}
          />
        </View>
      ) : null}
      {showTurnUsage ? (
        <>
          {hasContent ? (
            <Text style={styles.metaDot} accessible={false}>
              ·
            </Text>
          ) : null}
          <MobileNativeChatTurnUsageBadge usage={turnUsage} fontScale={fontScale} />
        </>
      ) : null}
    </View>
  )
}
