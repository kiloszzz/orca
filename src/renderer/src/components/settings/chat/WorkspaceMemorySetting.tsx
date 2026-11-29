import { useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SourceControlAiSettingsPatch } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { setSourceControlActionDefault } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { CUSTOM_AGENT_ID } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  DEFAULT_WORKSPACE_MEMORY_AUTO_INJECT_DELAY_MINUTES,
  DEFAULT_WORKSPACE_MEMORY_IDLE_DISTILL_MINUTES,
  isWorkspaceMemoryActive,
  MAX_WORKSPACE_MEMORY_MINUTES,
  normalizeWorkspaceMemorySettings,
  resolveExplicitWorkspaceMemoryAgent,
  type WorkspaceMemorySettings
} from '../../../../../shared/workspace-memory/workspace-memory-types'
import { useTranslate } from '@/i18n/use-translate'
import { syncWorkspaceMemoryConfigToConnectedHosts } from '@/lib/workspace-memory/workspace-memory-rpc'
import { useAppStore } from '../../../store/index'
import { NumberField, SettingsRow, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { matchesSettingsSearch } from '../search/settings-search'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { CustomAgentCommandField } from '../source-control/CustomAgentCommandField'
import { SourceControlTextActionAgentPicker } from '../source-control/text-actions/SourceControlTextActionAgentPicker'
import { replayGlobalTextModelEdits } from '../source-control/text-actions/source-control-text-action-model-replay'
import {
  getWorkspaceMemorySearchEntry,
  WORKSPACE_MEMORY_SETTING_SECTION_ID
} from './workspace-memory-search'

const DEFAULT_AGENT_VALUE = '__default_agent__'

type WorkspaceMemorySettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  writeSourceControlAiSettings: (patch: SourceControlAiSettingsPatch) => Promise<void>
  forceVisible?: boolean
}

