import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { DRAWER_TENDERS, loadDrawerTenders, type DrawerTenders } from './drawer-cash'
import { expectedByTender, isCashSource, maskTenders, type CashSource, type Denomination } from './registers'
import type { DrawerTender } from './drawer-cash-lines'

/**
 * Reading registers and their drawers (patches/0189). `registers` has RLS on
 * with NO policy: every function here uses the service role, so the CALLER
 * must have gated the tenant first (requireRoleInTenant / getCtx), and every
 * query filters by it (rule 8).
 */

export type RegisterRow = {
  id: string
  name: string
  cash_sources: CashSource[]
  is_active: boolean
  sort_order: number
}

export type OpenSessionRow = {
  id: string
  register_id: string
  opened_at: string
  opened_by: string | null
  opening_cash: number
  notes: string | null
}

const num = (v: number | string | null | undefined): number => {
  const x = typeof v === 'number' ? v : Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}

/** The shop's registers (active and not), in their order. */
export async function loadRegisters(tenantId: string): Promise<RegisterRow[]> {
  const { data, error } = await createAdminClient()
    .from('registers')
    .select('id, name, cash_sources, is_active, sort_order')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('sort_order')
  if (error) throw new Error(`registers_read_failed: ${error.message}`)
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    cash_sources: (r.cash_sources ?? []).filter(isCashSource),
    is_active: r.is_active,
    sort_order: r.sort_order,
  }))
}

/** Every open session of the shop, by register id. */
export async function loadOpenSessions(tenantId: string): Promise<Map<string, OpenSessionRow>> {
  const { data, error } = await createAdminClient()
    .from('register_sessions')
    .select('id, register_id, opened_at, opened_by, opening_cash, notes')
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
    .is('deleted_at', null)
  if (error) throw new Error(`register_sessions_read_failed: ${error.message}`)
  return new Map(
    (data ?? []).map((s) => [
      s.register_id,
      { ...s, opening_cash: num(s.opening_cash) },
    ]),
  )
}

/**
 * The register that takes this source, and its open session (null when the
 * drawer is closed). Null register = the shop has none for it (cannot happen
 * after registers_save; treated as closed).
 */
export async function registerForSource(
  tenantId: string,
  source: CashSource,
): Promise<{ register: RegisterRow | null; session: OpenSessionRow | null }> {
  const registers = await loadRegisters(tenantId)
  const register = registers.find((r) => r.is_active && r.cash_sources.includes(source)) ?? null
  if (!register) return { register: null, session: null }
  const sessions = await loadOpenSessions(tenantId)
  return { register, session: sessions.get(register.id) ?? null }
}

/**
 * Money moved by this source may only be taken while its drawer is open
 * (Eddy, 2026-12-02: a pawn ticket waits for the Pawn register). The
 * refusal names the register so the clerk knows which one to open.
 */
export async function requireOpenRegister(
  tenantId: string,
  source: CashSource,
): Promise<{ ok: true; sessionId: string; registerName: string } | { ok: false; error: 'register_closed'; registerName: string | null }> {
  const { register, session } = await registerForSource(tenantId, source)
  if (!register || !session) return { ok: false, error: 'register_closed', registerName: register?.name ?? null }
  return { ok: true, sessionId: session.id, registerName: register.name }
}

/**
 * A session's money: the shop's movements in its window keeping only its
 * register's sources, and what each payment type should hold.
 */
export async function loadSessionMoney(args: {
  tenantId: string
  sources: ReadonlyArray<CashSource>
  openedAt: string
  closedAt: string | null
  openingCash: number
}): Promise<{ tenders: DrawerTenders; expected: Record<DrawerTender, number> }> {
  // The caller gated the tenant; the loader reads with the service role too.
  const all = await loadDrawerTenders({
    supabase: createAdminClient(),
    tenantId: args.tenantId,
    from: args.openedAt,
    to: args.closedAt,
  })
  const tenders = maskTenders(all, args.sources)
  return { tenders, expected: expectedByTender(args.openingCash, tenders) }
}

// ── One session, for its close page and its printout ────────────────────────

export type RegisterSessionView = {
  id: string
  status: 'open' | 'closed'
  register: RegisterRow
  opened_at: string
  closed_at: string | null
  opened_by: string | null
  closed_by: string | null
  opening_cash: number
  notes: string | null
  closure_number: number | null
  /** The register's lines over the window (to now while open). */
  tenders: DrawerTenders
  /** Open: worked out now. Closed: what the close stored. */
  expected: Record<DrawerTender, number>
  counted: Record<DrawerTender, number> | null
  denominations: Partial<Record<Denomination, number>> | null
  closing_float: number | null
  cash_to_bank: number | null
}

/** A session of this shop, or null. Caller gated the tenant first. */
export async function loadRegisterSessionView(tenantId: string, sessionId: string): Promise<RegisterSessionView | null> {
  const admin = createAdminClient()
  const { data: s, error } = await admin
    .from('register_sessions')
    .select('id, status, register_id, opened_at, closed_at, opened_by, closed_by, opening_cash, notes, closure_number, tenders, denominations, closing_float, cash_to_bank, closing_cash_counted, expected_cash, card_batch_total')
    .eq('id', sessionId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`register_session_read_failed: ${error.message}`)
  if (!s) return null
  const register = (await loadRegisters(tenantId)).find((r) => r.id === s.register_id)
  if (!register) return null

  const ids = [s.opened_by, s.closed_by].filter((v): v is string => !!v)
  const names = new Map<string, string>()
  if (ids.length) {
    const { data: people } = await admin.from('profiles').select('id, full_name, email').in('id', ids)
    for (const p of people ?? []) names.set(p.id, p.full_name?.trim() || p.email || '')
  }

  const money = await loadSessionMoney({
    tenantId,
    sources: register.cash_sources,
    openedAt: s.opened_at,
    closedAt: s.closed_at,
    openingCash: num(s.opening_cash),
  })

  // A close keeps what it was told; a close from before patches/0189 kept
  // only the cash and the card batch.
  const stored = (s.tenders ?? null) as Record<string, { expected?: number; counted?: number }> | null
  let expected = money.expected
  let counted: Record<DrawerTender, number> | null = null
  if (s.status === 'closed') {
    expected = Object.fromEntries(
      DRAWER_TENDERS.map((k) => [
        k,
        stored?.[k]?.expected != null ? num(stored[k].expected) : k === 'cash' ? num(s.expected_cash) : money.expected[k],
      ]),
    ) as Record<DrawerTender, number>
    counted = Object.fromEntries(
      DRAWER_TENDERS.map((k) => [
        k,
        stored?.[k]?.counted != null
          ? num(stored[k].counted)
          : k === 'cash' ? num(s.closing_cash_counted) : k === 'card' ? num(s.card_batch_total) : 0,
      ]),
    ) as Record<DrawerTender, number>
  }

  return {
    id: s.id,
    status: s.status === 'open' ? 'open' : 'closed',
    register,
    opened_at: s.opened_at,
    closed_at: s.closed_at,
    opened_by: s.opened_by ? names.get(s.opened_by) ?? null : null,
    closed_by: s.closed_by ? names.get(s.closed_by) ?? null : null,
    opening_cash: num(s.opening_cash),
    notes: s.notes,
    closure_number: s.closure_number,
    tenders: money.tenders,
    expected,
    counted,
    denominations: (s.denominations ?? null) as Partial<Record<Denomination, number>> | null,
    closing_float: s.closing_float == null ? null : num(s.closing_float),
    cash_to_bank: s.cash_to_bank == null ? null : num(s.cash_to_bank),
  }
}
