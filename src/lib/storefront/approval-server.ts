import 'server-only'

/**
 * Sol's approval of a shop's website going live (patches/0265; Eddy,
 * 2026-12-16). Service role: call only after requireOwner (the request) or
 * requireSuperAdmin (the decision and the queue).
 *
 * - The owner asks (requestApprovalAction) → `notifySolOfApprovalRequest`
 *   emails Sol's contact address (sendOperatorEmail).
 * - The superadmin decides on Admin > Website approvals → `decideSiteApproval`:
 *   the ONLY place a decision is made. Approving BILLS the site (rule 70:
 *   billing starts at approval), so it goes through changeSitesWithBilling —
 *   Stripe first, then the decision is written; a refusal writes nothing.
 *   Withdrawing an approval takes the site off the bill (never refused).
 *   Declining a waiting site bills nothing. Then the shop's audit row, the
 *   platform audit row, and the owner's email (EN + ES, sendPlatformEmail).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit, logPlatformAudit } from '@/lib/audit'
import { sendOperatorEmail, sendPlatformEmail } from '@/lib/email/platform'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { changeSitesWithBilling, type BillingRefusal } from '@/lib/saas/addons-server'
import { nextSites } from '@/lib/saas/addons'
import { appBaseUrl } from '@/lib/store/orders'
import { approvalDecisionEmail, approvalRequestEmail, type ApprovalDecision } from './approval-email'

type Admin = ReturnType<typeof createAdminClient>

async function userEmail(admin: Admin, userId: string | null): Promise<string | null> {
  if (!userId) return null
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error) return null
  const email = data.user?.email ?? null
  // A username-only sign-in has a placeholder address nobody reads.
  return email && !email.endsWith('.invalid') ? email : null
}

async function storeName(admin: Admin, tenantId: string): Promise<string> {
  const { data } = await admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle()
  return data?.dba?.trim() || data?.name || tenantId
}

/** Tells Sol a website is waiting. Never throws: the request is on Sol's screen whatever the email did. */
export async function notifySolOfApprovalRequest(args: { tenantId: string; siteId: string; askedBy: string }): Promise<void> {
  try {
    const admin = createAdminClient()
    const [{ data: site }, contact, name, asker] = await Promise.all([
      admin.from('storefront_sites').select('name, hosts').eq('id', args.siteId).eq('tenant_id', args.tenantId).maybeSingle(),
      getPlatformContact(),
      storeName(admin, args.tenantId),
      userEmail(admin, args.askedBy),
    ])
    if (!site || !contact.email) {
      if (!contact.email) console.warn('[website-approval] no Sol contact email: request not emailed', args.siteId)
      return
    }
    const msg = approvalRequestEmail({
      storeName: name,
      siteName: site.name,
      hosts: site.hosts ?? [],
      askedBy: asker ?? args.askedBy,
      reviewUrl: `${appBaseUrl()}/admin/website-approvals`,
    })
    const sent = await sendOperatorEmail({ to: contact.email, ...msg })
    if (!sent.ok) console.warn('[website-approval] request email not sent', args.siteId, sent.error)
  } catch (e) {
    console.error('[website-approval] request email', args.siteId, e instanceof Error ? e.message : e)
  }
}

export type DecideError =
  | 'not_found'
  | 'changed'
  | 'bad_reason'
  | 'not_superadmin'
  | 'generic'
  | BillingRefusal

/**
 * Approve / decline (a waiting site) or withdraw (an approved one, = decline).
 * `expect` = the state the admin's page showed: anything else now = `changed`.
 */
