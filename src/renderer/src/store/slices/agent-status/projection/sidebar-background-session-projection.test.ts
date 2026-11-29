import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  clearSidebarSessionParked,
  markSidebarSessionParked
} from '@/components/native-chat/session/status/sidebar-background-session-tabs'
import { getAgentPaneExecutionHost } from '../pane-authority/agent-pane-execution-host'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'

const WORKTREE = 'wt-parked-chat'
const SESSION_LOCAL = 'sess-local-1'
const SESSION_REMOTE = 'sess-remote-1'
const REMOTE_ENV = 'ssh-dev'
const REMOTE_HOST = toRuntimeExecutionHostId(REMOTE_ENV)

function makeOpenChatTab(input: {
  id: string
  sessionId: string
  executionHostId: typeof LOCAL_EXECUTION_HOST_ID | typeof REMOTE_HOST
}): Tab {
  return {
    id: input.id,
    entityId: input.sessionId,
    groupId: 'group-1',
    worktreeId: WORKTREE,
    executionHostId: input.executionHostId,
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    label: 'Parked Chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1_000
  }
}

beforeEach(() => {
  useAppStore.setState({
    tabsByWorktree: {},
    unifiedTabsByWorktree: {},
    ptyIdsByTabId: {},
    terminalLayoutsByTabId: {}
  })
})

afterEach(() => {
  clearSidebarSessionParked({ kind: 'local' }, SESSION_LOCAL)
  clearSidebarSessionParked({ kind: 'environment', environmentId: REMOTE_ENV }, SESSION_REMOTE)
})

it('retains a parked idle local structured chat in sidebar projection and resolves its execution host after top tab close', () => {
  const standInTabId = structuredAgentSessionTabId(SESSION_LOCAL)
  const standInPaneKey = structuredAgentSessionPaneKey(standInTabId, SESSION_LOCAL)
  const openTab = makeOpenChatTab({
    id: standInTabId,
    sessionId: SESSION_LOCAL,
    executionHostId: LOCAL_EXECUTION_HOST_ID
  })
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [openTab] } })
  useAppStore.getState().setAgentStatus(
    standInPaneKey,
    {
      state: 'done',
      prompt: 'Done prompt',
      agentType: 'codex',
      sessionBoundary: false
    },
    'Parked Chat',
    { updatedAt: 2_000, allowOlderTimestamp: true },
    { tabId: standInTabId, worktreeId: WORKTREE }
  )

  expect(
    useAppStore
      .getState()
      .agentStatusByPaneKey.projection.list(WORKTREE)
      .map((row) => row.paneKey)
  ).toEqual([standInPaneKey])

  markSidebarSessionParked({ kind: 'local' }, SESSION_LOCAL, {
    worktreeId: WORKTREE,
    agent: 'codex',
    label: 'Parked Chat'
  })
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [] } })

  const state = useAppStore.getState()
  expect(state.agentStatusByPaneKey.projection.list(WORKTREE).map((row) => row.paneKey)).toEqual([
    standInPaneKey
  ])
  expect(
    getAgentPaneExecutionHost(state, standInPaneKey, state.agentStatusByPaneKey.get(standInPaneKey))
  ).toBe(LOCAL_EXECUTION_HOST_ID)

  clearSidebarSessionParked({ kind: 'local' }, SESSION_LOCAL)
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [] } })
  expect(useAppStore.getState().agentStatusByPaneKey.projection.list(WORKTREE)).toEqual([])
})

it('resolves the remote execution host for a parked remote structured chat after top tab close', () => {
  const standInTabId = structuredAgentSessionTabId(SESSION_REMOTE)
  const standInPaneKey = structuredAgentSessionPaneKey(standInTabId, SESSION_REMOTE)
  const openTab = makeOpenChatTab({
    id: 'agent-chat-tab-v1-remote',
    sessionId: SESSION_REMOTE,
    executionHostId: REMOTE_HOST
  })
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [openTab] } })
  markSidebarSessionParked({ kind: 'environment', environmentId: REMOTE_ENV }, SESSION_REMOTE, {
    worktreeId: WORKTREE,
    agent: 'codex',
    label: 'Remote Chat'
  })
  useAppStore.setState({ unifiedTabsByWorktree: { [WORKTREE]: [] } })
  useAppStore.getState().setAgentStatus(
    standInPaneKey,
    {
      state: 'done',
      prompt: 'Remote prompt',
      agentType: 'codex',
      sessionBoundary: false
    },
    'Remote Chat',
    { updatedAt: 3_000, allowOlderTimestamp: true },
    { tabId: standInTabId, worktreeId: WORKTREE }
  )

  const state = useAppStore.getState()
  expect(state.agentStatusByPaneKey.projection.list(WORKTREE).map((row) => row.paneKey)).toEqual([
    standInPaneKey
  ])
  expect(
    getAgentPaneExecutionHost(state, standInPaneKey, state.agentStatusByPaneKey.get(standInPaneKey))
  ).toBe(REMOTE_HOST)
})
