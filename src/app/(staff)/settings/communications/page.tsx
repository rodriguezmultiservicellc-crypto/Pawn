import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadConfiguredSecretKinds } from '@/lib/secrets/vault'
import { mergeAutomations } from '@/lib/comms/automations'
import { kapsoConfigured } from '@/lib/whatsapp/kapso-client'
import { loadWhatsappConnection, type WhatsappConnection } from '@/lib/whatsapp/connection-server'
import { WHATSAPP_TEMPLATES, NOTICE_LANGS, templateStatusOf } from '@/lib/whatsapp/templates'
import { addonMonthlyCents } from '@/lib/saas/plan-users-read'
import { ADDON_TWO_WAY } from '@/lib/saas/addons'
import type { WhatsappView } from '@/components/settings/WhatsappCard'
import CommunicationsContent, {
  type CommsSettingsView,
  type TemplateRowView,
} from './content'
import type {
  MessageChannel,
  MessageKind,
  MessageTemplateRow,
  SettingsCommsColumns,
} from '@/types/database-aliases'

export default async function CommunicationsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ whatsapp?: string; reason?: string }>
}) {
  const sp = await searchParams
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  // Managers reach this page for the automatic messages; the provider
  // settings on it stay owner-only in their actions.
  if (!ctx.can('settings.automations')) {
    redirect('/dashboard')
  }

  const admin = createAdminClient()

  const [
    { data: settingsRow },
    configuredSecrets,
    { data: automationRows },
    { count: optInCount },
    { data: holdRow },
    { count: importedCount },
  ] = await Promise.all([
    admin
      .from('settings')
      .select(
        'twilio_account_sid, twilio_phone_number, twilio_messaging_service_sid, twilio_sms_from, email_from, resend_from_email, resend_from_name',
      )
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle<SettingsCommsColumns>(),
    loadConfiguredSecretKinds(ctx.tenantId),
    admin
      .from('comm_automations')
      .select('kind, is_enabled, offset_days')
      .eq('tenant_id', ctx.tenantId),
    admin
      .from('customers')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .eq('marketing_opt_in', true)
      .is('deleted_at', null),
    // Imported pawn tickets and their automatic-message hold (patches/0182).
    admin.from('settings').select('hold_imported_loan_messages, text_inbox_enabled').eq('tenant_id', ctx.tenantId).maybeSingle(),
    admin
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .not('legacy_ref', 'is', null),
  ])

  const settings: CommsSettingsView = {
    twilio_account_sid: settingsRow?.twilio_account_sid ?? null,
    twilio_auth_token_set: configuredSecrets.has('twilio_auth_token'),
    twilio_sms_from:
      settingsRow?.twilio_sms_from ?? settingsRow?.twilio_phone_number ?? null,
    twilio_messaging_service_sid: settingsRow?.twilio_messaging_service_sid ?? null,
    resend_api_key_set: configuredSecrets.has('resend_api_key'),
    resend_from_email: settingsRow?.resend_from_email ?? settingsRow?.email_from ?? null,
    resend_from_name: settingsRow?.resend_from_name ?? null,
  }

  // Templates — read via admin (RLS allows staff but admin client is simpler
  // and doesn't change auth context). Returned grouped by kind on the client.
  const { data: templateRows } = await (admin as unknown as {
    from: (t: 'message_templates') => {
      select: (s: string) => {
        eq: (k: string, v: string) => {
          is: (k: string, v: null) => {
            order: (
              k: string,
              o: { ascending: boolean },
            ) => {
              order: (
                k: string,
                o: { ascending: boolean },
              ) => {
                order: (
                  k: string,
                  o: { ascending: boolean },
                ) => Promise<{ data: MessageTemplateRow[] | null }>
              }
            }
          }
        }
      }
    }
  })
    .from('message_templates')
    .select(
      'id, tenant_id, kind, language, channel, subject, body, whatsapp_content_sid, is_enabled, created_at, updated_at, deleted_at, created_by, updated_by',
    )
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .order('kind', { ascending: true })
    .order('language', { ascending: true })
    .order('channel', { ascending: true })

  // WhatsApp's words are in code and approved by Meta (rule 80): the old
  // WhatsApp rows of message_templates are not offered for editing.
  const templates: TemplateRowView[] = (templateRows ?? []).filter((t) => t.channel !== 'whatsapp').map((t) => ({
    id: t.id,
    kind: t.kind as MessageKind,
    language: t.language as 'en' | 'es',
    channel: t.channel as MessageChannel,
    subject: t.subject,
    body: t.body,
    is_enabled: t.is_enabled,
  }))

  // WhatsApp (rule 80) and the two-way texting add-on's price. A failed read
  // shows the card as unreadable, never as "not connected".
  let conn: WhatsappConnection | null = null
  let waReadFailed = false
  try {
    conn = await loadWhatsappConnection(ctx.tenantId, admin)
  } catch (e) {
    waReadFailed = true
    console.error('[communications] whatsapp read', e instanceof Error ? e.message : e)
  }
  const [{ data: compRow }, twoWayCents] = await Promise.all([
    admin.from('tenants').select('website_billing_comp').eq('id', ctx.tenantId).maybeSingle(),
    addonMonthlyCents(ADDON_TWO_WAY, admin).catch(() => null),
  ])
  const whatsapp: WhatsappView = {
    available: kapsoConfigured(),
    readFailed: waReadFailed,
    status: conn?.status ?? null,
    number: conn?.displayPhoneNumber ?? null,
    verifiedName: conn?.verifiedName ?? null,
    whatsappFirst: conn?.whatsappFirst ?? true,
    lastError: conn?.lastError ?? null,
    templates: WHATSAPP_TEMPLATES.map((spec) => ({
      name: spec.name,
      statuses: Object.fromEntries(NOTICE_LANGS.map((l) => [l, templateStatusOf(conn?.templates ?? {}, spec, l)])) as Record<'en' | 'es', string>,
    })),
    returned: sp.whatsapp === 'connected' || sp.whatsapp === 'failed' ? sp.whatsapp : null,
    reason: typeof sp.reason === 'string' ? sp.reason.replace(/[^a-z_]/g, '').slice(0, 40) : null,
  }
  const billing = { twoWayCents, comp: compRow?.website_billing_comp === true }

  return (
    <CommunicationsContent
      whatsapp={whatsapp}
      billing={billing}
      settings={settings}
      templates={templates}
      automations={mergeAutomations(automationRows ?? [])}
      marketingOptInCount={optInCount ?? 0}
      textInbox={{
        enabled: holdRow?.text_inbox_enabled === true,
        isOwner: ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin',
      }}
      importHold={
        (importedCount ?? 0) > 0
          ? {
              held: holdRow?.hold_imported_loan_messages !== false,
              importedCount: importedCount ?? 0,
              canChange: ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin',
            }
          : null
      }
    />
  )
}
