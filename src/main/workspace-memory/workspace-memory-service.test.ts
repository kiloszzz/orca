import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { runWorkspaceMemoryDistillation } from './workspace-memory-distiller'
import {
  WorkspaceMemoryService,
  type WorkspaceMemoryServiceSettings
} from './workspace-memory-service'
import {
  buildDistillTranscriptChunks,
  extractDistillTurnBlocks
} from './workspace-memory-transcript'

function makeRecord(overrides: Partial<AgentSessionRecord> = {}): AgentSessionRecord {
  return {
    schemaVersion: 2,
    sessionId: 'session-a',
    location: {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'workspace-1',
      workspaceKind: 'folder'
    },
    provider: 'claude',
    providerHandleChain: [],
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/tmp/claude' },
    lease: {
      sessionId: 'session-a',
      runtimeKind: 'native',
      runtimeFence: 1,
      handoffStage: null,
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      leaseDeadlineAt: 0,
      lastRenewedAt: 0,
      handoffOperationId: null,
      claimKeyId: 'k1',
      claimStatus: 'released',
      unreconciled: false,
      deathEvidence: null
    },
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides
  }
}

function makeSettings(
  overrides: Partial<WorkspaceMemoryServiceSettings> = {}
): WorkspaceMemoryServiceSettings {
  return {
    workspaceMemory: { enabled: true, idleDistillMinutes: 3, autoInjectDelayMinutes: 5 },
    sourceControlAi: {
      enabled: true,
      agentId: null,
      selectedModelByAgent: {},
      selectedThinkingByModel: {},
      customAgentCommand: '',
      instructionsByOperation: {},
      actions: { workspaceMemory: { agentId: 'claude' } }
    },
    ...overrides
  }
}

const dummyMessage = {
  kind: 'message' as const,
  role: 'user' as const,
  blocks: [{ type: 'text' as const, text: 'hello' }]
}

