import { useAppStore } from '@/store'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { AgentWorkspaceTrustDecision } from '../../../../../shared/agent-launch/permissions/agent-workspace-trust-decision'
import { agentWorkspaceTrustDecisionCopy as copy } from '../../agent-workspace-trust/agent-workspace-trust-decision-copy'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import type { SettingsSearchEntry } from '../search/settings-search'
import { CUSTOM_SIMPLIFY_LOW_FREQ_SETTINGS } from '../../../../../shared/custom-build/custom-feature-profile'

export function getRepositoryAgentTrustSearchEntry(): SettingsSearchEntry {
  return {
    title: copy.settingTitle(),
    description: copy.settingDescription(),
    keywords: [copy.settingKeywordTrust(), copy.settingKeywordHooks()]
  }
}

type RepositoryAgentTrustSectionProps = {
  repo: Repo
  updateRepo: (
    repoId: string,
    updates: Pick<Repo, 'agentWorkspaceTrust'>
  ) => void | Promise<boolean>
  forceVisible?: boolean
}

export function RepositoryAgentTrustSection(
  props: RepositoryAgentTrustSectionProps
): React.JSX.Element | null {
  if (CUSTOM_SIMPLIFY_LOW_FREQ_SETTINGS) {
    return null
  }
  return <RepositoryAgentTrustSectionInner {...props} />
}

function RepositoryAgentTrustSectionInner({
  repo,
  updateRepo,
  forceVisible = false
}: RepositoryAgentTrustSectionProps): React.JSX.Element {
  const globalTrustEnabled = useAppStore(
    (state) => state.settings?.agentWorkspaceTrustEnabled !== false
  )
  const entry = getRepositoryAgentTrustSearchEntry()
  const value = repo.agentWorkspaceTrust ?? 'pre-trust'
  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={[repo.displayName, ...(entry.keywords ?? [])]}
      className="space-y-3"
      forceVisible={forceVisible}
    >
      <div className="space-y-1">
        <div className="text-sm font-semibold">{entry.title}</div>
        <p className="text-xs text-muted-foreground">{entry.description}</p>
      </div>
      <SettingsSegmentedControl<AgentWorkspaceTrustDecision>
        value={value}
        onChange={(next) => {
          if (next !== value) {
            void updateRepo(repo.id, { agentWorkspaceTrust: next })
          }
        }}
        ariaLabel={entry.title}
        size="sm"
        options={[
          { value: 'pre-trust', label: copy.trustRepository() },
          { value: 'agent-asks', label: copy.letAgentsAsk() }
        ]}
      />
      {!globalTrustEnabled ? (
        <p className="text-xs text-muted-foreground">{copy.settingGlobalOff()}</p>
      ) : null}
    </SearchableSetting>
  )
}
