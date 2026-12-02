import NoTenantContent from './content'
import { getPlatformContact } from '@/lib/platform/contact-server'

export const dynamic = 'force-dynamic'

export default async function NoTenantPage() {
  const { email, phone } = await getPlatformContact()
  return <NoTenantContent email={email} phone={phone} />
}
