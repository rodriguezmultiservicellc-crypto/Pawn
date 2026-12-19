import { redirect } from 'next/navigation'
import { toCents } from '@/lib/campaigns/model'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadConfiguredSecretKinds } from '@/lib/secrets/vault'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { deriveConnectStatus } from '@/lib/stripe/connect-status'
import SettingsContent, { type SettingsHubView } from './content'
import { canOpenSettings } from '@/lib/permissions/catalog'
import { loadStoreMenu } from '@/lib/nav/store-menu-server'
import { livePortalHost, loadPortalAccess } from '@/lib/portal/access-server'
import { loadSocialHubState } from '@/lib/social/channels-server'

/**
 * Settings landing page. Hub of links to each settings subsection,
 * each annotated with a "configured / needs setup" status read from
 * the live tenant rows so a new operator can see at a glance what's
 * left to wire up.
 *
 * Gate: any settings permission (canOpenSettings); each card shows when the
 * person has that card's permission. Tenant-side billing UI lives at
 * /billing (owner / chain_admin only) — exposed here as a separate card.
 */
export default async function SettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!canOpenSettings(ctx.can)) {
    redirect('/dashboard')
  }

  const admin = createAdminClient()

  const [tenantRes, settingsRes, billingRes, ebayRes, subRes, secrets] = await Promise.all([
    admin
      .from('tenants')
      .select(
        'id, name, dba, address, city, state, zip, phone, email, has_pawn, has_repair, has_retail, has_clienteling, has_voice_answering, has_phone_system, has_social_posting, has_shipping_labels, ringcentral_identity, ringcentral_subscription_id, retell_profile_updated_at, tenant_type, parent_tenant_id, store_type_id, menu_hidden_links, menu_layout, settings_hidden_cards',
      )
      .eq('id', ctx.tenantId)
      .maybeSingle(),
    admin
      .from('settings')
      .select(
        'twilio_account_sid, default_tax_rate, loyalty_enabled, store_credit_enabled, consignment_enabled, consignment_default_commission_pct, stripe_terminal_reader_label, stripe_terminal_reader_id',
      )
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    admin
      .from('tenant_billing_settings')
      .select(
        'stripe_account_id, stripe_connected_at, billing_enabled, stripe_charges_enabled, stripe_details_submitted',
      )
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    admin
      .from('tenant_ebay_credentials')
      .select('disconnected_at, environment')
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    admin
      .from('tenant_subscriptions')
      .select(
        'plan_id, status, billing_cycle, trial_ends_at, current_period_end',
      )
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    loadConfiguredSecretKinds(ctx.tenantId),
  ])
  const rules = await loadTenantRules(admin, ctx.tenantId)

  const tenant = tenantRes.data
  const settings = settingsRes.data
  const billing = billingRes.data
  const ebay = ebayRes.data
  const sub = subRes.data

  if (!tenant) redirect('/no-tenant')
  // The cards the admin unticked for this store or its store type (0230).
  const { hiddenCards } = await loadStoreMenu(tenant)

  // Roll up plan name when subscription exists.
  let planName: string | null = null
  if (sub?.plan_id) {
    const { data: plan } = await admin
      .from('subscription_plans')
      .select('name')
      .eq('id', sub.plan_id)
      .maybeSingle()
    planName = plan?.name ?? null
  }

  // Settings → Sales CRM card: how many ready-made messages the store offers.
  // The card itself shows only with the store's switch and both Sales CRM keys
  // (content.tsx); the table has no policy, so the count is the service role's.
  let clientelingSnippets = 0
  if (tenant.has_clienteling && ctx.can('clienteling.use') && ctx.can('clienteling.manage')) {
    const { count } = await admin
      .from('clienteling_snippets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenant.id)
      .is('deleted_at', null)
      .eq('is_active', true)
    clientelingSnippets = count ?? 0
  }

  // Settings → Commissions card (patches/0329): how many rates are set (no policy: service role).
  let commissionRates: number | null = null
  if (ctx.can('team.commissions_rules')) {
    const { count, error } = await admin.from('commission_rates').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id)
    commissionRates = error ? null : count ?? 0
  }

  // Settings → Text credit card (patches/0310): the balance. null = not read
  // (the card then says so — never $0).
  let textCreditCents: number | null = null
  if (ctx.can('customers.text_credit')) {
    const { data, error } = await admin.rpc('text_credit_balance', { p_tenant: tenant.id })
    textCreditCents = error ? null : toCents(data as unknown as string)
  }

  // Settings → Customer portal card (owner / chain_admin): whether the plan
  // gives the website its "My account" link. A failed read shows "not in
  // plan" — the page itself says the real state.
  const isOwnerHere = ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin'
  const [portalAccess, portalOwnHost] = isOwnerHere
    ? await Promise.all([loadPortalAccess(tenant.id).catch(() => null), livePortalHost(tenant.id)])
    : [null, null]

  const view: SettingsHubView = {
    tenantId: tenant.id,
    tenantName: tenant.dba ?? tenant.name,
    tenantType: tenant.tenant_type,
    parentTenantId: tenant.parent_tenant_id,
    addressFilled: !!(tenant.address && tenant.city && tenant.state && tenant.zip),
    contactFilled: !!(tenant.phone || tenant.email),
    modules: {
      pawn: tenant.has_pawn,
      repair: tenant.has_repair,
      retail: tenant.has_retail,
      clienteling: tenant.has_clienteling,
    },
    role: ctx.tenantRole,
    integrations: {
      stripeConnect: {
        connected:
          deriveConnectStatus({
            stripeAccountId: billing?.stripe_account_id,
            chargesEnabled: billing?.stripe_charges_enabled,
            detailsSubmitted: billing?.stripe_details_submitted,
          }) === 'connected',
        billingEnabled: billing?.billing_enabled ?? false,
      },
      twilio: { connected: !!(settings?.twilio_account_sid && secrets.has('twilio_auth_token')) },
      resend: { connected: secrets.has('resend_api_key') },
      ebay: {
        connected: secrets.has('ebay_refresh_token') && !ebay?.disconnected_at,
        environment: (ebay?.environment as 'sandbox' | 'production' | null) ?? null,
      },
    },
    subscription: sub
      ? {
          planName,
          status: sub.status,
          cycle: sub.billing_cycle,
          trialEndsAt: sub.trial_ends_at,
          periodEndsAt: sub.current_period_end,
        }
      : null,
    legalRules: {
      jurisdictionName: rules.jurisdiction?.name ?? null,
      graceDays: rules.graceDays,
      buyHoldDays: rules.buyHoldDays,
    },
    salesTax: { rate: Number(settings?.default_tax_rate ?? 0) },
    loyalty: { enabled: settings?.loyalty_enabled === true },
    storeCredit: { enabled: settings?.store_credit_enabled === true },
    consignment: {
      enabled: settings?.consignment_enabled === true,
      defaultCommissionPct: Number(
        settings?.consignment_default_commission_pct ?? 0.2,
      ),
    },
    cardReader: settings?.stripe_terminal_reader_id
      ? { label: settings.stripe_terminal_reader_label }
      : null,
    hiddenCards,
    clientelingSnippets,
    commissionRates,
    textCreditCents,
    portal: { link: portalAccess?.link === true, ownLive: !!(portalAccess?.ownDomain && portalOwnHost) },
    phoneAgent: tenant.has_voice_answering ? { answered: !!tenant.retell_profile_updated_at } : null,
    phoneSystem: tenant.has_phone_system ? { connected: !!tenant.ringcentral_identity, logging: !!tenant.ringcentral_subscription_id } : null,
    // Instagram (patches/0335): the owner's card, only while the store has social posting on.
    social: isOwnerHere ? await loadSocialHubState(ctx.tenantId, !!tenant.has_social_posting) : null,
    // Shipping labels (patches/0339): the store's markup, boxes and ship-from.
    shippingLabels: !!tenant.has_shipping_labels,
  }

  return <SettingsContent view={view} />
}
