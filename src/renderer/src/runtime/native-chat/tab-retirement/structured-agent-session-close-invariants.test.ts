import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { readWorktreeStructuredActivationInventory } from '@/lib/workspace/activation/worktree-agent-structured-inventory'
import { useAppStore } from '@/store/index'
import {
  isWebSessionCloseIntentPending,
  recordWebSessionCloseIntent,
  resetWebSessionCloseIntentForTests
} from '../../web-session-tabs-sync/closing/web-session-close-intent'
import { prepareWebSessionTabsSnapshotBase } from '../../web-session-tabs-sync/snapshots/apply-preparation-base'
import { retireStructuredAgentSessionTab } from './structured-agent-session-host-tab-retirement'

function setTestWindowApi(api: unknown): void {
  vi.stubGlobal('window', { api })
}

afterEach(() => {
  resetWebSessionCloseIntentForTests()
  vi.unstubAllGlobals()
  useAppStore.setState({ repos: [], worktreesByRepo: {} })
})

describe('structured-agent-session renderer close & inventory invariants', () => {
  it('suppresses reopened agent-chat-tab-v1 snapshots while canonical close intent is pending, then clears once absent', () => {
    const owner = { environmentId: '__local__' }
    const worktreeId = 'repo-1::/tmp/wt-1'
    const now = 10_000
    recordWebSessionCloseIntent(owner, worktreeId, 'agent-session:sess-1', now)

    const inFlightFrame: RuntimeMobileSessionTabsResult = {
      worktree: worktreeId,
      publicationEpoch: 'structured:1',
      snapshotVersion: 2,
      activeGroupId: 'g-1',
      activeTabId: 'agent-chat-tab-v1-reopened',
      activeTabType: 'agent-session',
      tabs: [
        {
          type: 'agent-session',
          id: 'agent-chat-tab-v1-reopened',
          title: 'Antigravity Chat',
          sessionId: 'sess-1',
          agent: 'antigravity',
          isActive: true
        }
      ]
    }
    const suppressed = prepareWebSessionTabsSnapshotBase(
      useAppStore.getState(),
      inFlightFrame,
      owner.environmentId,
      worktreeId,
      now + 50,
      undefined,
      { contentScope: 'agent-session' }
    )
    expect(suppressed.snapshot.tabs).toEqual([])
    expect(
      isWebSessionCloseIntentPending(owner, worktreeId, 'agent-session:sess-1', now + 50)
    ).toBe(true)

    const confirmingEmptyFrame: RuntimeMobileSessionTabsResult = {
      ...inFlightFrame,
      snapshotVersion: 3,
      activeTabId: null,
      activeTabType: null,
      tabs: []
    }
    prepareWebSessionTabsSnapshotBase(
      useAppStore.getState(),
      confirmingEmptyFrame,
      owner.environmentId,
      worktreeId,
      now + 100,
      undefined,
      { contentScope: 'agent-session' }
    )
    expect(
      isWebSessionCloseIntentPending(owner, worktreeId, 'agent-session:sess-1', now + 100)
    ).toBe(false)
  })

  it('treats session.tabs.close tab_not_found as retired when agentSession.close succeeded, but fails closed on transport errors', async () => {
    const errors: unknown[] = []
    setTestWindowApi({
      runtime: {
        call: async (req: { method: string }) => {
          if (req.method === 'agentSession.close') {
            return { ok: true, result: { ok: true } }
          }
          return { ok: false, error: { code: 'tab_not_found', message: 'Tab not found' } }
        }
      }
    })
    const racedClosed = await retireStructuredAgentSessionTab({
      target: { kind: 'local' },
      worktreeId: 'wt-1',
      sessionId: 'sess-race',
      hostTabId: 'agent-chat-tab-v1-race',
      onError: (err) => errors.push(err)
    })
    expect(racedClosed).toBe(true)
    expect(errors).toEqual([])

    setTestWindowApi({
      runtime: {
        call: async (req: { method: string }) => {
          if (req.method === 'agentSession.close') {
            return { ok: true, result: { ok: true } }
          }
          return {
            ok: false,
            error: { code: 'runtime_unavailable', message: 'Runtime unavailable' }
          }
        }
      }
    })
    const failedClosed = await retireStructuredAgentSessionTab({
      target: { kind: 'local' },
      worktreeId: 'wt-1',
      sessionId: 'sess-fail',
      onError: (err) => errors.push(err)
    })
    expect(failedClosed).toBe(false)
    expect(errors.length).toBe(1)
  })

  it('blocks activation inventory on unpublished or unverifiable snapshots while allowing affirmed empty snapshots', async () => {
    const worktreeId = 'repo-1::/tmp/wt-local'
    let nextSnapshot: RuntimeMobileSessionTabsResult = {
      worktree: worktreeId,
      publicationEpoch: UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH,
      snapshotVersion: 0,
      activeGroupId: null,
      activeTabId: null,
      activeTabType: null,
      tabs: []
    }
    setTestWindowApi({
      runtime: {
        call: async () => ({ ok: true, result: nextSnapshot })
      }
    })

    await expect(readWorktreeStructuredActivationInventory(worktreeId)).rejects.toThrow(
      'structured session inventory unverifiable'
    )

    nextSnapshot = {
      ...nextSnapshot,
      publicationEpoch: 'empty:1',
      agentSessionsUnverifiable: true
    }
    await expect(readWorktreeStructuredActivationInventory(worktreeId)).rejects.toThrow(
      'structured session inventory unverifiable'
    )

    nextSnapshot = {
      worktree: worktreeId,
      publicationEpoch: 'empty:1',
      snapshotVersion: 0,
      activeGroupId: null,
      activeTabId: null,
      activeTabType: null,
      tabs: []
    }
    await expect(readWorktreeStructuredActivationInventory(worktreeId)).resolves.toBe(false)
  })
})