describe('WorkspaceMemoryService state-machine and persistence invariants', () => {
  let rootDir: string

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'orca-ws-memory-test-'))
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  function createHarness(
    options: {
      records?: Map<string, AgentSessionRecord>
      settings?: () => WorkspaceMemoryServiceSettings
      now?: () => number
      isBotHome?: (workspaceId: string) => boolean
      isOrchestrationWorker?: (record: AgentSessionRecord) => boolean
      readSessionChunks?: (
        sessionId: string,
        afterSequence: number | null
      ) => Promise<{ chunks: string[]; throughSequence: number | null }>
      runDistillation?: typeof runWorkspaceMemoryDistillation
    } = {}
  ) {
    const records =
      options.records ??
      new Map<string, AgentSessionRecord>([
        ['session-a', makeRecord({ sessionId: 'session-a' })],
        ['session-b', makeRecord({ sessionId: 'session-b' })]
      ])
    const service = new WorkspaceMemoryService({
      resolveRootDirectory: () => rootDir,
      getSettings: options.settings ?? (() => makeSettings()),
      getHost: () => null,
      getRecord: (id: string) => records.get(id) ?? null,
      listWorkspaceRecords: (workspaceId) =>
        [...records.values()].filter((record) => record.location.workspaceId === workspaceId),
      readSessionChunks: options.readSessionChunks,
      getAgentEnvResolvers: () => undefined,
      isBotHome: options.isBotHome ?? (() => false),
      isOrchestrationWorker: options.isOrchestrationWorker ?? (() => false),
      now: options.now,
      runDistillation: options.runDistillation
    })
    return { service, records }
  }

  it('enforces inactive gate when extractor is unset', async () => {
    const { service } = createHarness({
      settings: () =>
        makeSettings({
          sourceControlAi: {
            enabled: true,
            agentId: 'claude',
            selectedModelByAgent: {},
            selectedThinkingByModel: {},
            customAgentCommand: '',
            instructionsByOperation: {}
          }
        })
    })
    await service.write('workspace-1', '## Active Work\n- Existing memory')
    const plan = await service.turnContext.plan('session-a', dummyMessage)
    expect(plan).toBeNull()
    const distill = await service.distillNow('workspace-1', 'session-a')
    expect(distill.status).toBe('inactive')
  })

  it('injects Turn 1 once, keeps Turn 2 silent, and delivers tail delta only after delay or manual sync', async () => {
    let clock = 10_000
    const { service, records } = createHarness({ now: () => clock })
    await service.write(
      'workspace-1',
      '## Architecture & Stack\n- Uses Vite\n- Uses Electron\n\n## Active Work\n- Initial task'
    )

    // Turn 1 injects full memory snapshot with --- separator.
    const turn1 = await service.turnContext.plan('session-a', dummyMessage)
    expect(turn1).not.toBeNull()
    expect(turn1?.text).toContain('- Initial task')
    expect(turn1?.text.endsWith('---\n')).toBe(true)

    // Before `given()` confirms delivery, retry still carries Turn 1.
    const retry1 = await service.turnContext.plan('session-a', dummyMessage)
    expect(retry1?.text).toContain('- Initial task')

    // Confirm delivery and verify Turn 2 with unchanged memory returns null (prefix cache untouched).
    turn1?.given({ instructionsRecorded: false })
    await vi.waitFor(async () => {
      expect(await service.turnContext.plan('session-a', dummyMessage)).toBeNull()
    })

    // External update arrives at t = 20_000.
    clock = 20_000
    await service.write(
      'workspace-1',
      '## Architecture & Stack\n- Uses Vite\n- Uses Electron\n\n## Active Work\n- Updated task'
    )

    // Before 5-minute auto-inject delay expires, Turn 3 stays silent.
    clock = 20_000 + 2 * 60_000
    expect(await service.turnContext.plan('session-a', dummyMessage)).toBeNull()

    // Past 5-minute delay, next turn carries only Added/Removed diff with --- separator.
    clock = 20_000 + 5 * 60_000
    const synced = await service.turnContext.plan('session-a', dummyMessage)
    expect(synced).not.toBeNull()
    expect(synced?.text).toContain('Added:')
    expect(synced?.text).toContain('- Updated task')
    expect(synced?.text).toContain('Removed:')
    expect(synced?.text).toContain('- Initial task')
    expect(synced?.text.endsWith('---\n')).toBe(true)
    synced?.given({ instructionsRecorded: false })

    // Subsequent turn goes quiet again once delivery finishes persisting.
    await vi.waitFor(async () => {
      expect(await service.turnContext.plan('session-a', dummyMessage)).toBeNull()
    })

    // Manual queueSync overrides the delay window immediately.
    clock += 1_000
    await service.write(
      'workspace-1',
      '## Architecture & Stack\n- Uses Vite\n- Uses Electron\n\n## Active Work\n- Urgent change'
    )
    await service.queueSyncForSession('workspace-1', 'session-a')
    const manualSync = await service.turnContext.plan('session-a', dummyMessage)
    expect(manualSync?.text).toContain('- Urgent change')
    manualSync?.given({ instructionsRecorded: false })
    await vi.waitFor(async () => {
      expect((await service.read('workspace-1', 'session-a')).session?.hasPendingUpdate).toBe(false)
    })

    // Context clear (/clear) starts a new epoch and re-injects full memory on next Turn 1.
    records.set(
      'session-a',
      makeRecord({
        sessionId: 'session-a',
        providerContextBoundary: { operationId: 'clear-2', afterFence: 1, clearedAt: clock }
      })
    )
    const afterClear = await service.turnContext.plan('session-a', dummyMessage)
    expect(afterClear?.text).toContain('[Workspace Memory — shared context')
    expect(afterClear?.text).toContain('- Urgent change')
  })

  it('skips bot homes, orchestration workers, and bypassed sessions, and removes disk storage on workspace delete', async () => {
    const { service } = createHarness({
      isBotHome: (id) => id === 'bot-ws',
      isOrchestrationWorker: (record) => record.sessionId === 'session-b'
    })
    await service.write('workspace-1', '## Active Work\n- Shared fact')

    // Orchestration worker session is skipped.
    expect(await service.turnContext.plan('session-b', dummyMessage)).toBeNull()

    // Bypassed human session is skipped.
    await service.setSessionBypass('workspace-1', 'session-a', true)
    expect(await service.turnContext.plan('session-a', dummyMessage)).toBeNull()

    // Deleting the workspace removes its memory directory completely.
    const dir = service.store.workspaceDir('workspace-1')
    expect((await stat(dir)).isDirectory()).toBe(true)
    await service.deleteWorkspace('workspace-1')
    await expect(stat(dir)).rejects.toThrow()
  })

  it('backfills workspace sessions oldest-to-newest, deduplicates concurrent distillNow, and resets cursors on clear', async () => {
    const records = new Map<string, AgentSessionRecord>([
      ['session-old', makeRecord({ sessionId: 'session-old', updatedAt: 1_000 })],
      ['session-new', makeRecord({ sessionId: 'session-new', updatedAt: 2_000 })]
    ])
    const seenTranscripts: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const { service } = createHarness({
      records,
      readSessionChunks: async (sessionId, afterSequence) => {
        if (afterSequence !== null && afterSequence >= 100) {
          return { chunks: [], throughSequence: 100 }
        }
        return {
          chunks: [
            sessionId === 'session-old'
              ? 'User: Customize Orca build pipeline\nAssistant: Added scripts/build-local-mac.sh with orcad-template.'
              : 'User: Add workspace memory\nAssistant: Implemented cache-safe workspace shared memory.'
          ],
          throughSequence: 100
        }
      },
      runDistillation: async ({ currentMemory, transcript }) => {
        seenTranscripts.push(transcript)
        if (seenTranscripts.length === 1) {
          await firstGate
        }
        const fact = transcript.includes('build-local-mac.sh')
          ? '- Uses scripts/build-local-mac.sh with orcad-template'
          : '- Implemented cache-safe workspace shared memory'
        const nextMemory = currentMemory
          ? `${currentMemory}\n${fact}`
          : `## Decisions & Changes\n${fact}`
        return {
          status: 'updated',
          nextMemory,
          addedCount: 1,
          removedCount: 0,
          agentLabel: 'Claude'
        }
      }
    })

    // Two overlapping distillNow requests share one in-flight run across the workspace,
    // and live chat turn planning never blocks while distillation LLM work is in flight.
    const first = service.distillNow('workspace-1', 'session-new')
    await vi.waitFor(async () => {
      expect((await service.read('workspace-1', 'session-old')).distilling).toBe(true)
    })
    // Resolves immediately while firstGate holds the in-flight LLM call open (proves no workspace lock held).
    expect(await service.turnContext.plan('session-old', dummyMessage)).toBeNull()
    const second = service.distillNow('workspace-1', 'session-old')
    releaseFirst()
    const [res1, res2] = await Promise.all([first, second])
    expect(res1.status).toBe('updated')
    expect(res2.status).toBe('updated')
    expect(seenTranscripts).toHaveLength(2)
    expect(seenTranscripts[0]).toContain('build-local-mac.sh')
    expect(seenTranscripts[1]).toContain('workspace shared memory')

    // Clearing MEMORY.md clears pending sync badges and resets cursors so distillNow rebuilds cleanly.
    const cleared = await service.write('workspace-1', '', 'session-new')
    expect(cleared.session?.hasPendingUpdate).toBe(false)
    const rebuilt = await service.distillNow('workspace-1', 'session-new')
    expect(rebuilt.status).toBe('updated')
    expect(seenTranscripts).toHaveLength(4)
  })

  it('collapses intermediate assistant narration per turn and splits long histories into chronological chunks', () => {
    const makeMsg = (
      seq: number,
      role: 'user' | 'assistant',
      text: string
    ): AgentJournalRenderItem => ({
      itemId: `i-${seq}`,
      revision: 1,
      sequence: seq,
      observedAt: seq * 1000,
      body: { kind: 'message', role, blocks: [{ type: 'text', text }] }
    })
    const blocks = extractDistillTurnBlocks([
      makeMsg(1, 'user', 'Build local mac package'),
      makeMsg(2, 'assistant', 'Checking files...'),
      makeMsg(3, 'assistant', 'Still building...'),
      makeMsg(4, 'assistant', 'Built dist/mac/Orca.app cleanly with custom orcad-template.')
    ])
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).not.toContain('Checking files...')
    expect(blocks[0]).toContain('Built dist/mac/Orca.app cleanly')

    const manyBlocks = Array.from(
      { length: 12 },
      (_, i) => `User: Step ${i}\nAssistant: ${'x'.repeat(120)}`
    )
    const chunks = buildDistillTranscriptChunks(manyBlocks, { maxChunkChars: 350, maxChunks: 3 })
    expect(chunks.length).toBe(3)
    expect(chunks[0]).toContain('Step 0')
    expect(chunks[2]).toContain('Step 11')
  })

  it('applies synced host config on remote hosts even when default sourceControlAi template exists, and distills Antigravity over headless agy -p with history cleanup', async () => {
    const calls: { program: string; args: readonly string[]; input?: string }[] = []
    const { service } = createHarness({
      records: new Map([['session-a', makeRecord({ sessionId: 'session-a' })]]),
      // Mimics a remote SSH orcad host whose loaded settings have default empty actions.workspaceMemory.
      settings: () => ({
        sourceControlAi: {
          enabled: true,
          agentId: null,
          selectedModelByAgent: {},
          selectedThinkingByModel: {},
          customAgentCommand: '',
          instructionsByOperation: {},
          actions: { workspaceMemory: { commandInputTemplate: '{basePrompt}' } }
        }
      }),
      readSessionChunks: async () => ({
        chunks: [
          'User: Use Antigravity Hydrogen for workspace memory\nAssistant: Wired headless agy -p distillation for workspace memory.'
        ],
        throughSequence: 10
      }),
      runDistillation: (input, deps) =>
        runWorkspaceMemoryDistillation(input, {
          ...deps,
          antigravityRuntime: {
            resolveProgram: async () => ({ program: '/usr/local/bin/agy', env: {} }),
            runCommand: async (spec) => {
              calls.push({
                program: spec.program,
                args: spec.args ?? [],
                input: typeof spec.input === 'string' ? spec.input : undefined
              })
              if (spec.args?.[0] === 'conversations') {
                return { code: 0, signal: null, stdout: '', stderr: '', timedOut: false }
              }
              const payload = JSON.stringify({
                skip: false,
                updates: [
                  {
                    section: 'Decisions & Changes',
                    op: 'add',
                    text: 'Workspace memory distills via headless agy -p.'
                  }
                ]
              })
              return {
                code: 0,
                signal: null,
                stdout: [
                  JSON.stringify({ event: 'init', conversation_id: 'conv-ephemeral-1' }),
                  JSON.stringify({
                    event: 'result',
                    result: {
                      conversation_id: 'conv-ephemeral-1',
                      status: 'SUCCESS',
                      response: payload
                    }
                  })
                ].join('\n'),
                stderr: '',
                timedOut: false
              }
            }
          }
        })
    })

    await service.syncHostConfig({
      settings: { enabled: true, idleDistillMinutes: 3, autoInjectDelayMinutes: 5 },
      recipe: { agentId: 'antigravity', commandInputTemplate: '{basePrompt}' },
      modelChoice: {
        selectedModelByAgent: { antigravity: 'gemini-4-hydrogen' },
        selectedThinkingByModel: { 'gemini-4-hydrogen': 'high' }
      },
      customAgentCommand: ''
    })

    const before = await service.read('workspace-1', 'session-a')
    expect(before.active).toBe(true)
    expect(before.extractorAgentId).toBe('antigravity')

    const result = await service.distillNow('workspace-1', 'session-a')
    expect(result.status).toBe('updated')
    expect(calls).toHaveLength(2)
    expect(calls[0].program).toBe('/usr/local/bin/agy')
    expect(calls[0].args).toEqual(
      expect.arrayContaining([
        '--print=',
        '--input-format=stream-json',
        '--output-format=stream-json',
        '--disable-slash-commands',
        '--sandbox',
        '--model',
        'gemini-4-hydrogen',
        '--effort',
        'high'
      ])
    )
    expect(calls[0].input).toContain('"event":"user"')
    expect(calls[1]).toEqual({
      program: '/usr/local/bin/agy',
      args: ['conversations', 'clean', '--yes', 'conv-ephemeral-1'],
      input: undefined
    })
    expect(result.snapshot.content).toContain('Workspace memory distills via headless agy -p.')
  })
})
