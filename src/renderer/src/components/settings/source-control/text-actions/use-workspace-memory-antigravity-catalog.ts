import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { AgentSessionModelCatalogResult } from '../../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { labelFromModelId } from '../../../../../../shared/agent-session/options/model-catalog/model-id-label'
import type { AgentPickerEntry } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { isCustomEnabledTuiAgent } from '../../../../../../shared/custom-build/custom-feature-profile'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { readSourceControlAiModelChoiceForHost } from '../../../../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import type { SourceControlAiModelChoice } from '../../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { readHostModelCatalogSnapshot } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { useAppStore } from '@/store/index'

const SETTINGS_SNAPSHOT_LAUNCH = { newLaunch: true, seedsModel: true } as const
const DEFAULT_ANTIGRAVITY_MODEL_ID = 'default'

// Remember merged ACP models across Settings reopens in this renderer session so triggers don't flash.
let cachedAntigravityModels: AgentSessionModelOption[] = []

function mergeModelOptions(
  lists: readonly (readonly AgentSessionModelOption[])[]
): AgentSessionModelOption[] {
  const byId = new Map<string, AgentSessionModelOption>()
  for (const list of lists) {
    for (const model of list) {
      if (!model.id) {
        continue
      }
      const existing = byId.get(model.id)
      if (!existing || (existing.efforts.length === 0 && model.efforts.length > 0)) {
        byId.set(model.id, model)
      }
    }
  }
  return [...byId.values()]
}

function readSnapshotModels(targets: readonly RuntimeClientTarget[]): AgentSessionModelOption[] {
  const lists: AgentSessionModelOption[][] = []
  for (const target of targets) {
    const snapshot = readHostModelCatalogSnapshot(target, 'antigravity', SETTINGS_SNAPSHOT_LAUNCH)
    if (snapshot && snapshot.origin !== 'unknown' && snapshot.models.length > 0) {
      lists.push(snapshot.models)
    }
  }
  return mergeModelOptions(lists)
}

async function fetchTargetAntigravityModels(
  target: RuntimeClientTarget
): Promise<AgentSessionModelOption[]> {
  try {
    let catalog = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
      target,
      'agentSession.modelCatalog',
      { agent: 'antigravity' }
    )
    if (catalog.waitExpired || catalog.listingInProgress) {
      catalog = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
        target,
        'agentSession.modelCatalog',
        { agent: 'antigravity', waitForListing: true }
      )
    }
    return catalog.origin !== 'unknown' ? catalog.models : []
  } catch {
    return []
  }
}

function connectedAntigravityTargets(): RuntimeClientTarget[] {
  const state = useAppStore.getState()
  const targets: RuntimeClientTarget[] = [{ kind: 'local' }]
  for (const env of state.runtimeEnvironments ?? []) {
    if (!env?.id) {
      continue
    }
    const status = state.runtimeStatusByEnvironmentId.get(env.id)
    if (runtimeHostConnectionStateForEntry(status) === 'connected') {
      targets.push({ kind: 'environment', environmentId: env.id })
    }
  }
  return targets
}

/** Discovers Antigravity models via native ACP across local and connected remote SSH hosts. */
export function useWorkspaceMemoryAntigravityCatalog(
  enabled: boolean,
  selected: boolean
): { models: AgentSessionModelOption[]; listing: boolean; discover: () => void } {
  const connectedEnvIds = useAppStore(
    useShallow((state) =>
      (state.runtimeEnvironments ?? [])
        .filter(
          (env) =>
            env?.id &&
            runtimeHostConnectionStateForEntry(state.runtimeStatusByEnvironmentId.get(env.id)) ===
              'connected'
        )
        .map((env) => env.id)
    )
  )
  const snapshotModels = useMemo(() => {
    if (!enabled || !isCustomEnabledTuiAgent('antigravity')) {
      return []
    }
    const targets: RuntimeClientTarget[] = [
      { kind: 'local' },
      ...connectedEnvIds.map((environmentId) => ({ kind: 'environment' as const, environmentId }))
    ]
    return mergeModelOptions([readSnapshotModels(targets), cachedAntigravityModels])
  }, [enabled, connectedEnvIds])

  const [fetchedModels, setFetchedModels] = useState<AgentSessionModelOption[]>(snapshotModels)
  const [listing, setListing] = useState(false)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const discover = useCallback(() => {
    if (!enabled || !isCustomEnabledTuiAgent('antigravity')) {
      return
    }
    if (inFlightRef.current) {
      setListing(true)
      return
    }
    const targets = connectedAntigravityTargets()
    setListing(true)
    const run = Promise.all(targets.map(fetchTargetAntigravityModels))
      .then((results) => {
        const merged = mergeModelOptions([readSnapshotModels(targets), ...results])
        if (merged.length > 0) {
          cachedAntigravityModels = merged
          if (mountedRef.current) {
            setFetchedModels(merged)
          }
        }
      })
      .finally(() => {
        inFlightRef.current = null
        if (mountedRef.current) {
          setListing(false)
        }
      })
    inFlightRef.current = run
  }, [enabled])

  useEffect(() => {
    if (enabled && selected && snapshotModels.length === 0) {
      discover()
    }
  }, [enabled, selected, snapshotModels.length, discover])

  const models = useMemo(
    () => mergeModelOptions([fetchedModels, snapshotModels]),
    [fetchedModels, snapshotModels]
  )
  return { models, listing, discover }
}

export function buildWorkspaceMemoryAntigravityEntry(input: {
  label: string
  models: readonly AgentSessionModelOption[]
  choice: SourceControlAiModelChoice | undefined
  hostKey: string
  defaultModelLabel: string
}): AgentPickerEntry {
  const saved =
    readSourceControlAiModelChoiceForHost(input.choice, input.hostKey, 'antigravity') ??
    input.choice?.selectedModelByAgent?.antigravity
  const savedEffort = saved ? input.choice?.selectedThinkingByModel?.[saved] : undefined
  const models: AgentSessionModelOption[] = [...input.models]
  if (
    saved &&
    saved !== DEFAULT_ANTIGRAVITY_MODEL_ID &&
    !models.some((model) => model.id === saved)
  ) {
    models.push({
      id: saved,
      label: labelFromModelId(saved),
      isDefault: false,
      efforts: savedEffort ? [{ value: savedEffort, label: savedEffort }] : [],
      ...(savedEffort ? { defaultEffort: savedEffort } : {})
    })
  }
  const effortByModel = Object.fromEntries(
    models.map((model) => [
      model.id,
      input.choice?.selectedThinkingByModel?.[model.id] ?? model.defaultEffort
    ])
  )
  return {
    agent: 'antigravity',
    label: input.label,
    rows: [{ agent: 'antigravity', kind: 'cli' }],
    surfaces: ['terminal'],
    defaultSurface: 'terminal',
    arguments: '',
    terminal: { model: DEFAULT_ANTIGRAVITY_MODEL_ID },
    structured: {},
    textGeneration: {
      defaultLabel: input.defaultModelLabel,
      effortByModel,
      modelInArguments: false,
      effortInArguments: false,
      modelArgumentsUnrecognized: false,
      effortArgumentsUnrecognized: false,
      effortInModel: false
    },
    catalog: {
      origin: 'probe',
      fetchedAt: 0,
      models: models.map((model) => ({
        ...model,
        isDefault: false
      }))
    }
  }
}
