import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { REGISTER_SETUP_ROLES } from '@/lib/pos/registers'
import { loadOpenSessions, loadRegisters } from '@/lib/pos/registers-server'
import RegistersSettingsContent from './content'

const ROLES = new Set<string>(REGISTER_SETUP_ROLES)

/** /settings/registers — the shop's drawers and which money goes in each (patches/0189). */
export default async function RegistersSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !ROLES.has(ctx.tenantRole)) redirect('/settings')

  const [registers, open] = await Promise.all([loadRegisters(ctx.tenantId), loadOpenSessions(ctx.tenantId)])
  const openNames = registers.filter((r) => open.has(r.id)).map((r) => r.name)
  return (
    <RegistersSettingsContent
      initial={registers.map((r) => ({ id: r.id, name: r.name, cash_sources: r.cash_sources, is_active: r.is_active }))}
      openNames={openNames}
    />
  )
}
