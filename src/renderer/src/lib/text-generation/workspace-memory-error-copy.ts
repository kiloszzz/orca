import { translate } from '@/i18n/i18n'

type CopyValues = Record<string, string | number>

export const WORKSPACE_MEMORY_ERROR_COPY = {
  commandTemplateEmptyWorkspaceMemory: (values: CopyValues) =>
    translate(
      'sourceControl.textGeneration.errors.commandTemplateEmptyWorkspaceMemory',
      'Command template is empty for workspace memory.',
      values
    ),
  workspaceMemoryAgentUnsupported: (values: CopyValues) =>
    translate(
      'sourceControl.textGeneration.errors.workspaceMemoryAgentUnsupported',
      'Choose a supported extraction agent in Settings -> Chat -> Workspace memory. Supported agents: {{agents}}, or Custom command.',
      values
    ),
  agentCannotGenerateWorkspaceMemory: (values: CopyValues) =>
    translate(
      'sourceControl.textGeneration.errors.agentCannotGenerateWorkspaceMemory',
      'Agent "{{agent}}" does not support workspace memory extraction. Supported agents: {{agents}}, or Custom command.',
      values
    )
}
