import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import { DSH_ACP_LAUNCH_SPEC } from '../../dsh-acp/dsh-acp-launch-spec'
import type { AcpLaunchSpec } from './acp-launch-contract'

// Custom build ships only Antigravity and dsh-acp ACP specs so unused adapters tree-shake out of main/orcad.
export const ACP_LAUNCH_SPECS: readonly AcpLaunchSpec[] = [
  ANTIGRAVITY_LAUNCH_SPEC,
  DSH_ACP_LAUNCH_SPEC
]

export function acpLaunchSpecFor(agent: string): AcpLaunchSpec | null {
  return ACP_LAUNCH_SPECS.find((spec) => spec.agent === agent) ?? null
}
