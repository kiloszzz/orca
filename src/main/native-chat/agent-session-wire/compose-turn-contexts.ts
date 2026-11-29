// Chains multiple host turn contexts cleanly so bot sessions and regular workspace sessions stay decoupled.
import type { StructuredAgentSessionTurnContext } from './structured-agent-session-turn-context'

export function composeStructuredAgentSessionTurnContexts(
  primary: StructuredAgentSessionTurnContext | undefined,
  secondary: StructuredAgentSessionTurnContext | undefined
): StructuredAgentSessionTurnContext | undefined {
  if (!primary) {
    return secondary
  }
  if (!secondary) {
    return primary
  }
  return {
    plan: async (sessionId, message, held) => {
      const fromPrimary = await primary.plan(sessionId, message, held)
      if (fromPrimary) {
        return fromPrimary
      }
      return secondary.plan(sessionId, message, held)
    },
    launchUpdate: async (sessionId, held) => {
      const fromPrimary = await primary.launchUpdate?.(sessionId, held)
      if (fromPrimary) {
        return fromPrimary
      }
      return (await secondary.launchUpdate?.(sessionId, held)) ?? null
    },
    launchedInstructions: (sessionId) =>
      primary.launchedInstructions?.(sessionId) ??
      secondary.launchedInstructions?.(sessionId) ??
      null,
    mentions: async (sessionId, message) => {
      const fromPrimary = await primary.mentions?.(sessionId, message)
      if (fromPrimary) {
        return fromPrimary
      }
      return (await secondary.mentions?.(sessionId, message)) ?? null
    },
    handedOver: (sessionId, message) => {
      primary.handedOver?.(sessionId, message)
      secondary.handedOver?.(sessionId, message)
    },
    turnEnded: (sessionId, turnId, readItems, writeNote, ended) => {
      primary.turnEnded?.(sessionId, turnId, readItems, writeNote, ended)
      secondary.turnEnded?.(sessionId, turnId, readItems, writeNote, ended)
    }
  }
}
