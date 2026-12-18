import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { loadAdminTenantDetail } from '@/lib/admin/tenants-server'
import { listExports } from '@/lib/data-export/server'
import { loadTextingView } from '@/lib/twilio/onboarding-server'
import { loadVoiceAdminView } from '@/lib/voice/calls-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadPartnerStoreChoices, loadStorePartnerships } from '@/lib/repair/partners-server'
import TenantDetailContent, { type TenantPageTab } from './content'

type Params = Promise<{ id: string }>
type SearchParams = Promise<{ tab?: string }>

const TABS: readonly TenantPageTab[] = ['store', 'modules', 'chain', 'billing', 'texting', 'data']

/** An export started from the Data tab is built after the request (after()). */
export const maxDuration = 300

/**
 * /admin/tenants/<id> — one store (Eddy, 2026-12-04, modeled on Luna Azul's
 * agency page): overview chips; tabs Store / Modules / Chain / Billing (in
 * the URL, ?tab=, so a link to one survives a refresh); side cards Status,
 * Team, Messages, Activity. Superadmin only.
 */
export default async function AdminTenantPage(props: { params: Params; searchParams: SearchParams }) {
  await requireSuperAdmin()
  const { id } = await props.params
  if (!z.uuid().safeParse(id).success) notFound()
  const detail = await loadAdminTenantDetail(id)
  if (!detail) notFound()
  const raw = (await props.searchParams).tab
  const tab: TenantPageTab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as TenantPageTab) : 'store'
  const exports = tab === 'data' ? await listExports(id) : []
  // "Set up texting" (patches/0301): read only on its own tab (it asks Twilio for Sol's primary profile).
  const texting = tab === 'texting' ? await loadTextingView(id) : null
  // AI phone answering (patches/0317): its card sits on the Modules tab.
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const voice = tab === 'modules' ? await loadVoiceAdminView(id, appUrl) : null
  // Repair partners (patches/0334): on the Modules tab too.
  const admin = createAdminClient()
  const repairPartners =
    tab === 'modules'
      ? { partnerships: await loadStorePartnerships(admin, id), choices: await loadPartnerStoreChoices(admin, id) }
      : null
  return <TenantDetailContent detail={detail} tab={tab} appUrl={appUrl} exports={exports} texting={texting} voice={voice} repairPartners={repairPartners} />
}
