import { loadCustomerCrm, loadStaffOptions, type CustomerCrm, type StaffOption } from '@/lib/clienteling/server'
import { RecordNotes } from '@/components/notes/RecordNotes'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { loadCustomerFollowups, type CustomerFollowups } from '@/lib/clienteling/followups-server'
import { loadContactFacts, type ContactFacts } from '@/lib/clienteling/contact-server'
import { mayActOnFollowup } from '@/lib/clienteling/followups'
import { loadCustomerOpportunities, type CustomerOpportunities } from '@/lib/clienteling/opportunities-server'
import { loadCustomerWishlist, type CustomerWishlist } from '@/lib/clienteling/wishlist-server'
import { CustomerCrmPanel, CustomerCrmUnavailable } from './CustomerCrmPanel'
import { CustomerContactCard, type ContactStart } from './CustomerContactCard'
import { CustomerFollowupsCard } from './CustomerFollowupsCard'
import { CustomerOpportunitiesCard } from './CustomerOpportunitiesCard'
import { CustomerTimelineCard } from './CustomerTimelineCard'
import { CustomerWishlistCard, CustomerWishlistUnavailable } from './CustomerWishlistCard'
import { CustomerAppointmentsCard } from './CustomerAppointmentsCard'
import { loadCustomerAppointments, type CustomerAppointments } from '@/lib/clienteling/appointments-server'

/**
 * The customer's Sales CRM (patches/0241), drawn on its own page,
 * /customers/<id>/sales-crm (a tab of the customer page until 2026-12-15).
 * patches/0248: the wish list.
 * The page already checked the store has the CRM on and the viewer holds
 * 'clienteling.use'; this loads the data with the service role (its tables
 * have no policy).
 */
export async function CustomerCrmTab({
  tenantId,
  customerId,
  userId,
  can,
  birthday,
  start,
}: {
  tenantId: string
  customerId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  birthday: string | null
  /** What the page's address asked the Contact card to open (shapes checked by the page). */
  start: ContactStart
}) {
  // The wish list fails on its own: a line on its card, never the whole page.
  // Started first so it loads alongside the rest.
  const wishlistRead: Promise<CustomerWishlist | null> = loadCustomerWishlist(
    tenantId,
    customerId,
    can('inventory.supplier_catalog'),
  ).catch((e: unknown) => {
    console.error('[clienteling] wish list not loaded', e instanceof Error ? e.message : e)
    return null
  })
  // Appointments (patches/0327) fail on their own too: the card is left out, never the page.
  const appointmentsRead: Promise<CustomerAppointments | null> = loadCustomerAppointments(tenantId, customerId).catch((e: unknown) => {
    console.error('[clienteling] appointments not loaded', e instanceof Error ? e.message : e)
    return null
  })
  // A failed read shows a line on the page; it never throws.
  let loaded: {
    crm: CustomerCrm
    staff: StaffOption[]
    followups: CustomerFollowups
    contact: ContactFacts
    opportunities: CustomerOpportunities
  } | null = null
  try {
    const [crm, staff, followups, contact, opportunities] = await Promise.all([
      loadCustomerCrm(tenantId, customerId),
      loadStaffOptions(tenantId),
      loadCustomerFollowups(tenantId, customerId),
      loadContactFacts(tenantId, customerId, userId),
      loadCustomerOpportunities(tenantId, customerId),
    ])
    loaded = { crm, staff, followups, contact, opportunities }
  } catch (e) {
    console.error('[clienteling] customer CRM not loaded', e instanceof Error ? e.message : e)
  }
  if (!loaded) return <CustomerCrmUnavailable />
  const { crm, staff, followups, contact, opportunities } = loaded
  const wishlist = await wishlistRead
  const appointmentData = await appointmentsRead
  const canManage = can('clienteling.manage')
  // The open follow-ups of THIS customer that this person may mark done.
  const activeStaff = new Set(followups.staff.map((s) => s.id))
  const actable = followups.open
    .filter((f) => mayActOnFollowup({ assignedTo: f.assigned_to, userId, canManage, activeStaff }))
    .map((f) => ({ id: f.id, title: f.title, assigned_to: f.assigned_to, rule_key: f.rule_key, rule_vars: f.rule_vars }))
  // A follow-up named in the address counts only when it is one of those;
  // any other id (finished, another customer's, someone else's) is ignored.
  const contactStart: ContactStart = {
    ...start,
    followupId: actable.some((f) => f.id === start.followupId) ? start.followupId : null,
  }
  return (
    <CustomerCrmPanel
      customerId={customerId}
      userId={userId}
      canManage={canManage}
      crm={crm}
      staff={staff}
      birthday={birthday}
      contact={
        <CustomerContactCard customerId={customerId} facts={contact} followups={actable} start={contactStart} canManage={canManage} />
      }
      opportunities={
        <CustomerOpportunitiesCard
          customerId={customerId}
          userId={userId}
          canManage={canManage}
          customerSalesperson={crm.salesperson?.id ?? null}
          data={opportunities}
        />
      }
      followups={
        <CustomerFollowupsCard
          customerId={customerId}
          userId={userId}
          canManage={canManage}
          customerSalesperson={crm.salesperson?.id ?? null}
          doNotContact={crm.preferences.no_followups}
          data={followups}
          opportunities={opportunities.open.map((o) => ({ id: o.id, title: o.title }))}
        />
      }
      appointments={
        appointmentData ? (
          <CustomerAppointmentsCard
            customer={{ id: customerId, name: contact.firstName }}
            data={appointmentData}
            userId={userId}
            canManage={canManage}
          />
        ) : null
      }
      wishlist={wishlist ? <CustomerWishlistCard customerId={customerId} data={wishlist} /> : <CustomerWishlistUnavailable />}
      timeline={<CustomerTimelineCard customerId={customerId} />}
      notes={
        <RecordNotes
          tenantId={tenantId}
          kind="customer"
          recordId={customerId}
          userId={userId}
          can={can}
          alsoRecordIds={crm.mergedIds}
        />
      }
    />
  )
}
