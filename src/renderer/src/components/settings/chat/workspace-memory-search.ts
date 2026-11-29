import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const WORKSPACE_MEMORY_SETTING_SECTION_ID = 'chat-workspace-memory'

export const getWorkspaceMemorySearchEntry = createLocalizedCatalog((): SettingsSearchEntry => ({
  targetSectionId: WORKSPACE_MEMORY_SETTING_SECTION_ID,
  title: translate('settings.chat.workspaceMemory.title', 'Workspace memory'),
  description: translate(
    'settings.chat.workspaceMemory.description',
    'Share concise distilled memory across chats in the same workspace without breaking prompt prefix cache. Requires selecting an extraction model to take effect.'
  ),
  keywords: [
    ...translateSearchKeyword('settings.chat.workspaceMemory.enable', 'Enable workspace memory'),
    ...translateSearchKeyword('settings.chat.workspaceMemory.agentLabel', 'Extraction model'),
    ...translateSearchKeyword(
      'settings.chat.workspaceMemory.autoInjectLabel',
      'Auto-inject update delay (minutes)'
    )
  ]
}))
