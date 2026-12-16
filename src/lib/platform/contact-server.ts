import 'server-only'
import { getPlatformSetting } from './settings-server'
import { contactFromStored, type PlatformContact } from './contact'

/** Sol Jewelry Suite's contact block (platform_settings 'contact'). Safe for public pages. */
export async function getPlatformContact(): Promise<PlatformContact> {
  const { value } = await getPlatformSetting('contact')
  return contactFromStored(value)
}
