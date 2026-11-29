import type { SupportedUiLocale } from '../../../src/shared/i18n/ui-locale'

export type LocaleCatalog = Readonly<Record<string, unknown>>

// Ship only zh alongside inline English so mobile-web builds skip unused locale chunks.
const CATALOG_IMPORTS: Partial<
  Record<Exclude<SupportedUiLocale, 'en'>, () => Promise<LocaleCatalog>>
> = {
  zh: () => import('./locales/zh.json').then((module) => module.default)
}

export function importBundledLocaleCatalog(
  locale: Exclude<SupportedUiLocale, 'en'>
): Promise<LocaleCatalog> {
  const loader = CATALOG_IMPORTS[locale]
  return loader ? loader() : Promise.reject(new Error(`Locale catalog not bundled: ${locale}`))
}