export async function decideSiteApproval(args: {
  siteId: string
  decision: 'approve' | 'decline'
  reason: string | null
  expect: 'pending' | 'approved'
  actorId: string
}): Promise<{ ok: true; tenantId: string; to: 'approved' | 'declined' } | { ok: false; error: DecideError }> {
  const admin = createAdminClient()
  const { data: site, error: rErr } = await admin
    .from('storefront_sites')
    .select('id, tenant_id, name, style, approval, approval_requested_by, created_by')
    .eq('id', args.siteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (rErr) {
    console.error('[website-approval] read', rErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  if (site.approval !== args.expect) return { ok: false, error: 'changed' }
  const reason = args.decision === 'decline' ? (args.reason ?? '').trim() : null
  if (reason !== null && (reason.length < 3 || reason.length > 500)) return { ok: false, error: 'bad_reason' }

  const write = async (): Promise<{ ok: true; to: 'approved' | 'declined' } | { ok: false; error: DecideError }> => {
    const { data, error } = await admin.rpc('storefront_site_decide', {
      p_site_id: site.id,
      p_decision: args.decision,
      p_reason: reason ?? '',
      p_actor: args.actorId,
      p_expect: args.expect,
    })
    if (error) {
      const m = error.message
      if (m.includes('storefront_site_approval_changed')) return { ok: false, error: 'changed' }
      if (m.includes('storefront_site_bad_reason')) return { ok: false, error: 'bad_reason' }
      if (m.includes('storefront_site_not_superadmin')) return { ok: false, error: 'not_superadmin' }
      if (m.includes('storefront_site_not_found')) return { ok: false, error: 'not_found' }
      console.error('[website-approval] decide', m)
      return { ok: false, error: 'generic' }
    }
    const to = data?.[0]?.o_to
    return to === 'approved' || to === 'declined' ? { ok: true, to } : { ok: false, error: 'generic' }
  }

  // Approving bills the site (Stripe first); withdrawing takes it off (site
  // first, never refused); declining a waiting site touches no bill.
  const result =
    args.decision === 'approve'
      ? await changeSitesWithBilling({
          tenantId: site.tenant_id,
          actorId: args.actorId,
          reason: 'site_approve',
          next: (sites) => nextSites.added(sites, site.style),
          write,
        })
      : args.expect === 'approved'
        ? await changeSitesWithBilling({
            tenantId: site.tenant_id,
            actorId: args.actorId,
            reason: 'site_withdraw',
            onlyRemoves: true,
            next: (sites) => nextSites.removed(sites, site.style),
            write,
          })
        : await write()
  if (!result.ok) return result

  const decision: ApprovalDecision =
    result.to === 'approved' ? 'approved' : args.expect === 'approved' ? 'withdrawn' : 'declined'
  const changes = { site_id: site.id, site_name: site.name, from: args.expect, to: result.to, decision, reason }
  await logAudit({
    tenantId: site.tenant_id,
    userId: args.actorId,
    action: 'storefront_site_approval_decide',
    tableName: 'storefront_sites',
    recordId: site.id,
    changes,
  })
  await logPlatformAudit({
    userId: args.actorId,
    action: 'storefront_site_approval_decide',
    tableName: 'storefront_sites',
    changes: { tenant_id: site.tenant_id, ...changes },
  })

  // The owner who asked (else whoever added the site) hears the answer.
  try {
    const to = (await userEmail(admin, site.approval_requested_by)) ?? (await userEmail(admin, site.created_by))
    if (to) {
      const msg = approvalDecisionEmail({
        siteName: site.name,
        decision,
        reason,
        websitesUrl: `${appBaseUrl()}/settings/store/websites`,
      })
      const sent = await sendPlatformEmail({ tenantId: site.tenant_id, to, kind: 'storefront_site_approval', ...msg })
      if (!sent.ok) console.warn('[website-approval] owner email not sent', site.id, sent.reason)
    }
  } catch (e) {
    console.error('[website-approval] owner email', site.id, e instanceof Error ? e.message : e)
  }
  return { ok: true, tenantId: site.tenant_id, to: result.to }
}

export type ApprovalRow = {
  id: string
  tenantId: string
  storeName: string
  name: string
  hosts: string[]
  orderPageTemplate: string | null
  productPageTemplate: string | null
  style: string
  approval: 'pending' | 'approved' | 'declined'
  requestedAt: string | null
  requestedBy: string | null
  decidedAt: string | null
  decidedBy: string | null
  declineReason: string | null
  createdAt: string
  /** owner = connected for an outside developer (reviewed); builder = made by Sol's own builder, approved at creation (patches/0268). */
  origin: 'owner' | 'builder'
  /** The store's Sol subscription lets Sol bill a new website (or the store is comp). */
  billing: 'comp' | 'billable' | 'refused'
}

/**
 * Admin > Website approvals: every live website of every store (there are few:
 * at most 5 per store) — waiting ones first. A failed read throws (rule 53).
 */
export async function loadApprovalQueue(): Promise<ApprovalRow[]> {
  const admin = createAdminClient()
  const { data: sites, error } = await admin
    .from('storefront_sites')
    .select(
      'id, tenant_id, name, hosts, order_page_template, product_page_template, style, approval, approval_requested_at, approval_requested_by, approval_decided_at, approval_decided_by, approval_decline_reason, created_at, origin',
    )
    .is('deleted_at', null)
    // The demo shop's test websites are never reviewed (patches/0267).
    .eq('sandbox', false)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  const rows = sites ?? []
  const tenantIds = [...new Set(rows.map((s) => s.tenant_id))]
  const userIds = [...new Set(rows.flatMap((s) => [s.approval_requested_by, s.approval_decided_by]).filter((x): x is string => !!x))]
  const [tenants, subs] = tenantIds.length
    ? await Promise.all([
        admin.from('tenants').select('id, name, dba, website_billing_comp').in('id', tenantIds),
        admin.from('tenant_subscriptions').select('tenant_id, status, stripe_subscription_id').in('tenant_id', tenantIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }]
  if (tenants.error || subs.error) throw new Error(`approval queue: ${(tenants.error ?? subs.error)!.message}`)
  const emails = new Map<string, string>()
  await Promise.all(
    userIds.map(async (id) => {
      const e = await userEmail(admin, id)
      if (e) emails.set(id, e)
    }),
  )
  const tBy = new Map((tenants.data ?? []).map((t) => [t.id, t]))
  const sBy = new Map((subs.data ?? []).map((s) => [s.tenant_id, s]))
  return rows
    .map((s) => {
      const t = tBy.get(s.tenant_id)
      const sub = sBy.get(s.tenant_id)
      const billing: ApprovalRow['billing'] = t?.website_billing_comp
        ? 'comp'
        : sub?.stripe_subscription_id && (sub.status === 'active' || sub.status === 'trialing')
          ? 'billable'
          : 'refused'
      const approval = s.approval === 'approved' || s.approval === 'declined' ? s.approval : 'pending'
      return {
        id: s.id,
        tenantId: s.tenant_id,
        storeName: t?.dba?.trim() || t?.name || s.tenant_id,
        name: s.name,
        hosts: s.hosts ?? [],
        orderPageTemplate: s.order_page_template,
        productPageTemplate: s.product_page_template,
        style: s.style,
        approval,
        requestedAt: s.approval_requested_at,
        requestedBy: s.approval_requested_by ? (emails.get(s.approval_requested_by) ?? s.approval_requested_by) : null,
        decidedAt: s.approval_decided_at,
        decidedBy: s.approval_decided_by ? (emails.get(s.approval_decided_by) ?? s.approval_decided_by) : null,
        declineReason: s.approval_decline_reason,
        createdAt: s.created_at,
        origin: s.origin === 'builder' ? 'builder' : 'owner',
        billing,
      }
    })
}
