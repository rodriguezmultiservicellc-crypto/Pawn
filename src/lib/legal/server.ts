import 'server-only'
import { getPlatformSetting } from '@/lib/platform/settings-server'
import { legalFromStored, type LegalContent } from './content'

/** The Terms / Privacy text (platform_settings 'legal_pages' over the defaults) + when it was last saved. */
export async function getLegalContent(): Promise<{ content: LegalContent; updatedAt: string | null }> {
  const { value, updatedAt } = await getPlatformSetting('legal_pages')
  return { content: legalFromStored(value), updatedAt }
}
