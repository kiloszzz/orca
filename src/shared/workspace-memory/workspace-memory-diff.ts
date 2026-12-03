export type WorkspaceMemoryFactLine = {
  section: string | null
  line: string
  key: string
}

export type WorkspaceMemoryDiff =
  | { kind: 'none' }
  | { kind: 'delta'; added: WorkspaceMemoryFactLine[]; removed: WorkspaceMemoryFactLine[] }
  | { kind: 'full'; text: string }

const HEADING_RE = /^#{1,6}\s+(.*)$/
const FACT_BULLET_RE = /^\s*[-*]\s+(.*)$/
const DATED_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})(?:\s*[:\u2013\u2014-]\s*|\s+)(.*)$/
const NON_FACT_RE = /^(?:#{1,6}(?:\s|$)|\||<!--|[\s*_=:-]+$)/
const FENCE_RE = /^\s*(`{3,}|~{3,})/

export function splitWorkspaceMemoryLines(text: string): string[] {
  const trimmed = text.trimEnd()
  return trimmed === '' ? [] : trimmed.split(/\r?\n/)
}

export function countWorkspaceMemoryLines(text: string): number {
  return splitWorkspaceMemoryLines(text).length
}

export function normalizeWorkspaceMemoryFactKey(raw: string): string {
  const trimmed = raw.trim()
  const bullet = FACT_BULLET_RE.exec(trimmed)
  const body = (bullet ? bullet[1] : trimmed).trim()
  const dated = DATED_PREFIX_RE.exec(body)
  const core = (dated ? dated[2] : body).trim()
  return core.replace(/\s+/g, ' ').toLowerCase()
}

type ParsedLine = {
  raw: string
  section: string | null
  factKey: string | null
}

function parseLines(text: string): ParsedLine[] {
  const lines = splitWorkspaceMemoryLines(text)
  let openFence: string | null = null
  let currentSection: string | null = null
  return lines.map((raw) => {
    const fence = FENCE_RE.exec(raw)?.[1]
    const closes =
      openFence !== null &&
      fence !== undefined &&
      fence[0] === openFence[0] &&
      fence.length >= openFence.length &&
      raw.trim() === fence
    if (fence && (openFence === null || closes)) {
      openFence = openFence === null ? fence : null
      return { raw, section: currentSection, factKey: null }
    }
    if (openFence !== null) {
      return { raw, section: currentSection, factKey: null }
    }
    const trimmed = raw.trim()
    const heading = HEADING_RE.exec(trimmed)
    if (heading) {
      currentSection = heading[1].trim() || null
      return { raw, section: currentSection, factKey: null }
    }
    if (!trimmed || NON_FACT_RE.test(trimmed)) {
      return { raw, section: currentSection, factKey: null }
    }
    const key = normalizeWorkspaceMemoryFactKey(raw)
    return { raw, section: currentSection, factKey: key || null }
  })
}

function structuralSignature(parsed: readonly ParsedLine[]): string[] {
  return parsed.flatMap((entry) =>
    entry.factKey === null && entry.raw.trim() !== '' ? [entry.raw.trim()] : []
  )
}

function nonEmptyLineCount(text: string): number {
  return splitWorkspaceMemoryLines(text).filter((line) => line.trim() !== '').length
}

/** Deterministic line-fact diff between what a session last saw and the latest MEMORY.md. */
export function computeWorkspaceMemoryDiff(
  had: string | null,
  now: string | null
): WorkspaceMemoryDiff {
  const current = (now ?? '').trim()
  const previous = (had ?? '').trim()
  if (current === previous) {
    return { kind: 'none' }
  }
  if (!current) {
    if (!previous) {
      return { kind: 'none' }
    }
    const removed = parseLines(previous)
      .filter((entry): entry is ParsedLine & { factKey: string } => entry.factKey !== null)
      .map((entry) => ({ section: entry.section, line: entry.raw.trim(), key: entry.factKey }))
    return removed.length > 0 ? { kind: 'delta', added: [], removed } : { kind: 'none' }
  }
  if (had === null || !previous) {
    return { kind: 'full', text: current }
  }

  const beforeParsed = parseLines(previous)
  const afterParsed = parseLines(current)
  const beforeStructure = structuralSignature(beforeParsed)
  const afterStructure = structuralSignature(afterParsed)
  const structureSame =
    beforeStructure.length === afterStructure.length &&
    beforeStructure.every((line, index) => line === afterStructure[index])

  if (!structureSame) {
    return { kind: 'full', text: current }
  }

  const beforeKeys = new Set(
    beforeParsed.flatMap((entry) => (entry.factKey ? [entry.factKey] : []))
  )
  const afterKeys = new Set(afterParsed.flatMap((entry) => (entry.factKey ? [entry.factKey] : [])))

  const added: WorkspaceMemoryFactLine[] = []
  const seenAdded = new Set<string>()
  for (const entry of afterParsed) {
    if (entry.factKey && !beforeKeys.has(entry.factKey) && !seenAdded.has(entry.factKey)) {
      seenAdded.add(entry.factKey)
      added.push({ section: entry.section, line: entry.raw.trim(), key: entry.factKey })
    }
  }

  const removed: WorkspaceMemoryFactLine[] = []
  const seenRemoved = new Set<string>()
  for (const entry of beforeParsed) {
    if (entry.factKey && !afterKeys.has(entry.factKey) && !seenRemoved.has(entry.factKey)) {
      seenRemoved.add(entry.factKey)
      removed.push({ section: entry.section, line: entry.raw.trim(), key: entry.factKey })
    }
  }

  if (added.length === 0 && removed.length === 0) {
    return { kind: 'none' }
  }
  if (added.length + removed.length > nonEmptyLineCount(current)) {
    return { kind: 'full', text: current }
  }
  return { kind: 'delta', added, removed }
}

function formatFactLines(entries: readonly WorkspaceMemoryFactLine[]): string {
  return entries
    .map((entry) => (entry.section ? `[${entry.section}] ${entry.line}` : entry.line))
    .join('\n')
}

// Insert Word Joiner after `/` in embedded `/command` tokens so CLI engines (`agy acp`) do not treat memory notes as slash commands.
export function neutralizeEmbeddedSlashCommands(text: string): string {
  return text.replace(
    /(?<![A-Za-z0-9_.:/\\-])\/([a-z][a-z0-9_-]{1,31})(?![A-Za-z0-9_./\\-])/g,
    '/\u2060$1'
  )
}

export function formatWorkspaceMemoryFirstTurnPreamble(memoryText: string): string {
  const trimmed = memoryText.trim()
  if (!trimmed) {
    return ''
  }
  return [
    '[Workspace Memory — shared context from prior sessions in this workspace. Consult as background notes; the user’s current message and current files on disk always take precedence.]',
    '',
    neutralizeEmbeddedSlashCommands(trimmed),
    '',
    '---',
    ''
  ].join('\n')
}

export function formatWorkspaceMemoryUpdatePreamble(
  diff: Exclude<WorkspaceMemoryDiff, { kind: 'none' }>
): string {
  if (diff.kind === 'full') {
    return [
      '[Workspace Memory Updated — shared workspace memory changed outside this session. Latest snapshot follows; treat as background notes below the user’s current message.]',
      '',
      neutralizeEmbeddedSlashCommands(diff.text),
      '',
      '---',
      ''
    ].join('\n')
  }
  const blocks: string[] = [
    '[Workspace Memory Updated — shared workspace memory changed outside this session since your last view. Treat as background notes below the user’s current message.]'
  ]
  if (diff.added.length > 0) {
    blocks.push('', 'Added:', neutralizeEmbeddedSlashCommands(formatFactLines(diff.added)))
  }
  if (diff.removed.length > 0) {
    blocks.push('', 'Removed:', neutralizeEmbeddedSlashCommands(formatFactLines(diff.removed)))
  }
  blocks.push('', '---', '')
  return blocks.join('\n')
}
