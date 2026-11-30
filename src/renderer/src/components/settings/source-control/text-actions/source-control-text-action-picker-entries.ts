import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import type { AgentSessionModelOption } from '../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentPickerEntry } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import {
  getCommitMessageAgentCapability,
  getCommitMessageAgentSpec,
  type DefaultTuiAgentPreference
} from '../../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { CommitMessageAiSettings } from '../../../../../../shared/source-control/ai/generation/commit-message-ai-types'
import { isGlobalAiTextAction } from '../../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { removeSourceControlAiArgumentFlag } from '../../../../../../shared/source-control/ai/recipes/source-control-ai-argument-flags'
import { projectSourceControlAiToLegacyCommitMessageAi } from '../../../../../../shared/source-control/ai/settings/source-control-ai-legacy-projection'
import {
  getDiscoveredModels,
  getTextGenerationModels,
  resolveThinkingLevel
} from '../../../../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import type {
  AiTextOperation,
  RepoSourceControlAiOverrides,
  SourceControlAiModelChoice,
  SourceControlAiSettings
} from '../../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import { resolveSourceControlAiActionModelDefault } from '../../../../../../shared/source-control/ai/source-control-ai-operation-resolution'
import { getAgentCatalogForAction } from '../source-control-action-recipe-options'
import { buildWorkspaceMemoryAntigravityEntry } from './use-workspace-memory-antigravity-catalog'

export function buildTextActionCatalogEntries(input: {
  source: SourceControlAiSettings
  repoAi?: RepoSourceControlAiOverrides
  operation: AiTextOperation
  scope: 'global' | 'repo'
  hostKey: string
  choice?: SourceControlAiModelChoice
  defaultAgent: DefaultTuiAgentPreference
  legacy?: CommitMessageAiSettings
  antigravityModels: readonly AgentSessionModelOption[]
  t: Translate
}): AgentPickerEntry[] {
  const { source, repoAi, operation, scope, hostKey, choice, defaultAgent, legacy, t } = input
  const inheritedChoices = { ...source.modelOverridesByOperation }
  if (scope === 'global') {
    delete inheritedChoices[operation]
  }
  const inheritedSource = { ...source, modelOverridesByOperation: inheritedChoices }
  const repoChoices = { ...repoAi?.modelOverridesByOperation }
  if (!isGlobalAiTextAction(operation)) {
    delete repoChoices[operation]
  }
  const inheritedRepo = { ...repoAi, modelOverridesByOperation: repoChoices }
  const inheritedLegacy = projectSourceControlAiToLegacyCommitMessageAi(inheritedSource, legacy)
  // The card's draft choice is what Save writes, so defaults preview clears against it.
  const ownSource =
    scope === 'global'
      ? {
          ...source,
          modelOverridesByOperation: {
            ...source.modelOverridesByOperation,
            [operation]: choice
          }
        }
      : source
  const ownRepo =
    scope === 'repo'
      ? {
          ...repoAi,
          modelOverridesByOperation: {
            ...repoAi?.modelOverridesByOperation,
            [operation]: choice
          }
        }
      : undefined
  const entries = getAgentCatalogForAction(operation, null).flatMap((agent): AgentPickerEntry[] => {
    const capability = getCommitMessageAgentCapability(agent.id)
    if (!capability) {
      return []
    }
    const discovered = getDiscoveredModels(source, legacy, hostKey, agent.id)
    const forcedSource = {
      ...ownSource,
      discoveredModelsByAgent: {},
      discoveredModelsByAgentByHost: { [hostKey]: { [agent.id]: discovered } },
      actions: {
        ...source.actions,
        [operation]: { ...source.actions?.[operation], agentId: agent.id }
      }
    }
    const forcedRepo = !isGlobalAiTextAction(operation)
      ? {
          sourceControlAi: {
            ...(ownRepo ?? repoAi),
            actionOverrides: {
              ...repoAi?.actionOverrides,
              [operation]: { ...repoAi?.actionOverrides?.[operation], agentId: agent.id }
            }
          }
        }
      : null
    const inherited = resolveSourceControlAiActionModelDefault(
      {
        settings: {
          sourceControlAi: forcedSource,
          commitMessageAi: legacy,
          defaultTuiAgent: defaultAgent
        },
        repo: forcedRepo,
        operation,
        discoveryHostKey: hostKey
      },
      scope
    )
    const params = inherited.ok ? inherited.value.params : undefined
    const models = new Map(
      getTextGenerationModels(capability.models, source, legacy, hostKey, agent.id).map((model) => [
        model.id,
        model
      ])
    )
    const effortByModel = Object.fromEntries(
      [...models.values()].map((model) => [
        model.id,
        resolveThinkingLevel({
          model,
          source: ownSource,
          legacy,
          repoOverrides: ownRepo,
          operation
        })
      ])
    )
    return [
      {
        agent: agent.id,
        label: agent.label,
        rows: [{ agent: agent.id, kind: 'cli' }],
        surfaces: ['terminal'],
        defaultSurface: 'terminal',
        arguments: '',
        terminal: {
          model: params?.model ?? capability.defaultModelId,
          ...(params?.thinkingLevel ? { options: { effort: params.thinkingLevel } } : {})
        },
        structured: {},
        textGeneration: {
          defaultLabel: '',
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
          models: [...models.values()].map((model) => ({
            id: model.id,
            label: model.label,
            isDefault: model.id === params?.model,
            efforts:
              model.thinkingLevels?.map((level) => ({ value: level.id, label: level.label })) ?? [],
            defaultEffort: resolveThinkingLevel({
              model,
              source: inheritedSource,
              legacy: inheritedLegacy,
              repoOverrides: inheritedRepo,
              operation
            })
          }))
        }
      }
    ]
  })
  if (operation === 'workspaceMemory' && !entries.some((entry) => entry.agent === 'antigravity')) {
    const antigravityAgent = getAgentCatalog().find((entry) => entry.id === 'antigravity')
    if (antigravityAgent) {
      entries.push(
        buildWorkspaceMemoryAntigravityEntry({
          label: antigravityAgent.label,
          models: input.antigravityModels,
          choice,
          hostKey,
          defaultModelLabel: t('agentPicker.effortDefault', 'Default')
        })
      )
    }
  }
  return entries
}

