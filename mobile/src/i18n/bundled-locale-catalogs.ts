import { gunzipSync, strFromU8 } from 'fflate'
import type { SupportedUiLocale } from '../../../src/shared/i18n/ui-locale'
import { decodeBase64Bytes } from '../transport/encryption/base64-byte-codec'

export type LocaleCatalog = Readonly<Record<string, unknown>>

// Ship only zh alongside inline English so mobile builds skip unused locale chunks.
const CATALOG_IMPORTS: Partial<Record<Exclude<SupportedUiLocale, 'en'>, () => Promise<string>>> = {
  zh: () => import('./locales-compressed/zh.generated').then((module) => module.default)
}

function isLocaleCatalog(value: unknown): value is LocaleCatalog {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function importBundledLocaleCatalog(
  locale: Exclude<SupportedUiLocale, 'en'>
): Promise<LocaleCatalog> {
  const loader = CATALOG_IMPORTS[locale]
  if (!loader) {
    throw new Error(`Locale catalog not bundled: ${locale}`)
  }
  const encoded = await loader()
  const parsed: unknown = JSON.parse(strFromU8(gunzipSync(decodeBase64Bytes(encoded))))
  if (!isLocaleCatalog(parsed)) {
    throw new Error(`Invalid bundled locale catalog for ${locale}`)
  }
  return parsed
}
