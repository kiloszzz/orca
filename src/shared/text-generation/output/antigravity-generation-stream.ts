import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { textGenerationFailure } from '../text-generation-failure-copy'
import type { GenerationOutputParse } from './opencode-generation-output'

export function buildAntigravityGenerationInput(prompt: string): string {
  return `${JSON.stringify({
    event: 'user',
    message: { role: 'user', content: [{ type: 'text', text: prompt }] }
  })}\n`
}

const eventSchema = lazyZodSchema(() =>
  z.object({
    event: z.string(),
    conversation_id: z.string().optional()
  })
)
const resultSchema = lazyZodSchema(() =>
  z.object({
    conversation_id: z.string().optional(),
    status: z.string(),
    response: z.string(),
    error: z.string().optional()
  })
)
const resultEventSchema = lazyZodSchema(() => eventSchema.extend({ result: resultSchema }))

export function extractAntigravityConversationId(stdout: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      continue
    }
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      continue
    }
    const parsed = resultEventSchema.safeParse(value)
    const candidate = parsed.success
      ? (parsed.data.result.conversation_id ?? parsed.data.conversation_id)
      : eventSchema.safeParse(value).data?.conversation_id
    const trimmed = candidate?.trim()
    if (trimmed && !trimmed.startsWith('-')) {
      return trimmed
    }
  }
  return null
}

export function parseAntigravityGenerationOutput(stdout: string): GenerationOutputParse {
  let result: z.infer<typeof resultSchema> | undefined
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      continue
    }
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      return { ok: false, ...textGenerationFailure('antigravityInvalidEvents') }
    }
    const event = eventSchema.safeParse(value)
    if (!event.success) {
      return { ok: false, ...textGenerationFailure('antigravityInvalidEvents') }
    }
    if (event.data.event === 'result') {
      const parsed = resultEventSchema.safeParse(value)
      if (!parsed.success) {
        return { ok: false, ...textGenerationFailure('antigravityInvalidResult') }
      }
      result = parsed.data.result
      if (result.status !== 'SUCCESS') {
        return { ok: false, error: result.error || 'Antigravity reported an error.' }
      }
    }
  }
  return result
    ? { ok: true, text: result.response }
    : { ok: false, ...textGenerationFailure('antigravityNoFinalResult') }
}
