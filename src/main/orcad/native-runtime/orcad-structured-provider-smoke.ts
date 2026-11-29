import {
  CUSTOM_ENABLE_CLAUDE_SDK,
  CUSTOM_ENABLED_TUI_AGENTS
} from '../../../shared/custom-build/custom-feature-profile'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'

export async function smokeLoadOrcadStructuredProviders(): Promise<void> {
  if (!CUSTOM_ENABLE_CLAUDE_SDK) {
    for (const agent of CUSTOM_ENABLED_TUI_AGENTS) {
      if (!structuredAgentRuntimeMetadata(agent)) {
        throw new Error(`structured provider missing from orcad catalog: ${agent}`)
      }
    }
    return
  }
  const { openClaudeStreamJsonConnection } =
    await import('../../claude/claude-stream-json-connection')
  const loaded = new Error('structured provider module loaded')
  try {
    await openClaudeStreamJsonConnection(
      { pathToClaudeCodeExecutable: 'unused', cwd: process.cwd(), options: {} },
      {},
      undefined,
      () => {
        throw loaded
      }
    )
  } catch (error) {
    if (error === loaded) {
      return
    }
    throw error
  }
  throw new Error('structured provider load check did not reach the SDK boundary')
}