export function WorkspaceMemorySetting({
  settings,
  updateSettings,
  writeSourceControlAiSettings,
  forceVisible = false
}: WorkspaceMemorySettingProps): React.JSX.Element | null {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const memorySettings = useMemo(
    () => normalizeWorkspaceMemorySettings(settings.workspaceMemory),
    [settings.workspaceMemory]
  )
  const config = useMemo(
    () => normalizeSourceControlAiSettings(settings.sourceControlAi, settings.commitMessageAi),
    [settings.sourceControlAi, settings.commitMessageAi]
  )
  const recipe = config.actions?.workspaceMemory
  const selectedAgent = recipe?.agentId ?? null
  const explicitAgent = resolveExplicitWorkspaceMemoryAgent(settings)
  const active = isWorkspaceMemoryActive(settings)
  const [customCommandDraft, setCustomCommandDraft] = useState<string | null>(null)

  const searchEntry = getWorkspaceMemorySearchEntry()
  if (!forceVisible && !matchesSettingsSearch(query, [searchEntry])) {
    return null
  }

  const saveFailed = (): void => {
    toast.error(
      t('settings.chat.workspaceMemory.saveFailed', 'Could not save workspace memory settings.')
    )
  }

  const persistMemorySettings = (patch: Partial<WorkspaceMemorySettings>): void => {
    const next = normalizeWorkspaceMemorySettings({ ...memorySettings, ...patch })
    void Promise.resolve(updateSettings({ workspaceMemory: next }))
      .then(() => {
        syncWorkspaceMemoryConfigToConnectedHosts({ ...settings, workspaceMemory: next })
      })
      .catch(saveFailed)
  }

  const pickAgent = (value: string): void => {
    const nextAgentId =
      value === DEFAULT_AGENT_VALUE ? null : isTuiAgent(value) ? value : CUSTOM_AGENT_ID
    void writeSourceControlAiSettings((current) => ({
      actions: setSourceControlActionDefault(current.actions, 'workspaceMemory', {
        agentId: nextAgentId
      })
    }))
      .then(() => {
        const latest = useAppStore.getState().settings
        if (latest) {
          syncWorkspaceMemoryConfigToConnectedHosts(latest)
        }
      })
      .catch(saveFailed)
  }

  const commitCustomCommand = (): void => {
    if (customCommandDraft === null) {
      return
    }
    const nextCommand = customCommandDraft.trim()
    setCustomCommandDraft(null)
    if (nextCommand === config.customAgentCommand.trim()) {
      return
    }
    void writeSourceControlAiSettings({ customAgentCommand: nextCommand })
      .then(() => {
        const latest = useAppStore.getState().settings
        if (latest) {
          syncWorkspaceMemoryConfigToConnectedHosts(latest)
        }
      })
      .catch(saveFailed)
  }

  const enableLabel = t('settings.chat.workspaceMemory.enable', 'Enable workspace memory')

  return (
    <SettingsGroup id={WORKSPACE_MEMORY_SETTING_SECTION_ID} title={searchEntry.title}>
      <SearchableSetting {...searchEntry} forceVisible={forceVisible} className="max-w-none">
        <SettingsSwitchRow
          label={enableLabel}
          description={searchEntry.description}
          checked={memorySettings.enabled}
          ariaLabel={enableLabel}
          onChange={() => persistMemorySettings({ enabled: !memorySettings.enabled })}
        />
      </SearchableSetting>

      {memorySettings.enabled && !active ? (
        <div className="pb-3">
          <div className="flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t(
                'settings.chat.workspaceMemory.extractorRequiredNotice',
                'Select an extraction agent below for workspace memory to take effect. While unselected, nothing is extracted or injected.'
              )}
            </span>
          </div>
        </div>
      ) : null}

      {memorySettings.enabled || explicitAgent !== null ? (
        <>
          <SettingsRow
            label={t('settings.chat.workspaceMemory.agentLabel', 'Extraction model')}
            description={t(
              'settings.chat.workspaceMemory.agentDescription',
              'Required. Distills completed turns in the background into workspace MEMORY.md. Pick a fast, inexpensive model.'
            )}
            control={
              <div className="w-64">
                <SourceControlTextActionAgentPicker
                  actionId="workspaceMemory"
                  agent={selectedAgent}
                  requireExplicitAgent
                  defaultAgentLabel={t(
                    'settings.chat.workspaceMemory.notConfiguredAgent',
                    'Not selected (inactive)'
                  )}
                  source={config}
                  draft={{
                    commandInputTemplate: recipe?.commandInputTemplate ?? '{basePrompt}',
                    agentArgs: recipe?.agentArgs ?? '',
                    modelChoice: config.modelOverridesByOperation?.workspaceMemory
                  }}
                  onAgentChange={pickAgent}
                  onChange={(_choice, _agentArgs, edits) => {
                    if (!edits?.length) {
                      return
                    }
                    void writeSourceControlAiSettings((current) => ({
                      modelOverridesByOperation: {
                        ...current.modelOverridesByOperation,
                        workspaceMemory: replayGlobalTextModelEdits(
                          current,
                          'workspaceMemory',
                          edits
                        )
                      }
                    }))
                      .then(() => {
                        const latest = useAppStore.getState().settings
                        if (latest) {
                          syncWorkspaceMemoryConfigToConnectedHosts(latest)
                        }
                      })
                      .catch(saveFailed)
                  }}
                  writeSourceControlAiSettings={writeSourceControlAiSettings}
                />
              </div>
            }
          />

          {selectedAgent === CUSTOM_AGENT_ID ? (
            <div data-settings-row="" className="py-3" onBlur={commitCustomCommand}>
              <CustomAgentCommandField
                id="workspace-memory-custom-command"
                value={customCommandDraft ?? config.customAgentCommand}
                onChange={setCustomCommandDraft}
                description={t(
                  'settings.chat.workspaceMemory.customCommandDescription',
                  'Command line shared by custom-command recipes. Use {prompt} as an argument; otherwise the prompt is piped to stdin.'
                )}
              />
            </div>
          ) : null}

          <NumberField
            label={t('settings.chat.workspaceMemory.idleLabel', 'Distill after idle (minutes)')}
            description={t(
              'settings.chat.workspaceMemory.idleDescription',
              'Wait this long after a completed turn before distilling so rapid follow-ups batch together.'
            )}
            value={memorySettings.idleDistillMinutes}
            defaultValue={DEFAULT_WORKSPACE_MEMORY_IDLE_DISTILL_MINUTES}
            min={1}
            max={MAX_WORKSPACE_MEMORY_MINUTES}
            integer
            onChange={(next) => persistMemorySettings({ idleDistillMinutes: next })}
          />

          <NumberField
            label={t(
              'settings.chat.workspaceMemory.autoInjectLabel',
              'Auto-inject update delay (minutes)'
            )}
            description={t(
              'settings.chat.workspaceMemory.autoInjectDescription',
              'When another chat updates workspace memory, wait this long before appending the diff to your next message. Use 0 for immediate, or leave blank for manual sync only.'
            )}
            value={memorySettings.autoInjectDelayMinutes ?? undefined}
            defaultValue={DEFAULT_WORKSPACE_MEMORY_AUTO_INJECT_DELAY_MINUTES}
            min={0}
            max={MAX_WORKSPACE_MEMORY_MINUTES}
            integer
            placeholder={t('settings.chat.workspaceMemory.manualOnly', 'Manual')}
            onChange={(next) => persistMemorySettings({ autoInjectDelayMinutes: next })}
            onClear={() => persistMemorySettings({ autoInjectDelayMinutes: null })}
          />
        </>
      ) : null}
    </SettingsGroup>
  )
}
