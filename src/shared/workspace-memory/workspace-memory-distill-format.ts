import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  countWorkspaceMemoryLines,
  normalizeWorkspaceMemoryFactKey,
  splitWorkspaceMemoryLines
} from './workspace-memory-diff'
import { WORKSPACE_MEMORY_MAX_CHARS, WORKSPACE_MEMORY_MAX_LINES } from './workspace-memory-types'

export const WORKSPACE_MEMORY_SECTIONS = [
  'Architecture & Stack',
  'Decisions & Changes',
  'Active Work',
  'Preferences & Pitfalls'
] as const

export type WorkspaceMemorySection = (typeof WORKSPACE_MEMORY_SECTIONS)[number]

export type WorkspaceMemoryUpdateOp =
  | { op: 'add'; section: WorkspaceMemorySection; text: string }
  | { op: 'replace'; section: WorkspaceMemorySection; match: string; text: string }
  | { op: 'remove'; match: string }

export type WorkspaceMemoryDistillPlan = {
  skip: boolean
  updates: WorkspaceMemoryUpdateOp[]
}

const HEADING_RE = /^#{1,6}\s+(.*)$/

const SECTION_LOOKUP = new Map<string, WorkspaceMemorySection>(
  WORKSPACE_MEMORY_SECTIONS.map((section) => [section.toLowerCase(), section])
)

function normalizeSection(value: unknown): WorkspaceMemorySection {
  if (typeof value === 'string') {
    const exact = SECTION_LOOKUP.get(value.trim().toLowerCase())
    if (exact) {
      return exact
    }
    const lower = value.toLowerCase()
    if (lower.includes('arch') || lower.includes('stack')) {
      return 'Architecture & Stack'
    }
    if (lower.includes('active') || lower.includes('work') || lower.includes('progress')) {
      return 'Active Work'
    }
    if (lower.includes('pref') || lower.includes('pitfall') || lower.includes('rule')) {
      return 'Preferences & Pitfalls'
    }
  }
  return 'Decisions & Changes'
}

function sanitizeBulletText(text: string): string {
  return text
    .replace(/\r?\n+/g, ' ')
    .replace(/^\s*[-*]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildWorkspaceMemoryDistillPrompt(
  currentMemory: string,
  newTurnsTranscript: string
): string {
  return [
    'You maintain a persistent, cross-session workspace memory file (MEMORY.md) — similar to ChatGPT / Gemini Memory, scoped to ONE Orca workspace.',
    'Goal: give any future chat in this workspace an accurate high-level mental model of what this project/workspace is, what custom features or decisions have been made, what ongoing work or roadmap is active, and the user’s preferences and known pitfalls.',
    'Section guide:',
    '- "Architecture & Stack": workspace/repo identity (e.g. fork base, custom build/deploy workflow, key entry points, runtime constraints).',
    '- "Decisions & Changes": durable features implemented, customizations, and architectural decisions (consolidate related edits into high-level facts; do NOT log transient lint/formatting/micro-fix steps).',
    '- "Active Work": ongoing initiatives, upcoming plans, or unresolved blockers (replace or remove once finished).',
    '- "Preferences & Pitfalls": user habits, hard workflow rules, communication/UI preferences, and recurring gotchas.',
    'Rules:',
    '- Prioritize durable, cross-session facts over one-off debugging chatter or greetings.',
    '- Keep every fact to ONE dense, self-contained bullet line (<= 200 chars). Match the user’s primary language.',
    '- Consolidate and merge overlapping bullets instead of accumulating narrow per-turn logs; replace or remove superseded facts.',
    `- Valid sections: ${WORKSPACE_MEMORY_SECTIONS.map((s) => `"${s}"`).join(', ')}.`,
    '- Do NOT use tools. Reply with ONLY valid JSON matching this schema:',
    '{"skip": boolean, "updates": [{"op": "add", "section": "...", "text": "..."} | {"op": "replace", "section": "...", "match": "substring of old fact", "text": "new fact"} | {"op": "remove", "match": "substring of old fact"}]}',
    '',
    '<current_memory>',
    currentMemory.trim() || '(empty)',
    '</current_memory>',
    '',
    '<new_session_turns>',
    newTurnsTranscript.trim(),
    '</new_session_turns>'
  ].join('\n')
}

function extractJsonObject(raw: string): string | null {
  const trimmed = raw.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const candidate = fenced ? fenced[1].trim() : trimmed
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    return null
  }
  return candidate.slice(start, end + 1)
}

const RawDistillPayloadSchema = lazyZodSchema(() =>
  z.object({
    skip: z.unknown().optional(),
    updates: z.unknown().optional()
  })
)

const RawDistillUpdateItemSchema = lazyZodSchema(() =>
  z.object({
    op: z.unknown().optional(),
    text: z.unknown().optional(),
    match: z.unknown().optional(),
    section: z.unknown().optional()
  })
)

export function parseWorkspaceMemoryDistillOutput(raw: string): WorkspaceMemoryDistillPlan | null {
  const jsonText = extractJsonObject(raw)
  if (!jsonText) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return null
  }
  const payload = RawDistillPayloadSchema.safeParse(parsed)
  if (!payload.success) {
    return null
  }
  if (payload.data.skip === true) {
    return { skip: true, updates: [] }
  }
  if (!Array.isArray(payload.data.updates)) {
    return null
  }
  const updates: WorkspaceMemoryUpdateOp[] = []
  for (const rawItem of payload.data.updates) {
    const item = RawDistillUpdateItemSchema.safeParse(rawItem)
    if (!item.success) {
      continue
    }
    const { op, text: rawText, match: rawMatch, section: rawSection } = item.data
    if (op === 'add' && typeof rawText === 'string') {
      const text = sanitizeBulletText(rawText)
      if (text) {
        updates.push({ op: 'add', section: normalizeSection(rawSection), text })
      }
    } else if (op === 'replace' && typeof rawMatch === 'string' && typeof rawText === 'string') {
      const match = sanitizeBulletText(rawMatch)
      const text = sanitizeBulletText(rawText)
      if (match && text) {
        updates.push({ op: 'replace', section: normalizeSection(rawSection), match, text })
      }
    } else if (op === 'remove' && typeof rawMatch === 'string') {
      const match = sanitizeBulletText(rawMatch)
      if (match) {
        updates.push({ op: 'remove', match })
      }
    }
  }
  return { skip: updates.length === 0, updates }
}