/** Per-render facts for a text entry: its default row label and what the card's Arguments own. */
export function textActionPickerEntryView(
  entry: AgentPickerEntry,
  ownerKey: string,
  agentArgs: string,
  listing: boolean,
  t: Translate = translate
): AgentPickerEntry {
  const spec = getCommitMessageAgentSpec(entry.agent)
  const model = spec
    ? removeSourceControlAiArgumentFlag(agentArgs, spec, 'model')
    : { agentArgs, unrecognized: false }
  const effort = spec
    ? removeSourceControlAiArgumentFlag(agentArgs, spec, 'effort')
    : { agentArgs, unrecognized: false }
  const defaultModel =
    entry.catalog.origin !== 'unknown'
      ? entry.catalog.models.find((model) => model.id === entry.terminal.model)
      : undefined
  const defaultLabel =
    entry.textGeneration?.defaultLabel ||
    t('agentPicker.sameAsTextDefault', 'Same as default · {{value0}}', {
      value0: [
        defaultModel?.label ?? entry.terminal.model,
        defaultModel?.efforts.find((effort) => effort.value === entry.terminal.options?.effort)
          ?.label
      ]
        .filter(Boolean)
        .join(' · ')
    })
  return {
    ...entry,
    catalog: listing ? { ...entry.catalog, listingInProgress: true as const } : entry.catalog,
    ownerKey,
    textGeneration: {
      ...entry.textGeneration!,
      defaultLabel,
      modelInArguments: model.unrecognized || model.agentArgs !== agentArgs,
      effortInArguments: effort.unrecognized || effort.agentArgs !== agentArgs,
      modelArgumentsUnrecognized: model.unrecognized,
      effortArgumentsUnrecognized: effort.unrecognized,
      effortInModel: spec ? spec.effortFlag.some((flag) => flag.modelVariant) : false
    }
  }
}
