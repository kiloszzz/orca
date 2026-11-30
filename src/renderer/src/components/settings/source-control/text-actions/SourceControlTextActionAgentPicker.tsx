import type {
  TextModelChange,
  TextActionPickerProps
} from './source-control-text-action-picker-props'
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { shallow } from 'zustand/shallow'
import { useShallow } from 'zustand/react/shallow'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useAppStore } from '@/store/index'
import { getIndexedReposById } from '@/store/repos/repository-catalog-index'
import { useTranslate } from '@/i18n/use-translate'
import {
  getRepoExecutionHostId,
  parseRoutableExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import {
  getRepoCommitMessageModelDiscoveryHostKey,
  LOCAL_COMMIT_MESSAGE_HOST_KEY
} from '../../../../../../shared/source-control/ai/generation/commit-message-host-key'
import {
  isCustomAgentId,
  resolveCommitMessageAgentChoice
} from '../../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { readSourceControlAiModelChoiceForHost } from '../../../../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import { normalizeSourceControlAiSettings } from '../../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { saveSourceControlTextPickerDraft } from './source-control-text-action-picker-save'
import { registeredRepoTextModelHostKeys } from './source-control-text-action-model-replay'
import { useTextActionModelDiscovery } from './use-text-action-model-discovery'
import { useWorkspaceMemoryAntigravityCatalog } from './use-workspace-memory-antigravity-catalog'
import {
  buildTextActionCatalogEntries,
  textActionPickerEntryView
} from './source-control-text-action-picker-entries'
import { AI_TEXT_ACTION_IDS } from '../../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import type { SourceControlAiSettingsPatch } from '../../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import {
  agentPickerDraft,
  agentPickerEffectiveChoices,
  type AgentPickerEntry,
  type AgentPickerDraft
} from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { AgentLaunchPicker } from '@/components/agent/AgentLaunchPicker'

export function SourceControlTextActionAgentPicker(props: TextActionPickerProps) {
  const current = useRef(props)
  useLayoutEffect(() => {
    current.current = props
  })
  const onAgentChange = useCallback((value: string) => current.current.onAgentChange(value), [])
  const onChange = useCallback<TextModelChange>(
    (choice, args, edits) => current.current.onChange?.(choice, args, edits),
    []
  )
  const write = useCallback(
    (patch: SourceControlAiSettingsPatch) =>
      current.current.writeSourceControlAiSettings?.(patch) ?? Promise.resolve(),
    []
  )
  return (
    <TextActionPicker
      {...props}
      onAgentChange={onAgentChange}
      onChange={onChange}
      writeSourceControlAiSettings={props.writeSourceControlAiSettings ? write : undefined}
    />
  )
}

const TextActionPicker = memo(
  function TextActionPicker(props: TextActionPickerProps) {
    const t = useTranslate()
    useUiLanguageRevision()
    const settings = useAppStore(
      useShallow(
        (state) =>
          state.settings && {
            sourceControlAi: state.settings.sourceControlAi,
            commitMessageAi: state.settings.commitMessageAi,
            defaultTuiAgent: state.settings.defaultTuiAgent,
            disabledTuiAgents: state.settings.disabledTuiAgents
          }
      )
    )
    const repoId = props.repoId
    // The cached index keeps store publications from rescanning every repository per card.
    const repo = useAppStore((state) =>
      repoId ? getIndexedReposById(state.repos, repoId)[0] : undefined
    )
    const operation = AI_TEXT_ACTION_IDS.find((id) => id === props.actionId)
    if (!operation) {
      throw new Error('Text action required')
    }
    const source = useMemo(
      () =>
        props.source ??
        normalizeSourceControlAiSettings(settings?.sourceControlAi, settings?.commitMessageAi),
      [props.source, settings?.sourceControlAi, settings?.commitMessageAi]
    )
    const host = parseRoutableExecutionHostId(repo ? getRepoExecutionHostId(repo) : 'local')
    const hostKey = repo
      ? getRepoCommitMessageModelDiscoveryHostKey(repo)
      : LOCAL_COMMIT_MESSAGE_HOST_KEY
    const scope = props.repoId ? 'repo' : 'global'
    const discovery = useTextActionModelDiscovery(
      hostKey,
      props.repoId,
      props.writeSourceControlAiSettings
    )
    const antigravityMemory = useWorkspaceMemoryAntigravityCatalog(
      operation === 'workspaceMemory',
      props.agent === 'antigravity'
    )
    const choice = props.draft.modelChoice
    const defaultAgent = settings?.defaultTuiAgent
    const disabledAgents = settings?.disabledTuiAgents
    const legacy = settings?.commitMessageAi
    const repoAi = props.repoAi
    const catalogEntries = useMemo(
      () =>
        buildTextActionCatalogEntries({
          source,
          repoAi,
          operation,
          scope,
          hostKey,
          choice,
          defaultAgent,
          legacy,
          antigravityModels: antigravityMemory.models,
          t
        }),
      [
        source,
        repoAi,
        operation,
        scope,
        hostKey,
        choice,
        defaultAgent,
        legacy,
        antigravityMemory.models,
        t
      ]
    )
    const agentArgs = props.draft.agentArgs ?? ''
    const ownerKey = JSON.stringify([operation, hostKey, agentArgs])
    const entries = catalogEntries.map((entry) =>
      textActionPickerEntryView(
        entry,
        ownerKey,
        agentArgs,
        entry.agent === 'antigravity'
          ? antigravityMemory.listing
          : discovery.listing === entry.agent,
        t
      )
    )
    const draftForEntry = (entry: AgentPickerEntry): AgentPickerDraft => {
      const saved = readSourceControlAiModelChoiceForHost(choice, hostKey, entry.agent)
      const models = entry.catalog.origin !== 'unknown' ? entry.catalog.models : []
      // A pick this host can't run falls through to what generation runs instead.
      const selectedModel = saved && models.some((model) => model.id === saved) ? saved : undefined
      const model = selectedModel ?? entry.terminal.model
      const effort = entry.textGeneration?.effortByModel[model ?? '']
      return {
        ...agentPickerDraft(entry),
        arguments: '',
        choices: {
          ...(selectedModel ? { model: selectedModel } : {}),
          ...(effort ? { options: { effort } } : {})
        }
      }
    }
    const resolvedAgent = props.requireExplicitAgent
      ? props.agent
      : resolveCommitMessageAgentChoice(props.agent, defaultAgent, disabledAgents)
    const activeAgent = resolvedAgent && !isCustomAgentId(resolvedAgent) ? resolvedAgent : null
    const active = entries.find((entry) => entry.agent === activeAgent)
    const effective = active
      ? agentPickerEffectiveChoices(active, draftForEntry(active))
      : undefined
    const model =
      active?.catalog.origin !== 'unknown'
        ? active?.catalog.models.find((model) => model.id === effective?.model)
        : undefined
    const setByArguments =
      active?.textGeneration?.modelInArguments || active?.textGeneration?.effortInArguments
    const customLabel = t(
      'auto.components.settings.SourceControlAiActionRecipeDefaults.0740d30915',
      'Custom command'
    )
    const triggerLabel =
      props.agent === 'custom'
        ? customLabel
        : props.agent === null && props.defaultAgentLabel
          ? props.defaultAgentLabel
          : [
              setByArguments
                ? t('agentPicker.setByArguments', 'Set by your Arguments')
                : model?.label,
              active?.label,
              !setByArguments
                ? model?.efforts.find((effort) => effort.value === effective?.options?.effort)
                    ?.label
                : undefined
            ]
              .filter(Boolean)
              .join(' · ')
    return (
      <AgentLaunchPicker
        {...{
          draftScope: props.draftScope,
          agent: activeAgent,
          disabled: props.disabled || !settings || Boolean(props.repoId && (!repo || !host)),
          entries,
          draftForEntry,
          triggerLabel:
            triggerLabel ||
            t(
              'auto.components.settings.SourceControlAiActionRecipeDefaults.ee0e5c2a48',
              'Use default agent'
            ),
          model: {
            state: 'settled',
            rows: entries.flatMap((entry) => entry.rows),
            detection: {
              detectedIds: entries.map((entry) => entry.agent),
              isLoading: false,
              isRefreshing: false,
              detectionFailed: false,
              needsServerUpdate: false,
              refresh: async () => entries.map((entry) => entry.agent)
            }
          },
          onCatalogOpen: (agent) => {
            if (agent === 'antigravity' && operation === 'workspaceMemory') {
              antigravityMemory.discover()
              return
            }
            discovery.discover(agent)
          },
          onPick: (agent, draft, entry) => {
            const inherited =
              !props.requireExplicitAgent && draft && props.agent === null && agent === activeAgent
            if (props.agent !== agent && !inherited) {
              props.onAgentChange(agent)
            }
            if (!draft || !entry || !draft.textChanges?.length) {
              return
            }
            const saved = saveSourceControlTextPickerDraft({
              source,
              repoAi,
              repoId: props.repoId,
              choice,
              agentArgs,
              operation,
              settings,
              agent,
              entry,
              draft,
              edits: props.draft.modelEdits,
              // The preview covers today's hosts; Save covers the hosts registered when it writes.
              hostKeys: props.repoId ? [hostKey] : registeredRepoTextModelHostKeys()
            })
            props.onChange?.(saved.choice, saved.agentArgs, saved.edits)
          },
          choices: [
            {
              id: 'default',
              label:
                props.defaultAgentLabel ??
                t(
                  'auto.components.settings.SourceControlAiActionRecipeDefaults.ee0e5c2a48',
                  'Use default agent'
                ),
              onSelect: () => props.onAgentChange('__default_agent__')
            },
            { id: 'custom', label: customLabel, onSelect: () => props.onAgentChange('custom') }
          ]
        }}
      />
    )
  },
  (a, b) =>
    shallow({ ...a, draft: undefined }, { ...b, draft: undefined }) && shallow(a.draft, b.draft)
)
