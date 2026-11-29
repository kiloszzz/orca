import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { composeStructuredAgentSessionTurnContexts } from '../native-chat/agent-session-wire/compose-turn-contexts'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import type { StructuredAgentSessionRuntimeDeps } from '../runtime/agent-session/installation/structured-agent-session-runtime-contract'
import type { CommitMessageAgentEnvironmentResolvers } from '../text-generation/execution/commit-message-agent-environment'
import {
  WorkspaceMemoryService,
  type WorkspaceMemoryServiceSettings
} from './workspace-memory-service'
import { WorkspaceMemoryStore } from './workspace-memory-store'

export type WorkspaceMemoryRuntimeBindings = {
  getSettings: () => WorkspaceMemoryServiceSettings
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
}

let activeBindings: WorkspaceMemoryRuntimeBindings | null = null
let activeService: WorkspaceMemoryService | null = null
let activeIsBotHome: (workspaceId: string) => boolean = () => false
let activeHasOpenDispatch: ((record: AgentSessionRecord) => boolean) | undefined
const knownWorkerSessionIds = new Set<string>()

export function registerWorkspaceMemoryRuntimeBindings(
  bindings: WorkspaceMemoryRuntimeBindings
): void {
  activeBindings = bindings
}

function isOrchestrationWorkerRecord(record: AgentSessionRecord): boolean {
  if (knownWorkerSessionIds.has(record.sessionId)) {
    return true
  }
  if (activeHasOpenDispatch?.(record)) {
    knownWorkerSessionIds.add(record.sessionId)
    return true
  }
  return false
}

function ensureService(stateDirectory: string): WorkspaceMemoryService | null {
  if (!activeBindings) {
    return null
  }
  if (!activeService) {
    const bindings = activeBindings
    activeService = new WorkspaceMemoryService({
      resolveRootDirectory: () => stateDirectory,
      getSettings: () => (activeBindings ?? bindings).getSettings(),
      getHost: () => getStructuredAgentSessionHost(),
      getAgentEnvResolvers: () => (activeBindings ?? bindings).getAgentEnvResolvers(),
      isBotHome: (workspaceId) => activeIsBotHome(workspaceId),
      isOrchestrationWorker: isOrchestrationWorkerRecord
    })
  }
  return activeService
}

export function withRuntimeWorkspaceMemoryHostDeps(
  deps: StructuredAgentSessionRuntimeDeps
): StructuredAgentSessionRuntimeDeps {
  if (deps.isBotHome) {
    activeIsBotHome = deps.isBotHome
  }
  activeHasOpenDispatch = deps.hasOpenDispatch
  const service = ensureService(deps.stateDirectory)
  if (!service) {
    return deps
  }
  const previousHidden = deps.onSessionTabHidden
  return {
    ...deps,
    turnContext: composeStructuredAgentSessionTurnContexts(deps.turnContext, service.turnContext),
    onSessionTabHidden: (sessionId: string) => {
      previousHidden?.(sessionId)
      service.flushSessionOnClose(sessionId)
    }
  }
}

export function requireRegisteredWorkspaceMemoryService(): WorkspaceMemoryService {
  const service = activeService ?? ensureService(getProfileUserDataPath())
  if (!service) {
    throw new Error('Workspace memory service is not initialized')
  }
  return service
}

export async function deleteRegisteredWorkspaceMemory(workspaceId: string): Promise<void> {
  if (activeService) {
    await activeService.deleteWorkspace(workspaceId)
    return
  }
  await new WorkspaceMemoryStore(() => getProfileUserDataPath()).deleteWorkspace(workspaceId)
}