function matchesFact(existingLine: string, matchText: string): boolean {
  const existingKey = normalizeWorkspaceMemoryFactKey(existingLine)
  const needle = normalizeWorkspaceMemoryFactKey(matchText)
  if (!existingKey || !needle) {
    return false
  }
  return existingKey === needle || existingKey.includes(needle)
}

/** Applies structured memory updates and enforces line + char limits deterministically. */
export function applyWorkspaceMemoryUpdates(
  currentText: string,
  updates: readonly WorkspaceMemoryUpdateOp[],
  limits: { maxLines?: number; maxChars?: number } = {}
): string {
  const maxLines = limits.maxLines ?? WORKSPACE_MEMORY_MAX_LINES
  const maxChars = limits.maxChars ?? WORKSPACE_MEMORY_MAX_CHARS
  const buckets = new Map<WorkspaceMemorySection, string[]>(
    WORKSPACE_MEMORY_SECTIONS.map((section) => [section, []])
  )
  let activeSection: WorkspaceMemorySection | null = null
  const seenKeys = new Set<string>()

  for (const raw of splitWorkspaceMemoryLines(currentText)) {
    const trimmed = raw.trim()
    if (!trimmed) {
      continue
    }
    const heading = HEADING_RE.exec(trimmed)
    if (heading) {
      activeSection = normalizeSection(heading[1])
      continue
    }
    const text = sanitizeBulletText(trimmed)
    const key = normalizeWorkspaceMemoryFactKey(text)
    if (!text || !key || seenKeys.has(key)) {
      continue
    }
    seenKeys.add(key)
    buckets.get(activeSection ?? 'Decisions & Changes')?.push(`- ${text}`)
  }

  for (const update of updates) {
    if (update.op === 'remove') {
      for (const [section, list] of buckets.entries()) {
        buckets.set(
          section,
          list.filter((line) => !matchesFact(line, update.match))
        )
      }
      continue
    }
    if (update.op === 'replace') {
      for (const list of buckets.values()) {
        const idx = list.findIndex((line) => matchesFact(line, update.match))
        if (idx !== -1) {
          list.splice(idx, 1)
          break
        }
      }
      const nextList = buckets.get(update.section) ?? []
      const nextKey = normalizeWorkspaceMemoryFactKey(update.text)
      if (nextKey && !nextList.some((line) => normalizeWorkspaceMemoryFactKey(line) === nextKey)) {
        nextList.push(`- ${sanitizeBulletText(update.text)}`)
      }
      buckets.set(update.section, nextList)
      continue
    }
    const nextKey = normalizeWorkspaceMemoryFactKey(update.text)
    if (!nextKey) {
      continue
    }
    let exists = false
    for (const list of buckets.values()) {
      if (list.some((line) => normalizeWorkspaceMemoryFactKey(line) === nextKey)) {
        exists = true
        break
      }
    }
    if (!exists) {
      buckets.get(update.section)?.push(`- ${sanitizeBulletText(update.text)}`)
    }
  }

  const render = (): string => {
    const parts: string[] = []
    for (const section of WORKSPACE_MEMORY_SECTIONS) {
      const list = buckets.get(section) ?? []
      if (list.length > 0) {
        parts.push(`## ${section}`, ...list, '')
      }
    }
    return parts.join('\n').trim()
  }

  let output = render()
  const priorityOrder: WorkspaceMemorySection[] = [
    'Active Work',
    'Decisions & Changes',
    'Preferences & Pitfalls',
    'Architecture & Stack'
  ]
  while (
    output.length > 0 &&
    (countWorkspaceMemoryLines(output) > maxLines || output.length > maxChars)
  ) {
    let targetSection: WorkspaceMemorySection | null = null
    let largestCount = 0
    for (const section of priorityOrder) {
      const count = buckets.get(section)?.length ?? 0
      if (count > largestCount) {
        largestCount = count
        targetSection = section
      }
    }
    if (!targetSection || largestCount === 0) {
      break
    }
    buckets.get(targetSection)?.shift()
    output = render()
  }
  return output
}
