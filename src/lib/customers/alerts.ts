/**
 * Customer alerts (patches/0222; Eddy, 2026-12-10). Messages on a customer
 * that come up when the customer is picked for a transaction. A BLOCKING
 * alert refuses the transaction unless someone holding
 * 'customers.alert_override' overrides it. The banned flag counts as a
 * blocking alert on every transaction, and so does an approved chain warning
 * that matches the customer (patches/0224, chain-flags.ts).
 *
 * Pure rules, shared by the picker's popup and every server action that
 * writes a transaction (alerts-server.ts `customerAlertGate`).
 */

export const ALERT_KINDS = ['pawn', 'buy', 'layaway', 'sale', 'repair'] as const
export type AlertKind = (typeof ALERT_KINDS)[number]

export function isAlertKind(v: unknown): v is AlertKind {
  return typeof v === 'string' && (ALERT_KINDS as readonly string[]).includes(v)
}

export const ALERT_BODY_MAX = 1000
export const ALERT_OVERRIDE_REASON_MAX = 500
/** An override is good for this long after it was approved. */
export const ALERT_OVERRIDE_MINUTES = 30

export type CustomerAlert = {
  id: string
  body: string
  blocks: boolean
  applies_to: string[]
  created_at: string
  created_by_name: string | null
  /** A chain warning (patches/0224): approved, from this store of the chain.
   *  Its id is the flag's; it blocks every kind and is never removed here. */
  chain?: { store: string }
}

/** The alerts that come up for this kind of transaction. */
export function alertsFor<T extends Pick<CustomerAlert, 'applies_to'>>(alerts: T[], kind: AlertKind): T[] {
  return alerts.filter((a) => a.applies_to.includes(kind))
}

/** What must be overridden before this transaction may be written. */
export type Blocking = { alertIds: string[]; banned: boolean }

export function blockingFor(
  alerts: Pick<CustomerAlert, 'id' | 'blocks' | 'applies_to'>[],
  banned: boolean,
  kind: AlertKind,
): Blocking {
  return {
    alertIds: alertsFor(alerts, kind)
      .filter((a) => a.blocks)
      .map((a) => a.id)
      .sort(),
    banned,
  }
}

export function isBlocked(b: Blocking): boolean {
  return b.banned || b.alertIds.length > 0
}

/**
 * Does an override approved earlier still cover what blocks NOW? Same
 * transaction kind, every blocking alert now was one it saw, the ban too, not
 * used, not older than ALERT_OVERRIDE_MINUTES. An alert added after the
 * override needs a new one.
 */
export function overrideCovers(
  o: { kind: string; alert_ids: string[]; banned: boolean; used_at: string | null; created_at: string },
  now: Blocking,
  kind: AlertKind,
  at: Date = new Date(),
): boolean {
  if (o.kind !== kind || o.used_at) return false
  const age = at.getTime() - new Date(o.created_at).getTime()
  if (!(age >= 0 && age <= ALERT_OVERRIDE_MINUTES * 60_000)) return false
  if (now.banned && !o.banned) return false
  const seen = new Set(o.alert_ids)
  return now.alertIds.every((id) => seen.has(id))
}

/** The applies_to list from a form: known kinds, once each, catalog order. */
export function cleanAppliesTo(raw: unknown): AlertKind[] {
  const list = Array.isArray(raw) ? raw : []
  return ALERT_KINDS.filter((k) => list.includes(k))
}
