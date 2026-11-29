import { describe, expect, it, vi } from 'vitest'
import { findMobileSessionTabToClose } from '../../session-lifecycle/close/mobile-session-lifecycle-close-adjudication'
import {
  captureStructuredSessionSurface,
  retireCapturedStructuredSessionSurface,
  type StructuredSessionSurfaceHost,
  type StructuredSessionSurfaceRuntime
} from './structured-agent-session-close'

describe('structured-agent-session close invariants', () => {
  it('commits durable tab hide even when local presentation scope throws, but still rejects reopened replacements', async () => {
    let currentTabId: string | null = 'agent-chat-tab-v1-abc'
    const visibilityCalls: [string, boolean][] = []
    const host: StructuredSessionSurfaceHost = {
      getSessionTabId: () => currentTabId,
      setSessionTabVisibility: vi.fn(
        async (
          sessionId: string,
          visible: boolean,
          _tabId?: string,
          options?: { check?: () => void }
        ) => {
          options?.check?.()
          visibilityCalls.push([sessionId, visible])
          currentTabId = visible ? 'agent-chat-tab-v1-reopened' : null
        }
      ),
      notifySessionTabHidden: vi.fn(),
      deps: { logger: { warn: vi.fn() } }
    }
    const runtime: StructuredSessionSurfaceRuntime = {
      currentLocalStructuredSessionPresentation: () => {
        throw new Error('Chat presentation scope is unavailable')
      },
      captureStructuredAgentSessionPresentation: () => {
        throw new Error('Chat presentation scope is unavailable')
      },
      retireStructuredAgentSessionTabFromSnapshot: vi.fn(() => false),
      removeCapturedStructuredSessionSavedTabs: vi.fn()
    }

    const surface = captureStructuredSessionSurface(host, 'sess-1', runtime)
    expect(surface).toEqual({ tableId: 'agent-chat-tab-v1-abc', presentationUnavailable: true })

    const retired = await retireCapturedStructuredSessionSurface(host, 'sess-1', surface, runtime)
    expect(retired).toEqual({ committed: true })
    expect(visibilityCalls).toEqual([['sess-1', false]])

    // A reopened tab under a new table id must NOT be hidden by a stale captured surface.
    currentTabId = 'agent-chat-tab-v1-reopened'
    const staleAttempt = await retireCapturedStructuredSessionSurface(
      host,
      'sess-1',
      surface,
      runtime
    )
    expect(staleAttempt).toEqual({ committed: false })
    expect(visibilityCalls).toEqual([['sess-1', false]])
  })

  it('resolves reopened agent-session tabs by canonical agent-session:<id> address on close', () => {
    const tab = findMobileSessionTabToClose(
      {
        worktree: 'wt-1',
        publicationEpoch: 'structured:1',
        snapshotVersion: 2,
        activeGroupId: 'g-1',
        activeTabId: 'agent-chat-tab-v1-reopened',
        activeTabType: 'agent-session',
        tabs: [
          {
            type: 'agent-session',
            id: 'agent-chat-tab-v1-reopened',
            title: 'Chat',
            sessionId: 'sess-reopened',
            agent: 'antigravity',
            isActive: true
          }
        ]
      },
      'agent-session:sess-reopened'
    )
    expect(tab?.id).toBe('agent-chat-tab-v1-reopened')
  })
})
