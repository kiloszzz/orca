import { describe, expect, it } from 'vitest'
import {
  computeWorkspaceMemoryDiff,
  countWorkspaceMemoryLines,
  formatWorkspaceMemoryFirstTurnPreamble,
  formatWorkspaceMemoryUpdatePreamble,
  neutralizeEmbeddedSlashCommands
} from './workspace-memory-diff'
import {
  applyWorkspaceMemoryUpdates,
  parseWorkspaceMemoryDistillOutput
} from './workspace-memory-distill-format'
import { workspaceMemoryNoteBody, workspaceMemoryNoteOf } from './workspace-memory-note'
import {
  isWorkspaceMemoryActive,
  resolveExplicitWorkspaceMemoryAgent
} from './workspace-memory-types'

describe('workspace memory activation gate', () => {
  it('stays inactive when enabled without an explicit extractor agent even if global defaults exist', () => {
    const settings = {
      workspaceMemory: { enabled: true, idleDistillMinutes: 3, autoInjectDelayMinutes: 5 },
      defaultTuiAgent: 'claude' as const,
      sourceControlAi: {
        enabled: true,
        agentId: 'claude' as const,
        selectedModelByAgent: {},
        selectedThinkingByModel: {},
        customAgentCommand: '',
        instructionsByOperation: {}
      }
    }
    expect(resolveExplicitWorkspaceMemoryAgent(settings)).toBeNull()
    expect(isWorkspaceMemoryActive(settings)).toBe(false)
  })

  it('activates only when enabled and an explicit extractor agent is configured', () => {
    const base = {
      workspaceMemory: { enabled: true, idleDistillMinutes: 3, autoInjectDelayMinutes: 5 },
      sourceControlAi: {
        enabled: true,
        agentId: null,
        selectedModelByAgent: {},
        selectedThinkingByModel: {},
        customAgentCommand: '',
        instructionsByOperation: {},
        actions: { workspaceMemory: { agentId: 'codex' as const } }
      }
    }
    expect(resolveExplicitWorkspaceMemoryAgent(base)).toBe('codex')
    expect(isWorkspaceMemoryActive(base)).toBe(true)

    expect(
      isWorkspaceMemoryActive({
        ...base,
        workspaceMemory: { enabled: false, idleDistillMinutes: 3, autoInjectDelayMinutes: 5 }
      })
    ).toBe(false)

    // Custom agent stays inactive until a command is provided.
    expect(
      isWorkspaceMemoryActive({
        ...base,
        sourceControlAi: {
          ...base.sourceControlAi,
          actions: { workspaceMemory: { agentId: 'custom' } }
        }
      })
    ).toBe(false)
    expect(
      isWorkspaceMemoryActive({
        ...base,
        sourceControlAi: {
          ...base.sourceControlAi,
          customAgentCommand: 'my-cli --prompt {prompt}',
          actions: { workspaceMemory: { agentId: 'custom' } }
        }
      })
    ).toBe(true)
  })
})

