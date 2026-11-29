import { defineMethod } from '../../../core'
import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'
import {
  requireStructuredCapability,
  requireStructuredCleanupHost
} from '../creation/structured-agent-session-gate'
import { runsForBot } from '../../../../../bots/bot-session-tabs'
import { getStructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { noteStructuredAgentSessionClose } from '../creation/structured-agent-session-close-before-create'
import {
  captureStructuredSessionSurface,
  retireCapturedStructuredSessionSurface
} from '../../../../agent-session/lifecycle/structured-agent-session-close'

export const STRUCTURED_AGENT_SESSION_CLOSE_METHOD = defineMethod({
  // Close only provider/in-memory state, preserving record/journal for future attachment.
  name: 'agentSession.close',
  permission: 'workspace',
  params: OptionsParams,
  handler: async (params, ctx) => {
    requireStructuredCapability(ctx)
    const installedHost = getStructuredAgentSessionHost()
    const recordExists =
      (installedHost?.deps.store.getConversation(params.sessionId) ?? null) !== null
    // Closing a top tab parks persisted chats in background so the workspace sidebar retains them;
    // only deleting the chat removes it from Orca.
    const keepRunning = runsForBot(ctx.runtime.bots, params.sessionId) || recordExists
    // Record close before requiring host so even failed closes fence racing creates.
    if (!keepRunning) {
      noteStructuredAgentSessionClose(params.sessionId, recordExists)
    }
    const host = requireStructuredCleanupHost(ctx)
    const surface = captureStructuredSessionSurface(host, params.sessionId, ctx.runtime)
    try {
      const result = await retireCapturedStructuredSessionSurface(
        host,
        params.sessionId,
        surface,
        ctx.runtime,
        keepRunning
      )
      if (result.error !== undefined) {
        throw result.error
      }
    } finally {
      if (!keepRunning) {
        await host.close(params.sessionId, 'user-close')
      }
    }
    return { ok: true as const }
  }
})
