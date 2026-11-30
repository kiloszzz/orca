import { CUSTOM_ENABLE_COMPUTER_USE } from '../../../shared/custom-build/custom-feature-profile'
import type {
  BundledSkillInstallResult,
  BundledSkillPlan
} from '../../../shared/skills/bundled/bundled-skill-plan'
import { BUNDLED_SKILL_SOURCES } from './bundled-skill-sources'
import {
  autoUpdateBundledSkills,
  executeBundledSkillPlan,
  type BundledSkillExecuteInput
} from './bundled-skill-plan-execution'
import { nativeBundledSkillFilesystem } from './bundled-skill-filesystem'
import { buildBundledSkillPlan } from './bundled-skill-plan'

const ACTIVE_BUNDLED_SKILL_SOURCES = CUSTOM_ENABLE_COMPUTER_USE
  ? BUNDLED_SKILL_SOURCES
  : BUNDLED_SKILL_SOURCES.filter((source) => source.name !== 'orca-computer-use')

export type BundledSkillServiceInput = Omit<BundledSkillExecuteInput, 'filesystem' | 'sources'> &
  Partial<Pick<BundledSkillExecuteInput, 'filesystem' | 'sources'>>

function withDefaults(input: BundledSkillServiceInput): BundledSkillExecuteInput {
  return {
    ...input,
    filesystem: input.filesystem ?? nativeBundledSkillFilesystem,
    sources: input.sources ?? ACTIVE_BUNDLED_SKILL_SOURCES
  }
}

export async function previewBundledSkillInstall(
  input: BundledSkillServiceInput
): Promise<BundledSkillPlan> {
  return (await buildBundledSkillPlan(withDefaults(input))).plan
}

/** Execute by preview digest, never by client-supplied operations. */
export async function installBundledSkills(
  input: BundledSkillServiceInput,
  planDigest: string
): Promise<BundledSkillInstallResult> {
  return executeBundledSkillPlan(withDefaults(input), planDigest)
}

/** Silent path: updates only hash-verified Orca copies of `names`, planned under the same locks. */
export async function autoUpdateInstalledBundledSkills(
  input: BundledSkillServiceInput & { names: readonly string[]; recordOnly?: boolean }
): Promise<BundledSkillInstallResult> {
  return autoUpdateBundledSkills({ ...withDefaults(input), names: input.names })
}