describe('workspace memory deterministic line-fact diff', () => {
  it('ignores whitespace and bullet reordering when facts are unchanged', () => {
    const before = '## Architecture & Stack\n- Uses Vite + Rolldown\n- Uses SQLite journal'
    const after =
      '## Architecture & Stack\n* Uses   SQLite journal\n- 2026-11-29 Uses Vite + Rolldown'
    expect(computeWorkspaceMemoryDiff(before, after)).toEqual({ kind: 'none' })
  })

  it('returns section-tagged added and removed lines for fact updates', () => {
    const before = [
      '## Architecture & Stack',
      '- Uses Vite + Rolldown',
      '- Uses Electron',
      '',
      '## Active Work',
      '- Designing workspace memory'
    ].join('\n')
    const after = [
      '## Architecture & Stack',
      '- Uses Vite + Rolldown',
      '- Uses Electron',
      '',
      '## Active Work',
      '- Implementing workspace memory tests',
      '- Pruning unused build entries next'
    ].join('\n')

    const diff = computeWorkspaceMemoryDiff(before, after)
    expect(diff.kind).toBe('delta')
    if (diff.kind !== 'delta') {
      throw new Error('expected delta')
    }
    expect(diff.added.map((entry) => [entry.section, entry.line])).toEqual([
      ['Active Work', '- Implementing workspace memory tests'],
      ['Active Work', '- Pruning unused build entries next']
    ])
    expect(diff.removed.map((entry) => [entry.section, entry.line])).toEqual([
      ['Active Work', '- Designing workspace memory']
    ])

    const preamble = formatWorkspaceMemoryUpdatePreamble(diff)
    expect(preamble).toContain('Added:')
    expect(preamble).toContain('Removed:')
    expect(preamble.endsWith('---\n')).toBe(true)
  })

  it('falls back to full snapshot when headings change or diff exceeds file length', () => {
    const before = '## Architecture & Stack\n- Fact A'
    const afterHeadingChanged = '## Decisions & Changes\n- Fact A\n- Fact B'
    expect(computeWorkspaceMemoryDiff(before, afterHeadingChanged)).toEqual({
      kind: 'full',
      text: afterHeadingChanged
    })

    const manyOld = '## Active Work\n- Old 1\n- Old 2\n- Old 3'
    const oneNew = '## Active Work\n- Brand new'
    expect(computeWorkspaceMemoryDiff(manyOld, oneNew)).toEqual({
      kind: 'full',
      text: oneNew
    })
  })

  it('formats first-turn preamble with horizontal rule separator', () => {
    const preamble = formatWorkspaceMemoryFirstTurnPreamble('## Active Work\n- Ship memory')
    expect(preamble).toContain('Workspace Memory')
    expect(preamble).toContain('- Ship memory')
    expect(preamble.endsWith('---\n')).toBe(true)
  })

  it('neutralizes embedded slash commands in memory preambles while preserving paths and URLs', () => {
    const rawMemory = [
      '## Decisions & Changes',
      '- 支持 /compact（session/prompt("/compact")、`/plan`、/goal、/usage、/btw）',
      '- 路径 /usr/local/bin/orca 与 https://example.com/compact 保持原样'
    ].join('\n')

    const firstTurn = formatWorkspaceMemoryFirstTurnPreamble(rawMemory)
    expect(firstTurn).toContain(
      '- 支持 /\u2060compact（session/prompt("/\u2060compact")、`/\u2060plan`、/\u2060goal、/\u2060usage、/\u2060btw）'
    )
    expect(firstTurn).toContain('/usr/local/bin/orca')
    expect(firstTurn).toContain('https://example.com/compact')
    expect(neutralizeEmbeddedSlashCommands(firstTurn)).toBe(firstTurn)

    const delta = computeWorkspaceMemoryDiff(
      '## Decisions & Changes\n- 旧记录 /compact',
      '## Decisions & Changes\n- 新记录 `/compact`'
    )
    expect(delta.kind).toBe('delta')
    if (delta.kind !== 'delta') {
      throw new Error('expected delta')
    }
    const deltaPreamble = formatWorkspaceMemoryUpdatePreamble(delta)
    expect(deltaPreamble).toContain('- 新记录 `/\u2060compact`')
    expect(deltaPreamble).toContain('- 旧记录 /\u2060compact')

    const fullPreamble = formatWorkspaceMemoryUpdatePreamble({
      kind: 'full',
      text: '## Active Work\n- 用 /plan 规划'
    })
    expect(fullPreamble).toContain('- 用 /\u2060plan 规划')
  })
})

describe('workspace memory distillation parser, patcher, and status note codec', () => {
  it('parses fenced JSON payloads and rejects malformed output', () => {
    const parsed = parseWorkspaceMemoryDistillOutput(
      'Here is the JSON:\n```json\n{"skip":false,"updates":[{"op":"add","section":"Active Work","text":"- Keep prefix cache hot"}]}\n```'
    )
    expect(parsed).toEqual({
      skip: false,
      updates: [{ op: 'add', section: 'Active Work', text: 'Keep prefix cache hot' }]
    })
    expect(parseWorkspaceMemoryDistillOutput('not json at all')).toBeNull()
  })

  it('applies add/replace/remove deterministically and enforces hard line/char budgets', () => {
    const initial = [
      '## Architecture & Stack',
      '- Electron desktop + orcad remote daemon',
      '',
      '## Active Work',
      '- Brainstorming workspace memory'
    ].join('\n')

    const updated = applyWorkspaceMemoryUpdates(initial, [
      {
        op: 'replace',
        section: 'Active Work',
        match: 'Brainstorming workspace memory',
        text: 'Implementing workspace memory'
      },
      { op: 'add', section: 'Preferences & Pitfalls', text: 'Do not break official mobile relay' },
      { op: 'add', section: 'Preferences & Pitfalls', text: 'Do not break official mobile relay' }
    ])
    expect(updated).toContain('- Implementing workspace memory')
    expect(updated).not.toContain('Brainstorming workspace memory')
    expect(updated.match(/Do not break official mobile relay/g)).toHaveLength(1)

    const overflowOps = Array.from({ length: 40 }, (_, index) => ({
      op: 'add' as const,
      section: 'Active Work' as const,
      text: `Durable workspace fact number ${index + 1} with extra detail`
    }))
    const bounded = applyWorkspaceMemoryUpdates('', overflowOps, { maxLines: 12, maxChars: 600 })
    expect(countWorkspaceMemoryLines(bounded)).toBeLessThanOrEqual(12)
    expect(bounded.length).toBeLessThanOrEqual(600)
  })

  it('round-trips workspace memory status notes cleanly', () => {
    const body = workspaceMemoryNoteBody({
      workspaceId: 'ws-1',
      mode: 'sync',
      lineCount: 18,
      added: 2,
      removed: 1
    })
    expect(body.text).toBe('Workspace memory updated (+2 / -1)')
    expect(workspaceMemoryNoteOf(body)).toEqual({
      workspaceId: 'ws-1',
      mode: 'sync',
      lineCount: 18,
      added: 2,
      removed: 1
    })
  })
})
